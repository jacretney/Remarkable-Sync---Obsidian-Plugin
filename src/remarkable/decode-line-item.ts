import { BinaryReader } from "./binary-reader";
import { readCrdtId } from "./crdt";
import {
	ITEM_LINE,
	TAG_BYTE4,
	TAG_BYTE8,
	TAG_ID,
	TAG_LENGTH4,
} from "./format";
import type {
	CrdtId,
	LineItemBlock,
	Point,
	RawRemarkableBlock,
	Stroke,
} from "./model";
import { readTag, skipTagValue } from "./tagged-format";

export function decodeLineItemBlock(
	block: RawRemarkableBlock
): LineItemBlock | null {
	const reader = new BinaryReader(
		block.data.buffer as ArrayBuffer,
		block.data.byteOffset,
		block.data.byteLength
	);
	let parentId: CrdtId = [0, 0];
	let itemId: CrdtId | null = null;
	let leftId: CrdtId | null = null;
	let rightId: CrdtId | null = null;
	let deletedLength = 0;
	let stroke: Stroke | null = null;

	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_ID) {
			parentId = readCrdtId(reader);
		} else if (tag.index === 2 && tag.type === TAG_ID) {
			itemId = readCrdtId(reader);
		} else if (tag.index === 3 && tag.type === TAG_ID) {
			leftId = readCrdtId(reader);
		} else if (tag.index === 4 && tag.type === TAG_ID) {
			rightId = readCrdtId(reader);
		} else if (tag.index === 5 && tag.type === TAG_BYTE4) {
			deletedLength = reader.readU32();
		} else if (tag.index === 6 && tag.type === TAG_LENGTH4) {
			const length = reader.readU32();
			if (deletedLength === 0) {
				stroke = decodeLineValue(reader.slice(reader.tell(), length));
			}
			reader.skip(length);
		} else {
			skipTagValue(reader, tag);
		}
	}

	if (!itemId) return null;
	return {
		...block,
		kind: "line-item",
		decoded: true,
		parentId,
		itemId,
		leftId,
		rightId,
		deletedLength,
		stroke,
	};
}

function decodeLineValue(reader: BinaryReader): Stroke | null {
	const itemType = reader.readU8();
	if (itemType !== ITEM_LINE) return null;

	const stroke: Stroke = {
		penType: 0,
		color: 0,
		colorArgb: null,
		thicknessScale: 1,
		points: [],
	};

	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_BYTE4) {
			stroke.penType = reader.readU32();
		} else if (tag.index === 2 && tag.type === TAG_BYTE4) {
			stroke.color = reader.readU32();
		} else if (tag.index === 3 && tag.type === TAG_BYTE8) {
			stroke.thicknessScale = reader.readF64();
		} else if (tag.index === 4 && tag.type === TAG_BYTE4) {
			reader.readU32();
		} else if (tag.index === 5 && tag.type === TAG_LENGTH4) {
			const length = reader.readU32();
			stroke.points = decodePointsV2(reader.slice(reader.tell(), length));
			reader.skip(length);
		} else if (tag.index === 8 && tag.type === TAG_BYTE4) {
			stroke.colorArgb = reader.readU32();
		} else {
			skipTagValue(reader, tag);
		}
	}

	return stroke;
}

function decodePointsV2(reader: BinaryReader): Point[] {
	const points: Point[] = [];
	while (reader.remaining() >= 14) {
		points.push({
			x: reader.readF32(),
			y: reader.readF32(),
			speed: reader.readU16(),
			width: reader.readU16(),
			direction: reader.readU8(),
			pressure: reader.readU8(),
		});
	}
	return points;
}
