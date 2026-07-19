/**
 * Unit tests for RemarkableCloudClient blob fetching.
 *
 * Focus: the reMarkable sync v3 `/files/{hash}` endpoint requires an
 * `rm-filename` header whose value matches the blob's logical name. These tests
 * assert the client sends the correct value for every blob type (regression test
 * for the "Failed to fetch file ... HTTP 400" bug).
 *
 * Run: npx tsx --test src/cloud-client.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
	RemarkableCloudClient,
	RemarkableCloudConflictError,
	SYNC_HOST,
	type FetchFn,
	type FetchResponse,
	type FileOps,
} from "./cloud-client";
import {
	encodeDocumentIndex,
	encodeRootIndex,
	parseSyncV3Index,
	sha256,
} from "./sync-v3-index";

const ROOT_HASH = "roothash000000000000000000000000";
const DOC_HASH = "dochash0000000000000000000000000";
const META_HASH = "metahash000000000000000000000000";
const DOC_UUID = "00000000-0000-4000-8000-000000000001";

function makeResponse(body: string, status = 200): FetchResponse {
	const bytes = new TextEncoder().encode(body);
	return {
		ok: status >= 200 && status < 300,
		status,
		text: async () => body,
		json: async () => JSON.parse(body),
		arrayBuffer: async () => bytes.buffer,
	};
}

function makeBinaryResponse(bytes: Uint8Array, status = 200): FetchResponse {
	return {
		ok: status >= 200 && status < 300,
		status,
		text: async () => new TextDecoder().decode(bytes),
		json: async () => JSON.parse(new TextDecoder().decode(bytes)),
		arrayBuffer: async () => bytes.buffer.slice(
			bytes.byteOffset,
			bytes.byteOffset + bytes.byteLength
		) as ArrayBuffer,
	};
}

interface Recorded {
	url: string;
	rmFilename?: string;
}

/** Mock FileOps that returns a token.json with a valid (far-future) user token. */
function mockFileOps(): FileOps {
	const token = JSON.stringify({
		device_token: "dev",
		user_token: "usr",
		user_token_expiry: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
	});
	return {
		readFile: async () => token,
		writeFile: async () => {},
		writeBinaryFile: async () => {},
		mkdir: async () => {},
		exists: async () => true,
		deleteFile: async () => {},
	};
}

/** Build a fetch mock that serves a one-document tree and records every call. */
function makeFetch(calls: Recorded[], parent = ""): FetchFn {
	const rootIndex = `3\n${DOC_HASH}:80000000:${DOC_UUID}:1:100`;
	const docIndex = `3\n${META_HASH}:0:${DOC_UUID}.metadata:1:50`;
	const metadata = JSON.stringify({ visibleName: "Test Doc", type: "DocumentType", parent });

	return async (url, options) => {
		const rmFilename = options?.headers?.["rm-filename"];
		calls.push({ url, rmFilename });

		if (url === `${SYNC_HOST}/sync/v3/root`) {
			return makeResponse(JSON.stringify({ hash: ROOT_HASH }));
		}
		if (url === `${SYNC_HOST}/sync/v3/files/${ROOT_HASH}`) return makeResponse(rootIndex);
		if (url === `${SYNC_HOST}/sync/v3/files/${DOC_HASH}`) return makeResponse(docIndex);
		if (url === `${SYNC_HOST}/sync/v3/files/${META_HASH}`) return makeResponse(metadata);
		return makeResponse("not found", 404);
	};
}

test("listDocuments sends rm-filename header for root, doc index, and content blobs", async () => {
	const calls: Recorded[] = [];
	const client = new RemarkableCloudClient("/cfg", mockFileOps(), makeFetch(calls));
	await client.init();

	const docs = await client.listDocuments();

	assert.equal(docs.length, 1);
	assert.equal(docs[0].name, "Test Doc");

	const byHash = (hash: string) =>
		calls.find((c) => c.url === `${SYNC_HOST}/sync/v3/files/${hash}`);

	// Root index blob must be requested as "root.docSchema".
	assert.equal(byHash(ROOT_HASH)?.rmFilename, "root.docSchema");
	// Per-document index blob must be requested as "<uuid>.docSchema".
	assert.equal(byHash(DOC_HASH)?.rmFilename, `${DOC_UUID}.docSchema`);
	// Content blob must be requested with its real filename from the index.
	assert.equal(byHash(META_HASH)?.rmFilename, `${DOC_UUID}.metadata`);
});

test("a document reparented to trash is marked trashed", async () => {
	const client = new RemarkableCloudClient("/cfg", mockFileOps(), makeFetch([], "trash"));
	await client.init();

	const docs = await client.listDocuments();

	assert.equal(docs.length, 1);
	assert.equal(docs[0].isTrashed, true);
});

test("every /files/ request carries a non-empty rm-filename header", async () => {
	const calls: Recorded[] = [];
	const client = new RemarkableCloudClient("/cfg", mockFileOps(), makeFetch(calls));
	await client.init();
	await client.listDocuments();

	const fileCalls = calls.filter((c) => c.url.includes("/sync/v3/files/"));
	assert.ok(fileCalls.length >= 3);
	for (const c of fileCalls) {
		assert.ok(c.rmFilename && c.rmFilename.length > 0, `missing rm-filename for ${c.url}`);
	}
});

test("downloadDocument requests content blobs with their real filenames", async () => {
	const calls: Recorded[] = [];
	const client = new RemarkableCloudClient("/cfg", mockFileOps(), makeFetch(calls));
	await client.init();

	const files = await client.downloadDocument(DOC_UUID);
	assert.ok(files.size > 0);

	const contentCall = calls.find(
		(c) => c.url === `${SYNC_HOST}/sync/v3/files/${META_HASH}`
	);
	assert.equal(contentCall?.rmFilename, `${DOC_UUID}.metadata`);
});

