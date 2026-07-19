import test from "node:test";
import assert from "node:assert/strict";
import { BinaryReader } from "./remarkable/binary-reader";

test("BinaryReader reads little-endian numbers and advances its position", () => {
	const data = new ArrayBuffer(19);
	const view = new DataView(data);
	view.setUint8(0, 0x7f);
	view.setUint16(1, 0x1234, true);
	view.setUint32(3, 0x12345678, true);
	view.setFloat32(7, 1.5, true);
	view.setFloat64(11, -2.25, true);
	const reader = new BinaryReader(data);

	assert.equal(reader.readU8(), 0x7f);
	assert.equal(reader.readU16(), 0x1234);
	assert.equal(reader.readU32(), 0x12345678);
	assert.equal(reader.readF32(), 1.5);
	assert.equal(reader.readF64(), -2.25);
	assert.equal(reader.tell(), 19);
	assert.equal(reader.remaining(), 0);
});

test("BinaryReader decodes single-byte and multi-byte varints", () => {
	const reader = new BinaryReader(new Uint8Array([
		0x7f,
		0xac, 0x02,
		0x80, 0x80, 0x01,
	]).buffer);

	assert.equal(reader.readVarint(), 127);
	assert.equal(reader.readVarint(), 300);
	assert.equal(reader.readVarint(), 16384);
	assert.equal(reader.remaining(), 0);
});

test("BinaryReader slices share the requested window without changing the parent", () => {
	const reader = new BinaryReader(new Uint8Array([10, 20, 30, 40]).buffer);
	const child = reader.slice(1, 2);

	assert.deepEqual(child.readBytes(2), new Uint8Array([20, 30]));
	assert.equal(reader.tell(), 0);
	assert.equal(reader.readU8(), 10);
});

test("BinaryReader throws on reads past the available data", () => {
	const reader = new BinaryReader(new Uint8Array([1]).buffer);

	assert.equal(reader.readU8(), 1);
	assert.throws(() => reader.readU8(), /EOF/);
	assert.throws(
		() => new BinaryReader(new Uint8Array([1, 2]).buffer).readU32(),
		/EOF/
	);
});
