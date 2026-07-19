import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { importDocument } from "./document-import-strategy";

function notebookArchive(
	docId: string,
	pageId: string,
	fixtureFolder: string
): Map<string, Uint8Array> {
	const enc = (value: string) => new TextEncoder().encode(value);
	const fixtureName = fs.readdirSync(path.join("reference_sheets", fixtureFolder))
		.find((name) => name.endsWith(".rm"));
	assert.ok(fixtureName);
	return new Map([
		[`${docId}.metadata`, enc(JSON.stringify({ visibleName: "Strategy test" }))],
		[`${docId}.content`, enc(JSON.stringify({ pages: [pageId] }))],
		[
			`${docId}/${pageId}.rm`,
			new Uint8Array(fs.readFileSync(
				path.join("reference_sheets", fixtureFolder, fixtureName)
			)),
		],
	]);
}

test("Markdown preference selects Markdown for a typed-text notebook", async () => {
	const imported = await importDocument(
		"typed-doc",
		notebookArchive("typed-doc", "typed-page", "Text"),
		"markdown"
	);

	assert.equal(imported.format, "markdown");
	assert.equal(imported.extension, ".md");
	assert.equal(imported.writeAsText, true);
	assert.match(new TextDecoder().decode(imported.data), /# Title/);
});

test("Markdown preference falls back to PDF when a notebook contains ink", async () => {
	const imported = await importDocument(
		"ink-doc",
		notebookArchive("ink-doc", "ink-page", "Layers"),
		"markdown"
	);

	assert.equal(imported.format, "pdf");
	assert.equal(imported.extension, ".pdf");
	assert.equal(imported.writeAsText, false);
});

test("PDF preference always selects PDF even for typed-text notebooks", async () => {
	const imported = await importDocument(
		"typed-doc",
		notebookArchive("typed-doc", "typed-page", "Text"),
		"pdf"
	);

	assert.equal(imported.format, "pdf");
	assert.equal(imported.extension, ".pdf");
});
