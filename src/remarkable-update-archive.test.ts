import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { decodeRemarkablePage } from "./remarkable/decode-page";
import { documentToMarkdown } from "./remarkable/document-to-markdown";
import type { RemarkableDocumentModel } from "./remarkable/document-model";
import { toDocumentPage } from "./remarkable/to-document-page";
import { updateArchiveFromMarkdown } from "./remarkable/update-archive-from-markdown";

const DOC_ID = "doc-one";
const PAGE_ID = "page-one";

function archive(): Map<string, Uint8Array> {
	const enc = (value: string) => new TextEncoder().encode(value);
	return new Map([
		[`${DOC_ID}.metadata`, enc(JSON.stringify({ visibleName: "Original", type: "DocumentType" }))],
		[`${DOC_ID}.content`, enc(JSON.stringify({ pages: [PAGE_ID] }))],
		[
			`${DOC_ID}/${PAGE_ID}.rm`,
			new Uint8Array(fs.readFileSync(path.join(
				"reference_sheets",
				"Text",
				"page_0_85400fd0-30ca-49d5-8867-e3cdbd85a037.rm"
			))),
		],
		["preserved.bin", new Uint8Array([1, 2, 3])],
	]);
}

function editedMarkdown(): string {
	const document: RemarkableDocumentModel = {
		id: DOC_ID,
		title: "Original",
		pages: [{
			id: PAGE_ID,
			elements: [
				{ type: "text", text: "Edited on Obsidian", style: "heading" },
				{ type: "text", text: "New task", style: "checkbox" },
			],
		}],
	};
	return documentToMarkdown(document);
}

test("edited Markdown updates page text while preserving unrelated archive files", async () => {
	const source = archive();
	const originalPage = source.get(`${DOC_ID}/${PAGE_ID}.rm`)!;
	const updated = await updateArchiveFromMarkdown(editedMarkdown(), source);

	assert.equal(updated.docId, DOC_ID);
	assert.equal(updated.title, "Original");
	assert.deepEqual(updated.changedPageIds, [PAGE_ID]);
	assert.deepEqual(updated.files.get("preserved.bin"), new Uint8Array([1, 2, 3]));
	assert.deepEqual(source.get(`${DOC_ID}/${PAGE_ID}.rm`), originalPage);

	const page = toDocumentPage(
		decodeRemarkablePage(updated.files.get(`${DOC_ID}/${PAGE_ID}.rm`)!),
		PAGE_ID
	);
	assert.deepEqual(page.elements, [
		{ type: "text", text: "Edited on Obsidian", style: "heading" },
		{ type: "text", text: "New task", style: "checkbox" },
	]);
	assert.equal(updated.files.get(`${DOC_ID}.metadata`), source.get(`${DOC_ID}.metadata`));
});

test("archive updates reject unsupported Markdown before changing files", async () => {
	const source = archive();
	const markdown = editedMarkdown().replace(
		"# Edited on Obsidian",
		"## Unsupported heading"
	);

	await assert.rejects(
		() => updateArchiveFromMarkdown(markdown, source),
		/Markdown cannot be synced.*not supported/
	);
	assert.deepEqual(source, archive());
});

test("unchanged Markdown preserves the original page bytes", async () => {
	const source = archive();
	const pageBytes = source.get(`${DOC_ID}/${PAGE_ID}.rm`)!;
	const model = decodeRemarkablePage(pageBytes);
	const markdown = documentToMarkdown({
		id: DOC_ID,
		title: "Original",
		pages: [toDocumentPage(model, PAGE_ID)],
	});

	const updated = await updateArchiveFromMarkdown(markdown, source);

	assert.deepEqual(updated.changedPageIds, []);
	assert.equal(updated.files.get(`${DOC_ID}/${PAGE_ID}.rm`), pageBytes);
});

test("archive updates reject page structure changes", async () => {
	const markdown = editedMarkdown().replace(
		"<!-- remarkable-page: page-one -->",
		"<!-- remarkable-page: different-page -->"
	);

	await assert.rejects(
		() => updateArchiveFromMarkdown(markdown, archive()),
		/Adding, removing, or reordering/
	);
});

test("archive updates reject title changes until cloud renames are supported", async () => {
	const markdown = editedMarkdown().replace(
		'remarkable-title: "Original"',
		'remarkable-title: "Renamed"'
	);

	await assert.rejects(
		() => updateArchiveFromMarkdown(markdown, archive()),
		/Renaming reMarkable documents/
	);
});
