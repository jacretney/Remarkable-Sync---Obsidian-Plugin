import { BinaryReader } from "./binary-reader";
import { decodeLineItemBlock } from "./decode-line-item";
import { decodeRootTextBlock } from "./decode-root-text";
import { decodeSceneTreeBlock } from "./decode-scene-tree";
import { decodeTreeNodeBlock } from "./decode-tree-node";
import { HEADER_LENGTH, blockKind } from "./format";
import type {
	ParseDiagnostic,
	RemarkableBlock,
	RemarkablePageModel,
	RawRemarkableBlock,
} from "./model";

function decodeKnownBlock(
	block: RawRemarkableBlock,
	diagnostics: ParseDiagnostic[]
): RemarkableBlock {
	try {
		let decoded: RemarkableBlock | null = null;
		if (block.kind === "scene-tree") {
			decoded = decodeSceneTreeBlock(block);
		} else if (block.kind === "tree-node") {
			decoded = decodeTreeNodeBlock(block);
		} else if (block.kind === "line-item") {
			decoded = decodeLineItemBlock(block);
		} else if (block.kind === "root-text") {
			decoded = decodeRootTextBlock(block);
		} else {
			return block;
		}

		if (decoded) return decoded;
		diagnostics.push({
			severity: "warning",
			message: `Known ${block.kind} block is missing required fields`,
			blockIndex: block.index,
			blockType: block.header.blockType,
		});
	} catch (error) {
		diagnostics.push({
			severity: "warning",
			message: `Could not decode ${block.kind} block: ${(error as Error).message}`,
			blockIndex: block.index,
			blockType: block.header.blockType,
		});
	}

	return block;
}

export function decodeRemarkablePage(data: Uint8Array): RemarkablePageModel {
	if (data.byteLength < HEADER_LENGTH + 8) {
		throw new Error("File too small");
	}

	const reader = new BinaryReader(
		data.buffer as ArrayBuffer,
		data.byteOffset,
		data.byteLength
	);
	const header = reader.readBytes(HEADER_LENGTH);
	const blocks: RemarkableBlock[] = [];
	const diagnostics: ParseDiagnostic[] = [];
	let stoppedOnError = false;

	while (reader.remaining() >= 8) {
		const blockIndex = blocks.length;
		const blockStart = reader.tell();

		try {
			const length = reader.readU32();
			const reserved = reader.readU8();
			const minVersion = reader.readU8();
			const currentVersion = reader.readU8();
			const blockType = reader.readU8();
			const contentEnd = reader.tell() + length;

			if (contentEnd > data.byteLength) {
				diagnostics.push({
					severity: "error",
					message: `Block payload extends past end of file`,
					blockIndex,
					blockType,
				});
				stoppedOnError = true;
				break;
			}

			const blockData = reader.readBytes(length);
			const rawBlock: RawRemarkableBlock = {
				index: blockIndex,
				kind: blockKind(blockType),
				decoded: false,
				header: { length, reserved, minVersion, currentVersion, blockType },
				data: blockData,
				raw: data.slice(blockStart, contentEnd),
			};
			blocks.push(decodeKnownBlock(rawBlock, diagnostics));
		} catch (error) {
			diagnostics.push({
				severity: "error",
				message: `Could not decode block header: ${(error as Error).message}`,
				blockIndex,
			});
			stoppedOnError = true;
			break;
		}
	}

	if (!stoppedOnError && reader.remaining() > 0 && reader.remaining() < 8) {
		diagnostics.push({
			severity: "warning",
			message: `${reader.remaining()} trailing byte(s) after final block`,
		});
	}

	return { header, blocks, diagnostics };
}
