import { BinaryReader } from "./binary-reader";
import { readCrdtId } from "./crdt";
import { TAG_BYTE4, TAG_ID, TAG_LENGTH4 } from "./format";
import type {
	CrdtTextFormat,
	CrdtTextItem,
	RawRemarkableBlock,
	RootTextBlock,
} from "./model";
import { readTag, skipTagValue } from "./tagged-format";

export function decodeRootTextBlock(block: RawRemarkableBlock): RootTextBlock {
	const reader = readerFor(block.data);
	let blockId = null;
	let posX = -576;
	let posY = 234;
	let width = 1152;
	const items: CrdtTextItem[] = [];
	const formats: CrdtTextFormat[] = [];

	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_ID) {
			blockId = readCrdtId(reader);
		} else if (tag.index === 2 && tag.type === TAG_LENGTH4) {
			withSubReader(reader, (sub) => decodeTextContent(sub, items, formats));
		} else if (tag.index === 3 && tag.type === TAG_LENGTH4) {
			withSubReader(reader, (sub) => {
				if (sub.remaining() >= 16) {
					posX = sub.readF64();
					posY = sub.readF64();
				}
			});
		} else if (tag.index === 4 && tag.type === TAG_BYTE4) {
			width = reader.readF32();
		} else {
			skipTagValue(reader, tag);
		}
	}

	return { ...block, kind: "root-text", decoded: true, blockId, posX, posY, width, items, formats };
}

function readerFor(data: Uint8Array): BinaryReader {
	return new BinaryReader(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
}

function withSubReader(reader: BinaryReader, callback: (sub: BinaryReader) => void): void {
	const length = reader.readU32();
	const sub = reader.slice(reader.tell(), length);
	try { callback(sub); } catch { /* preserve any successfully decoded siblings */ }
	reader.skip(length);
}

function decodeTextContent(reader: BinaryReader, items: CrdtTextItem[], formats: CrdtTextFormat[]): void {
	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_LENGTH4) {
			withSubReader(reader, (sub) => decodeItemsContainer(sub, items));
		} else if (tag.index === 2 && tag.type === TAG_LENGTH4) {
			withSubReader(reader, (sub) => decodeFormatsContainer(sub, formats));
		} else skipTagValue(reader, tag);
	}
}

function decodeItemsContainer(reader: BinaryReader, items: CrdtTextItem[]): void {
	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_LENGTH4) {
			withSubReader(reader, (sub) => decodeItemList(sub, items));
		} else skipTagValue(reader, tag);
	}
}

function decodeItemList(reader: BinaryReader, items: CrdtTextItem[]): void {
	const count = reader.readVarint();
	for (let i = 0; i < count && reader.remaining() > 0; i++) {
		const tag = readTag(reader);
		if (tag.type === TAG_LENGTH4) {
			withSubReader(reader, (sub) => {
				const item = decodeTextItem(sub);
				if (item) items.push(item);
			});
		} else skipTagValue(reader, tag);
	}
}

function decodeTextItem(reader: BinaryReader): CrdtTextItem | null {
	let itemId = null;
	let leftId: [number, number] = [0, 0];
	let rightId: [number, number] = [0, 0];
	let deletedLength = 0;
	let value: string | number = "";
	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 2 && tag.type === TAG_ID) itemId = readCrdtId(reader);
		else if (tag.index === 3 && tag.type === TAG_ID) leftId = readCrdtId(reader);
		else if (tag.index === 4 && tag.type === TAG_ID) rightId = readCrdtId(reader);
		else if (tag.index === 5 && tag.type === TAG_BYTE4) deletedLength = reader.readU32();
		else if (tag.index === 6 && tag.type === TAG_LENGTH4) {
			withSubReader(reader, (sub) => { value = decodeTextValue(sub); });
		} else skipTagValue(reader, tag);
	}
	return itemId ? { itemId, leftId, rightId, deletedLength, value } : null;
}

function decodeTextValue(reader: BinaryReader): string | number {
	const length = reader.readVarint();
	reader.readU8();
	let text = "";
	if (length > 0 && reader.remaining() >= length) {
		text = new TextDecoder("utf-8").decode(reader.readBytes(length));
	}
	if (reader.remaining() >= 2) {
		const position = reader.tell();
		try {
			const tag = readTag(reader);
			if (tag.index === 2 && tag.type === TAG_BYTE4) return reader.readU32();
		} catch { /* return decoded text */ }
		reader.seek(position);
	}
	return text;
}

function decodeFormatsContainer(reader: BinaryReader, formats: CrdtTextFormat[]): void {
	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_LENGTH4) {
			withSubReader(reader, (sub) => decodeFormatList(sub, formats));
		} else skipTagValue(reader, tag);
	}
}

function decodeFormatList(reader: BinaryReader, formats: CrdtTextFormat[]): void {
	const count = reader.readVarint();
	for (let i = 0; i < count && reader.remaining() > 0; i++) {
		const charId = readCrdtId(reader);
		let formatCode = 1;
		while (reader.remaining() > 0) {
			const tag = readTag(reader);
			if (tag.index === 1 && tag.type === TAG_ID) readCrdtId(reader);
			else if (tag.index === 2 && tag.type === TAG_LENGTH4) {
				withSubReader(reader, (sub) => {
					if (sub.remaining() >= 2) {
						sub.readU8();
						formatCode = sub.readU8();
					}
				});
				break;
			} else skipTagValue(reader, tag);
		}
		formats.push({ charId, formatCode });
	}
}
