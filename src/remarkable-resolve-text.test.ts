import test from "node:test";
import assert from "node:assert/strict";
import type { CrdtTextItem, RootTextBlock } from "./remarkable/model";
import { resolveRootTextBlock } from "./remarkable/resolve-text";

function rootText(
	items: CrdtTextItem[],
	formats: RootTextBlock["formats"] = []
): RootTextBlock {
	return {
		index: 0,
		kind: "root-text",
		decoded: true,
		header: { length: 0, reserved: 0, minVersion: 1, currentVersion: 1, blockType: 7 },
		data: new Uint8Array(),
		raw: new Uint8Array(),
		blockId: [0, 0],
		posX: -576,
		posY: 234,
		width: 1152,
		items,
		formats,
	};
}

test("text resolution orders concurrent items deterministically", () => {
	const resolved = resolveRootTextBlock(rootText([
		{ itemId: [2, 1], leftId: [0, 0], rightId: [0, 0], deletedLength: 0, value: "B" },
		{ itemId: [1, 1], leftId: [0, 0], rightId: [0, 0], deletedLength: 0, value: "A" },
	]));

	assert.equal(resolved?.text, "AB");
	assert.equal(resolved?.charPositions.get("1:1"), 0);
	assert.equal(resolved?.charPositions.get("2:1"), 1);
});

test("text resolution excludes deletion records while preserving their ordering", () => {
	const resolved = resolveRootTextBlock(rootText([
		{ itemId: [1, 1], leftId: [0, 0], rightId: [1, 2], deletedLength: 0, value: "A" },
		{ itemId: [1, 2], leftId: [1, 1], rightId: [1, 3], deletedLength: 1, value: "" },
		{ itemId: [1, 3], leftId: [1, 2], rightId: [0, 0], deletedLength: 0, value: "C" },
	]));

	assert.equal(resolved?.text, "AC");
	assert.equal(resolved?.charPositions.has("1:2"), false);
});

test("text resolution maps paragraph formats onto visible character offsets", () => {
	const resolved = resolveRootTextBlock(rootText(
		[{ itemId: [1, 1], leftId: [0, 0], rightId: [0, 0], deletedLength: 0, value: "A\nB" }],
		[
			{ charId: [0, 0], formatCode: 2 },
			{ charId: [1, 2], formatCode: 4 },
		]
	));

	assert.equal(resolved?.text, "A\nB");
	assert.deepEqual([...(resolved?.paragraphStyles ?? [])], [[0, 2], [2, 4]]);
});

test("text resolution returns null for empty or cyclic content", () => {
	assert.equal(resolveRootTextBlock(rootText([])), null);
	assert.equal(resolveRootTextBlock(rootText([
		{ itemId: [1, 1], leftId: [1, 2], rightId: [1, 2], deletedLength: 0, value: "A" },
		{ itemId: [1, 2], leftId: [1, 1], rightId: [1, 1], deletedLength: 0, value: "B" },
	])), null);
});
