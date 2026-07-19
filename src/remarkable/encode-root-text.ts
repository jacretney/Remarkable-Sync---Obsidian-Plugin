import { BinaryWriter } from "./binary-writer";
import type { DocumentPage, ParagraphStyle } from "./document-model";
import {
	BLOCK_ROOT_TEXT,
	TAG_BYTE4,
	TAG_ID,
	TAG_LENGTH4,
} from "./format";
import type {
	CrdtId,
	RemarkablePageModel,
	RootTextBlock,
} from "./model";

const STYLE_CODES: Record<ParagraphStyle, number> = {
	plain: 1,
	heading: 2,
	bold: 3,
	bullet: 4,
	"nested-bullet": 5,
	checkbox: 6,
	"checked-checkbox": 7,
	numbered: 10,
};

export function encodeDocumentPage(
	model: RemarkablePageModel,
	page: DocumentPage
): Uint8Array {
	const rootText = model.blocks.find(
		(block): block is RootTextBlock => block.kind === "root-text" && block.decoded
	);
	if (!rootText) {
		throw new Error(`Page ${page.id} has no editable root-text block.`);
	}

	const encodedRoot = encodeRootTextBlock(rootText, page);
	return concatenate([
		model.header,
		...model.blocks.map((block) => block === rootText ? encodedRoot : block.raw),
	]);
}

function encodeRootTextBlock(
	template: RootTextBlock,
	page: DocumentPage
): Uint8Array {
	const payload = encodeRootTextPayload(template, page);
	const writer = new BinaryWriter();
	writer.writeU32(payload.byteLength);
	writer.writeU8(template.header.reserved);
	writer.writeU8(template.header.minVersion);
	writer.writeU8(template.header.currentVersion);
	writer.writeU8(BLOCK_ROOT_TEXT);
	writer.writeBytes(payload);
	return writer.toUint8Array();
}

function encodeRootTextPayload(
	template: RootTextBlock,
	page: DocumentPage
): Uint8Array {
	const writer = new BinaryWriter();
	writeTag(writer, 1, TAG_ID);
	writeCrdtId(writer, template.blockId ?? [0, 0]);
	writeLengthDelimited(writer, 2, encodeTextContent(page));

	const position = new BinaryWriter();
	position.writeF64(template.posX);
	position.writeF64(template.posY);
	writeLengthDelimited(writer, 3, position.toUint8Array());

	writeTag(writer, 4, TAG_BYTE4);
	writer.writeF32(template.width);
	return writer.toUint8Array();
}

function encodeTextContent(page: DocumentPage): Uint8Array {
	const writer = new BinaryWriter();
	const paragraphs = page.elements.map((element) => element.text);
	const text = paragraphs.join("\n");
	writeLengthDelimited(writer, 1, encodeItemsContainer(text));
	writeLengthDelimited(writer, 2, encodeFormatsContainer(page));
	return writer.toUint8Array();
}

function encodeItemsContainer(text: string): Uint8Array {
	const container = new BinaryWriter();
	const list = new BinaryWriter();
	list.writeVarint(text ? 1 : 0);
	if (text) writeLengthDelimited(list, 0, encodeTextItem(text));
	writeLengthDelimited(container, 1, list.toUint8Array());
	return container.toUint8Array();
}

function encodeTextItem(text: string): Uint8Array {
	const writer = new BinaryWriter();
	writeTag(writer, 2, TAG_ID);
	writeCrdtId(writer, [1, 1]);
	writeTag(writer, 3, TAG_ID);
	writeCrdtId(writer, [0, 0]);
	writeTag(writer, 4, TAG_ID);
	writeCrdtId(writer, [0, 0]);
	writeTag(writer, 5, TAG_BYTE4);
	writer.writeU32(0);

	const value = new BinaryWriter();
	const encoded = new TextEncoder().encode(text);
	value.writeVarint(encoded.byteLength);
	value.writeU8(1);
	value.writeBytes(encoded);
	writeLengthDelimited(writer, 6, value.toUint8Array());
	return writer.toUint8Array();
}

function encodeFormatsContainer(page: DocumentPage): Uint8Array {
	const container = new BinaryWriter();
	const list = new BinaryWriter();
	list.writeVarint(page.elements.length);
	let precedingText = "";
	const textCharacterCount = [...page.elements.map((element) => element.text).join("\n")].length;
	for (let index = 0; index < page.elements.length; index++) {
		const element = page.elements[index];
		const precedingCharacterCount = [...precedingText].length;
		writeCrdtId(
			list,
			precedingCharacterCount === 0 ? [0, 0] : [1, precedingCharacterCount]
		);
		writeTag(list, 1, TAG_ID);
		writeCrdtId(list, [1, textCharacterCount + index + 1]);
		const format = new BinaryWriter();
		format.writeU8(17);
		format.writeU8(STYLE_CODES[element.style]);
		writeLengthDelimited(list, 2, format.toUint8Array());
		precedingText += element.text + "\n";
	}
	writeLengthDelimited(container, 1, list.toUint8Array());
	return container.toUint8Array();
}

function writeTag(writer: BinaryWriter, index: number, type: number): void {
	writer.writeVarint((index << 4) | type);
}

function writeCrdtId(writer: BinaryWriter, id: CrdtId): void {
	writer.writeU8(id[0]);
	writer.writeVarint(id[1]);
}

function writeLengthDelimited(
	writer: BinaryWriter,
	index: number,
	data: Uint8Array
): void {
	writeTag(writer, index, TAG_LENGTH4);
	writer.writeU32(data.byteLength);
	writer.writeBytes(data);
}

function concatenate(parts: Uint8Array[]): Uint8Array {
	const result = new Uint8Array(
		parts.reduce((length, part) => length + part.byteLength, 0)
	);
	let offset = 0;
	for (const part of parts) {
		result.set(part, offset);
		offset += part.byteLength;
	}
	return result;
}
