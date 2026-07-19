import { BinaryReader } from "./binary-reader";
import { readCrdtId } from "./crdt";
import { TAG_BYTE1, TAG_ID, TAG_LENGTH4 } from "./format";
import type { RawRemarkableBlock, SceneTreeBlock } from "./model";
import { readTag, skipTagValue } from "./tagged-format";

export function decodeSceneTreeBlock(
	block: RawRemarkableBlock
): SceneTreeBlock | null {
	const reader = new BinaryReader(
		block.data.buffer as ArrayBuffer,
		block.data.byteOffset,
		block.data.byteLength
	);
	let treeId = null;
	let nodeId = null;
	let parentId: [number, number] = [0, 0];

	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_ID) {
			treeId = readCrdtId(reader);
		} else if (tag.index === 2 && tag.type === TAG_ID) {
			nodeId = readCrdtId(reader);
		} else if (tag.index === 3 && tag.type === TAG_BYTE1) {
			reader.skip(1);
		} else if (tag.index === 4 && tag.type === TAG_LENGTH4) {
			const length = reader.readU32();
			const subReader = reader.slice(reader.tell(), length);
			while (subReader.remaining() > 0) {
				const subTag = readTag(subReader);
				if (subTag.index === 1 && subTag.type === TAG_ID) {
					parentId = readCrdtId(subReader);
				} else {
					skipTagValue(subReader, subTag);
				}
			}
			reader.skip(length);
		} else {
			skipTagValue(reader, tag);
		}
	}

	if (!treeId || !nodeId) return null;
	return { ...block, kind: "scene-tree", decoded: true, treeId, nodeId, parentId };
}
