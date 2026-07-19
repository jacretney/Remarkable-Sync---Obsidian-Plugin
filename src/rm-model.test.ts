import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { decodeRemarkablePage } from "./remarkable/decode-page";
import { HEADER_LENGTH } from "./remarkable/format";
import { toRenderPage } from "./remarkable/to-render-page";
import { parseRmFile } from "./rm-parser";

function findRmFixtures(directory: string): string[] {
	return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const entryPath = path.join(directory, entry.name);
		if (entry.isDirectory()) return findRmFixtures(entryPath);
		return entry.isFile() && entry.name.endsWith(".rm") ? [entryPath] : [];
	});
}

function concatenate(parts: Uint8Array[]): Uint8Array {
	const length = parts.reduce((total, part) => total + part.byteLength, 0);
	const result = new Uint8Array(length);
	let offset = 0;
	for (const part of parts) {
		result.set(part, offset);
		offset += part.byteLength;
	}
	return result;
}

function makeRmFile(blockType: number, payload: Uint8Array): Uint8Array {
	const data = new Uint8Array(HEADER_LENGTH + 8 + payload.byteLength);
	const header = new TextEncoder().encode("reMarkable .lines file, version=6");
	data.set(header, 0);
	const view = new DataView(data.buffer);
	view.setUint32(HEADER_LENGTH, payload.byteLength, true);
	data[HEADER_LENGTH + 4] = 0;
	data[HEADER_LENGTH + 5] = 1;
	data[HEADER_LENGTH + 6] = 1;
	data[HEADER_LENGTH + 7] = blockType;
	data.set(payload, HEADER_LENGTH + 8);
	return data;
}

test("decoded block envelopes preserve every byte of a reference .rm file", () => {
	const fixturePath = path.join(
		"reference_sheets",
		"Text",
		"page_0_85400fd0-30ca-49d5-8867-e3cdbd85a037.rm"
	);
	const source = new Uint8Array(fs.readFileSync(fixturePath));
	const model = decodeRemarkablePage(source);
	const reconstructed = concatenate([
		model.header,
		...model.blocks.map((block) => block.raw),
	]);

	assert.equal(model.diagnostics.length, 0);
	assert.ok(model.blocks.length > 0);
	assert.deepEqual(reconstructed, source);
});

test("every reference .rm fixture decodes losslessly and projects successfully", () => {
	const fixturePaths = findRmFixtures("reference_sheets");

	assert.ok(fixturePaths.length > 0);
	for (const fixturePath of fixturePaths) {
		const source = new Uint8Array(fs.readFileSync(fixturePath));
		const model = decodeRemarkablePage(source);
		const reconstructed = concatenate([
			model.header,
			...model.blocks.map((block) => block.raw),
		]);

		assert.deepEqual(model.diagnostics, [], fixturePath);
		assert.deepEqual(reconstructed, source, fixturePath);
		assert.doesNotThrow(() => toRenderPage(model), fixturePath);
	}
});

test("unknown blocks are retained with their header and payload", () => {
	const source = makeRmFile(99, new Uint8Array([1, 2, 3]));
	const model = decodeRemarkablePage(source);

	assert.equal(model.blocks.length, 1);
	assert.equal(model.blocks[0].kind, "unknown");
	assert.equal(model.blocks[0].decoded, false);
	assert.equal(model.blocks[0].header.blockType, 99);
	assert.deepEqual(model.blocks[0].data, new Uint8Array([1, 2, 3]));
	assert.deepEqual(model.blocks[0].raw, source.slice(HEADER_LENGTH));
});

test("malformed known blocks remain available as raw data with a diagnostic", () => {
	const source = makeRmFile(1, new Uint8Array([1, 2, 3]));
	const model = decodeRemarkablePage(source);

	assert.equal(model.blocks.length, 1);
	assert.equal(model.blocks[0].kind, "scene-tree");
	assert.equal(model.blocks[0].decoded, false);
	assert.deepEqual(model.blocks[0].raw, source.slice(HEADER_LENGTH));
	assert.equal(model.diagnostics.length, 1);
	assert.match(model.diagnostics[0].message, /Could not decode scene-tree block/);
});