function uploadFixture(rootPutStatus = 200) {
	const metadataName = `${DOC_UUID}.metadata`;
	const pageName = `${DOC_UUID}/page-one.rm`;
	const oldMetadata = new TextEncoder().encode('{"visibleName":"Test Doc"}');
	const oldPage = new Uint8Array([1, 2, 3]);
	const oldDocumentIndex = encodeDocumentIndex([
		{ hash: sha256(oldMetadata), flags: "0", name: metadataName, version: 0, size: oldMetadata.length },
		{ hash: sha256(oldPage), flags: "0", name: pageName, version: 0, size: oldPage.length },
	]);
	const otherEntry = {
		hash: "ab".repeat(32),
		flags: "80000000",
		name: "other-doc",
		version: 1,
		size: 50,
	};
	const oldRootIndex = encodeRootIndex([
		{
			hash: oldDocumentIndex.hash,
			flags: "80000000",
			name: DOC_UUID,
			version: 2,
			size: oldMetadata.length + oldPage.length,
		},
		otherEntry,
	]);
	const puts: {
		url: string;
		filename: string;
		body: Uint8Array;
		xGoogHash: string;
	}[] = [];
	let rootBody = "";
	const fetchFn: FetchFn = async (url, options) => {
		if (options?.method === "PUT") {
			const body = typeof options.body === "string"
				? new TextEncoder().encode(options.body)
				: new Uint8Array(options.body ?? new ArrayBuffer(0));
			if (url === `${SYNC_HOST}/sync/v3/root`) {
				rootBody = new TextDecoder().decode(body);
				return makeResponse("{}", rootPutStatus);
			}
			puts.push({
				url,
				filename: options.headers?.["rm-filename"] ?? "",
				body,
				xGoogHash: options.headers?.["X-Goog-Hash"] ?? "",
			});
			return makeResponse("");
		}
		if (url === `${SYNC_HOST}/sync/v3/root`) {
			return makeResponse(JSON.stringify({ hash: oldRootIndex.hash, generation: 7 }));
		}
		if (url === `${SYNC_HOST}/sync/v3/files/${oldRootIndex.hash}`) {
			return makeBinaryResponse(oldRootIndex.data);
		}
		if (url === `${SYNC_HOST}/sync/v3/files/${oldDocumentIndex.hash}`) {
			return makeBinaryResponse(oldDocumentIndex.data);
		}
		return makeResponse("not found", 404);
	};
	return {
		fetchFn,
		puts,
		getRootBody: () => rootBody,
		oldDocumentIndex,
		oldMetadata,
		oldPage,
		metadataName,
		pageName,
		otherEntry,
	};
}

test("uploadDocument writes changed blobs and atomically advances the root", async () => {
	const fixture = uploadFixture();
	const client = new RemarkableCloudClient("/cfg", mockFileOps(), fixture.fetchFn);
	await client.init();
	const editedPage = new Uint8Array([1, 2, 3, 4]);

	const result = await client.uploadDocument(
		DOC_UUID,
		new Map([
			[fixture.metadataName, fixture.oldMetadata],
			[fixture.pageName, editedPage],
		]),
		fixture.oldDocumentIndex.hash
	);

	assert.deepEqual(result.changedFiles, [fixture.pageName]);
	assert.equal(fixture.puts.length, 3, "content, document index, and root index uploaded");
	assert.equal(fixture.puts[0].filename, fixture.pageName);
	assert.match(fixture.puts[0].xGoogHash, /^crc32c=[A-Za-z0-9+/]{6}==$/);
	assert.equal(fixture.puts[1].filename, `${DOC_UUID}.docSchema`);
	assert.equal(fixture.puts[2].filename, "root.docSchema");

	const uploadedRoot = parseSyncV3Index(fixture.puts[2].body);
	assert.ok(uploadedRoot.entries.some(({ name, hash }) =>
		name === fixture.otherEntry.name && hash === fixture.otherEntry.hash
	));
	assert.ok(uploadedRoot.entries.some(({ name, hash }) =>
		name === DOC_UUID && hash === result.newEntryHash
	));
	assert.deepEqual(JSON.parse(fixture.getRootBody()), {
		hash: result.newRootHash,
		generation: 7,
		broadcast: true,
	});
});

test("uploadDocument rejects a stale document before uploading any blobs", async () => {
	const fixture = uploadFixture();
	const client = new RemarkableCloudClient("/cfg", mockFileOps(), fixture.fetchFn);
	await client.init();

	await assert.rejects(
		() => client.uploadDocument(DOC_UUID, new Map(), "stale-hash"),
		RemarkableCloudConflictError
	);
	assert.equal(fixture.puts.length, 0);
});

test("uploadDocument reports a generation conflict without claiming success", async () => {
	const fixture = uploadFixture(409);
	const client = new RemarkableCloudClient("/cfg", mockFileOps(), fixture.fetchFn);
	await client.init();

	await assert.rejects(
		() => client.uploadDocument(
			DOC_UUID,
			new Map([
				[fixture.metadataName, fixture.oldMetadata],
				[fixture.pageName, new Uint8Array([9])],
			]),
			fixture.oldDocumentIndex.hash
		),
		RemarkableCloudConflictError
	);
	assert.equal(fixture.puts.length, 3, "uploaded blobs remain unreferenced after conflict");
});
