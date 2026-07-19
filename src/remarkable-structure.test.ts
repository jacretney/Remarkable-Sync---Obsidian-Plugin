import test from "node:test";
import assert from "node:assert/strict";
import { BinaryReader } from "./remarkable/binary-reader";
import { crdtKey, readCrdtId } from "./remarkable/crdt";
import {
	TAG_BYTE1,
	TAG_BYTE4,
	TAG_ID,
	TAG_LENGTH4,
} from "./remarkable/format";
import { readTag, skipTagValue } from "./remarkable/tagged-format";

test("CRDT helpers decode IDs and produce stable keys", () => {
	const reader = new BinaryReader(new Uint8Array([7, 0xac, 0x02]).buffer);
	const id = readCrdtId(reader);

	assert.deepEqual(id, [7, 300]);
	assert.equal(crdtKey(id), "7:300");
	assert.equal(reader.remaining(), 0);
});

test("readTag separates a tag's field index and wire type", () => {
	const rawTag = (5 << 4) | TAG_BYTE4;
	const tag = readTag(new BinaryReader(new Uint8Array([rawTag]).buffer));

	assert.deepEqual(tag, { index: 5, type: TAG_BYTE4 });
});

test("skipTagValue skips fixed, length-delimited, and CRDT ID values", () => {
	const data = new Uint8Array([
		0xaa,
		1, 2, 3, 4,
		3, 0, 0, 0, 5, 6, 7,
		9, 0xac, 0x02,
		0xff,
	]);
	const reader = new BinaryReader(data.buffer);

	skipTagValue(reader, { index: 1, type: TAG_BYTE1 });
	skipTagValue(reader, { index: 2, type: TAG_BYTE4 });
	skipTagValue(reader, { index: 3, type: TAG_LENGTH4 });
	skipTagValue(reader, { index: 4, type: TAG_ID });

	assert.equal(reader.readU8(), 0xff);
	assert.equal(reader.remaining(), 0);
});