test("malformed line-item blocks remain raw when their CRDT identity is missing", () => {
	const source = makeRmFile(5, new Uint8Array([1, 2, 3]));
	const model = decodeRemarkablePage(source);

	assert.equal(model.blocks.length, 1);
	assert.equal(model.blocks[0].kind, "line-item");
	assert.equal(model.blocks[0].decoded, false);
	assert.equal(model.diagnostics.length, 1);
	assert.match(model.diagnostics[0].message, /line-item block/);
});

test("a truncated block is reported without exposing a partial block", () => {
	const source = makeRmFile(99, new Uint8Array([1, 2, 3]));
	const truncated = source.slice(0, source.length - 1);
	const model = decodeRemarkablePage(truncated);

	assert.equal(model.blocks.length, 0);
	assert.equal(model.diagnostics.length, 1);
	assert.equal(model.diagnostics[0].severity, "error");
});

test("trailing bytes are retained as a diagnostic without hiding valid blocks", () => {
	const source = makeRmFile(99, new Uint8Array([1, 2, 3]));
	const withTrailingBytes = concatenate([source, new Uint8Array([4, 5, 6])]);
	const model = decodeRemarkablePage(withTrailingBytes);

	assert.equal(model.blocks.length, 1);
	assert.equal(model.diagnostics.length, 1);
	assert.match(model.diagnostics[0].message, /3 trailing byte/);
});

test("the compatibility parser projects the text fixture without changing its render model", () => {
	const fixturePath = path.join(
		"reference_sheets",
		"Text",
		"page_0_85400fd0-30ca-49d5-8867-e3cdbd85a037.rm"
	);
	const source = fs.readFileSync(fixturePath);
	const data = source.buffer.slice(
		source.byteOffset,
		source.byteOffset + source.byteLength
	) as ArrayBuffer;
	const page = parseRmFile(data);

	assert.equal(page.width, 1404);
	assert.equal(page.height, 1872);
	assert.deepEqual(page.layers, []);
	assert.equal(page.textBlocks.length, 1);
	assert.equal(
		page.textBlocks[0].text,
		"Title\nSub Title\nText\nBulletpoints\nCheckbox\nNumbered point\n\nBold\nItalic"
	);
	assert.equal(page.textBlocks[0].posX, -576);
	assert.equal(page.textBlocks[0].posY, 234);
	assert.equal(page.textBlocks[0].width, 1152);
	assert.deepEqual(
		[...page.textBlocks[0].paragraphStyles].sort(([a], [b]) => a - b),
		[[0, 2], [6, 3], [21, 4], [34, 6], [43, 10], [58, 1]]
	);
});

test("root-text blocks retain their CRDT source records and formatting", () => {
	const fixturePath = path.join(
		"reference_sheets",
		"Text",
		"page_0_85400fd0-30ca-49d5-8867-e3cdbd85a037.rm"
	);
	const model = decodeRemarkablePage(
		new Uint8Array(fs.readFileSync(fixturePath))
	);
	const textBlock = model.blocks.find(
		(block) => block.kind === "root-text" && block.decoded
	);

	assert.ok(textBlock?.kind === "root-text" && textBlock.decoded);
	assert.deepEqual(textBlock.blockId, [0, 0]);
	assert.equal(textBlock.posX, -576);
	assert.equal(textBlock.posY, 234);
	assert.equal(textBlock.width, 1152);
	assert.equal(textBlock.items.length, 17);
	assert.deepEqual(textBlock.items[0], {
		itemId: [1, 15],
		leftId: [0, 0],
		rightId: [0, 0],
		deletedLength: 0,
		value: "Title\n",
	});
	assert.deepEqual(textBlock.formats, [
		{ charId: [1, 81], formatCode: 1 },
		{ charId: [1, 53], formatCode: 6 },
		{ charId: [1, 39], formatCode: 4 },
		{ charId: [1, 20], formatCode: 3 },
		{ charId: [1, 64], formatCode: 10 },
		{ charId: [0, 0], formatCode: 2 },
	]);
});

