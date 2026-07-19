import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { decodeRemarkablePage } from "./remarkable/decode-page";
import { encodeDocumentPage } from "./remarkable/encode-root-text";
import type { DocumentPage } from "./remarkable/document-model";
import { toDocumentPage } from "./remarkable/to-document-page";

const FIXTURE_PATH = path.join(
	"reference_sheets",
	"Text",
	"page_0_85400fd0-30ca-49d5-8867-e3cdbd85a037.rm"
);

test("semantic text encodes into a decodable v6 root-text block", () => {
	const source = decodeRemarkablePage(
		new Uint8Array(fs.readFileSync(FIXTURE_PATH))
	);
	const edited: DocumentPage = {
		id: "edited-page",
		elements: [
			{ type: "text", text: "Edited title", style: "heading" },
			{ type: "text", text: "Important", style: "bold" },
			{ type: "text", text: "A bullet", style: "bullet" },
			{ type: "text", text: "A child", style: "nested-bullet" },
			{ type: "text", text: "Todo", style: "checkbox" },
			{ type: "text", text: "Done", style: "checked-checkbox" },
			{ type: "text", text: "First", style: "numbered" },
			{ type: "text", text: "Unicode: café ☕", style: "plain" },
			{ type: "text", text: "After Unicode", style: "heading" },
		],
	};

	const encoded = encodeDocumentPage(source, edited);
	const decoded = decodeRemarkablePage(encoded);

	assert.deepEqual(decoded.diagnostics, []);
	assert.deepEqual(toDocumentPage(decoded, edited.id), edited);
});

test("encoding text preserves every non-text block byte-for-byte", () => {
	const sourceBytes = new Uint8Array(fs.readFileSync(FIXTURE_PATH));
	const source = decodeRemarkablePage(sourceBytes);
	const page = toDocumentPage(source, "page-one");
	page.elements[0].text = "Changed";

	const decoded = decodeRemarkablePage(encodeDocumentPage(source, page));
	const sourceNonText = source.blocks
		.filter((block) => block.kind !== "root-text")
		.map((block) => block.raw);
	const encodedNonText = decoded.blocks
		.filter((block) => block.kind !== "root-text")
		.map((block) => block.raw);

	assert.deepEqual(encodedNonText, sourceNonText);
});

test("pages without a root-text block cannot be edited as typed text", () => {
	const fixturePath = path.join(
		"reference_sheets",
		"Layers",
		"page_0_cf069a38-f7ae-4ed4-932d-7f0649dc28c0.rm"
	);
	const source = decodeRemarkablePage(
		new Uint8Array(fs.readFileSync(fixturePath))
	);

	assert.throws(
		() => encodeDocumentPage(source, {
			id: "ink-page",
			elements: [{ type: "text", text: "New text", style: "plain" }],
		}),
		/no editable root-text block/
	);
});
