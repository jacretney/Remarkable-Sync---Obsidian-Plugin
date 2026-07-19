import test from "node:test";
import assert from "node:assert/strict";
import {
	crc32cBase64,
	encodeDocumentIndex,
	encodeRootIndex,
	parseSyncV3Index,
	sha256,
	type SyncV3IndexEntry,
} from "./sync-v3-index";

const entries: SyncV3IndexEntry[] = [
	{ hash: "22".repeat(32), flags: "0", name: "b.rm", version: 0, size: 20 },
	{ hash: "11".repeat(32), flags: "0", name: "a.content", version: 0, size: 10 },
];

test("sync-v3 indexes parse schema 3 documents and schema 4 roots", () => {
	const document = new TextEncoder().encode(
		`3\n${entries[0].hash}:0:b.rm:0:20\n`
	);
	const root = new TextEncoder().encode(
		`4\n0:.:1:30\n${entries[1].hash}:80000000:doc-id:2:30\n`
	);

	assert.deepEqual(parseSyncV3Index(document).entries, [entries[0]]);
	assert.deepEqual(parseSyncV3Index(root).entries, [{
		hash: entries[1].hash,
		flags: "80000000",
		name: "doc-id",
		version: 2,
		size: 30,
	}]);
});

test("document indexes sort entries and hash concatenated binary child hashes", () => {
	const encoded = encodeDocumentIndex(entries);
	const expectedHash = sha256(new Uint8Array([
		...new Uint8Array(32).fill(0x11),
		...new Uint8Array(32).fill(0x22),
	]));

	assert.equal(
		new TextDecoder().decode(encoded.data),
		`3\n${entries[1].hash}:0:a.content:0:10\n` +
		`${entries[0].hash}:0:b.rm:0:20\n`
	);
	assert.equal(encoded.hash, expectedHash);
});

test("root indexes include their summary and use a content SHA-256", () => {
	const rootEntries: SyncV3IndexEntry[] = [{
		hash: "aa".repeat(32),
		flags: "80000000",
		name: "doc-id",
		version: 2,
		size: 30,
	}];
	const encoded = encodeRootIndex(rootEntries);

	assert.equal(
		new TextDecoder().decode(encoded.data),
		`4\n0:.:1:30\n${rootEntries[0].hash}:80000000:doc-id:2:30\n`
	);
	assert.equal(encoded.hash, sha256(encoded.data));
});

test("CRC32C is encoded in network byte order for X-Goog-Hash", () => {
	assert.equal(crc32cBase64(new TextEncoder().encode("123456789")), "4waSgw==");
});
