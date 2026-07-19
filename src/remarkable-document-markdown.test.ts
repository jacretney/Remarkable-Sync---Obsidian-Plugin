import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { decodeRemarkablePage } from "./remarkable/decode-page";
import { documentToMarkdown } from "./remarkable/document-to-markdown";
import { markdownToDocument } from "./remarkable/markdown-to-document";
import type { RemarkableDocumentModel } from "./remarkable/document-model";
import { toDocumentPage } from "./remarkable/to-document-page";

test("typed reMarkable paragraphs project into a semantic document page", () => {
	const fixturePath = path.join(
		"reference_sheets",
		"Text",
		"page_0_85400fd0-30ca-49d5-8867-e3cdbd85a037.rm"
	);
	const model = decodeRemarkablePage(
		new Uint8Array(fs.readFileSync(fixturePath))
	);
	const page = toDocumentPage(model, "page-one");

	assert.equal(page.id, "page-one");
	assert.deepEqual(
		page.elements.map(({ text, style }) => ({ text, style })),
		[
			{ text: "Title", style: "heading" },
			{ text: "Sub Title", style: "bold" },
			{ text: "Text", style: "plain" },
			{ text: "Bulletpoints", style: "bullet" },
			{ text: "Checkbox", style: "checkbox" },
			{ text: "Numbered point", style: "numbered" },
			{ text: "", style: "plain" },
			{ text: "Bold", style: "plain" },
			{ text: "Italic", style: "plain" },
		]
	);
});

test("semantic documents render as editable Markdown with stable page markers", () => {
	const document: RemarkableDocumentModel = {
		id: "doc-one",
		title: "Test document",
		pages: [
			{
				id: "page-one",
				elements: [
					{ type: "text", text: "Title", style: "heading" },
					{ type: "text", text: "Important", style: "bold" },
					{ type: "text", text: "First", style: "bullet" },
					{ type: "text", text: "Child", style: "nested-bullet" },
					{ type: "text", text: "Todo", style: "checkbox" },
					{ type: "text", text: "Done", style: "checked-checkbox" },
					{ type: "text", text: "Ordered", style: "numbered" },
				],
			},
			{ id: "page-two", elements: [] },
		],
	};

	assert.equal(
		documentToMarkdown(document),
		"---\n" +
		"remarkable-id: \"doc-one\"\n" +
		"remarkable-title: \"Test document\"\n" +
		"---\n\n" +
		"<!-- remarkable-page: page-one -->\n" +
		"# Title\n" +
		"**Important**\n" +
		"- First\n" +
		"  - Child\n" +
		"- [ ] Todo\n" +
		"- [x] Done\n" +
		"1. Ordered\n" +
		"<!-- remarkable-page: page-two -->\n"
	);
});

test("generated Markdown round-trips through the semantic document model", () => {
	const original: RemarkableDocumentModel = {
		id: "doc-one",
		title: "Round trip",
		pages: [
			{
				id: "page-one",
				elements: [
					{ type: "text", text: "Title", style: "heading" },
					{ type: "text", text: "Strong", style: "bold" },
					{ type: "text", text: "Item", style: "bullet" },
					{ type: "text", text: "Child", style: "nested-bullet" },
					{ type: "text", text: "Todo", style: "checkbox" },
					{ type: "text", text: "Done", style: "checked-checkbox" },
					{ type: "text", text: "First", style: "numbered" },
					{ type: "text", text: "", style: "plain" },
					{ type: "text", text: "Body", style: "plain" },
					{
						type: "text",
						text: "Literal **stars**, [brackets], `ticks`, and \\slashes",
						style: "plain",
					},
				],
			},
		],
	};

	const result = markdownToDocument(documentToMarkdown(original));

	assert.equal(result.canSync, true);
	assert.deepEqual(result.diagnostics, []);
	assert.deepEqual(result.model, original);
});

test("Markdown parser preserves identity and reports unsupported content", () => {
	const result = markdownToDocument(
		"---\n" +
		"remarkable-id: \"doc-one\"\n" +
		"remarkable-title: \"Edited in Obsidian\"\n" +
		"---\n\n" +
		"<!-- remarkable-page: page-one -->\n" +
		"## Unsupported heading\n" +
		"Normal text\n"
	);

	assert.equal(result.canSync, false);
	assert.equal(result.model?.id, "doc-one");
	assert.equal(result.model?.title, "Edited in Obsidian");
	assert.equal(result.model?.pages[0].id, "page-one");
	assert.deepEqual(result.model?.pages[0].elements, [
		{ type: "text", text: "Normal text", style: "plain" },
	]);
	assert.match(result.diagnostics[0].message, /not supported/);
});

test("Markdown without reMarkable identity cannot be synced", () => {
	const result = markdownToDocument("# Ordinary Obsidian note\n");

	assert.equal(result.canSync, false);
	assert.equal(result.model, null);
	assert.ok(result.diagnostics.some(({ message }) => /remarkable-id/.test(message)));
	assert.ok(result.diagnostics.some(({ message }) => /page markers/.test(message)));
});