test("scene blocks decode into typed models without changing stroke projection", () => {
	const fixturePath = path.join(
		"reference_sheets",
		"Layers",
		"page_0_cf069a38-f7ae-4ed4-932d-7f0649dc28c0.rm"
	);
	const source = fs.readFileSync(fixturePath);
	const model = decodeRemarkablePage(new Uint8Array(source));
	const sceneBlocks = model.blocks.flatMap((block) =>
		block.kind === "scene-tree" && block.decoded ? [block] : []
	);
	const treeNodes = model.blocks.flatMap((block) =>
		block.kind === "tree-node" && block.decoded ? [block] : []
	);

	assert.equal(model.diagnostics.length, 0);
	assert.equal(sceneBlocks.length, 3);
	assert.deepEqual(
		sceneBlocks.map(({ treeId, nodeId, parentId }) => ({ treeId, nodeId, parentId })),
		[
			{ treeId: [0, 11], nodeId: [0, 0], parentId: [0, 1] },
			{ treeId: [1, 20], nodeId: [0, 0], parentId: [0, 1] },
			{ treeId: [1, 27], nodeId: [0, 0], parentId: [0, 1] },
		]
	);
	assert.equal(treeNodes.length, 4);
	assert.deepEqual(treeNodes[0].nodeId, [0, 1]);

	const data = source.buffer.slice(
		source.byteOffset,
		source.byteOffset + source.byteLength
	) as ArrayBuffer;
	const page = parseRmFile(data);
	assert.equal(page.layers.length, 1);
	assert.equal(page.layers[0].strokes.length, 9);
	assert.equal(
		page.layers[0].strokes.reduce(
			(total, stroke) => total + stroke.points.length,
			0
		),
		530
	);
});

test("render projection does not mutate the intermediary model", () => {
	const fixturePath = path.join(
		"reference_sheets",
		"Layers",
		"page_0_cf069a38-f7ae-4ed4-932d-7f0649dc28c0.rm"
	);
	const model = decodeRemarkablePage(
		new Uint8Array(fs.readFileSync(fixturePath))
	);
	const line = model.blocks.find(
		(block) => block.kind === "line-item" && block.decoded && block.stroke
	);

	assert.ok(line?.kind === "line-item" && line.decoded && line.stroke);
	const originalPoint = { ...line.stroke.points[0] };
	const firstProjection = toRenderPage(model);
	const secondProjection = toRenderPage(model);

	assert.deepEqual(line.stroke.points[0], originalPoint);
	assert.deepEqual(secondProjection, firstProjection);
});

test("line-item blocks retain CRDT identity, deletions, and decoded stroke points", () => {
	const layersPath = path.join(
		"reference_sheets",
		"Layers",
		"page_0_cf069a38-f7ae-4ed4-932d-7f0649dc28c0.rm"
	);
	const layersModel = decodeRemarkablePage(
		new Uint8Array(fs.readFileSync(layersPath))
	);
	const layerLines = layersModel.blocks.flatMap((block) =>
		block.kind === "line-item" && block.decoded ? [block] : []
	);

	assert.equal(layerLines.length, 11);
	assert.equal(layerLines.filter((block) => block.stroke !== null).length, 9);
	assert.equal(layerLines.filter((block) => block.deletedLength > 0).length, 2);
	assert.deepEqual(layerLines[0].itemId, [1, 15]);
	assert.equal(layerLines[0].deletedLength, 1);
	assert.equal(layerLines[0].stroke, null);

	const checklistPath = path.join(
		"reference_sheets",
		"Checklist",
		"page_0_3389feff-3891-4309-9bff-ec22c6ac399d.rm"
	);
	const checklistModel = decodeRemarkablePage(
		new Uint8Array(fs.readFileSync(checklistPath))
	);
	const firstStroke = checklistModel.blocks.find(
		(block) => block.kind === "line-item" && block.decoded && block.stroke
	);

	assert.ok(
		firstStroke?.kind === "line-item" &&
		firstStroke.decoded &&
		firstStroke.stroke
	);
	assert.deepEqual(firstStroke.parentId, [0, 11]);
	assert.deepEqual(firstStroke.itemId, [1, 15]);
	assert.equal(firstStroke.stroke.penType, 15);
	assert.equal(firstStroke.stroke.thicknessScale, 2);
	assert.equal(firstStroke.stroke.points.length, 306);
	assert.deepEqual(firstStroke.stroke.points[0], {
		x: -573.7249755859375,
		y: 253.83091735839844,
		speed: 0,
		width: 12,
		direction: 0,
		pressure: 3,
	});
});
