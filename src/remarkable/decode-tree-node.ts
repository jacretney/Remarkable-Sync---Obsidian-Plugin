import { BinaryReader } from "./binary-reader";
import { readCrdtId } from "./crdt";
import { TAG_BYTE4, TAG_ID, TAG_LENGTH4 } from "./format";
import type { RawRemarkableBlock, TreeNodeBlock } from "./model";
import { readTag, skipTagValue } from "./tagged-format";

export function decodeTreeNodeBlock(
	block: RawRemarkableBlock
): TreeNodeBlock | null {
	const reader = new BinaryReader(
		block.data.buffer as ArrayBuffer,
		block.data.byteOffset,
		block.data.byteLength
	);
	let nodeId = null;
	let anchorOriginX: number | null = null;
	let anchorOriginY: number | null = null;
	let anchorId = null;

	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_ID) {
			nodeId = readCrdtId(reader);
		} else if (tag.index === 7 && tag.type === TAG_LENGTH4) {
			const length = reader.readU32();
			const subReader = reader.slice(reader.tell(), length);
			while (subReader.remaining() > 0) {
				const lwwTag = readTag(subReader);
				if (lwwTag.index === 1 && lwwTag.type === TAG_ID) {
					readCrdtId(subReader);
				} else if (lwwTag.index === 2 && lwwTag.type === TAG_ID) {
					anchorId = readCrdtId(subReader);
				} else {
					skipTagValue(subReader, lwwTag);
				}
			}
			reader.skip(length);
		} else if (tag.index === 10 && tag.type === TAG_LENGTH4) {
			const length = reader.readU32();
			const subReader = reader.slice(reader.tell(), length);
			while (subReader.remaining() > 0) {
				const lwwTag = readTag(subReader);
				if (lwwTag.index === 1 && lwwTag.type === TAG_ID) {
					readCrdtId(subReader);
				} else if (lwwTag.index === 2 && lwwTag.type === TAG_BYTE4) {
					anchorOriginX = subReader.readF32();
				} else {
					skipTagValue(subReader, lwwTag);
				}
			}
			reader.skip(length);
		} else if (tag.index === 13 && tag.type === TAG_LENGTH4) {
			const length = reader.readU32();
			const subReader = reader.slice(reader.tell(), length);
			while (subReader.remaining() > 0) {
				const lwwTag = readTag(subReader);
				if (lwwTag.index === 1 && lwwTag.type === TAG_ID) {
					readCrdtId(subReader);
				} else if (lwwTag.index === 2 && lwwTag.type === TAG_BYTE4) {
					anchorOriginY = subReader.readF32();
				} else {
					skipTagValue(subReader, lwwTag);
				}
			}
			reader.skip(length);
		} else {
			skipTagValue(reader, tag);
		}
	}

	if (!nodeId) return null;
	return {
		...block,
		kind: "tree-node",
		decoded: true,
		nodeId,
		anchorOriginX,
		anchorOriginY,
		anchorId,
	};
}
