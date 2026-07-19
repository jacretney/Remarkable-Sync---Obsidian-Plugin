import test from "node:test";
import assert from "node:assert/strict";
import {
	BLOCK_LINE_ITEM,
	BLOCK_ROOT_TEXT,
	BLOCK_SCENE_TREE,
	BLOCK_TREE_NODE,
	blockKind,
} from "./remarkable/format";

test("blockKind classifies every supported block type", () => {
	assert.equal(blockKind(BLOCK_SCENE_TREE), "scene-tree");
	assert.equal(blockKind(BLOCK_TREE_NODE), "tree-node");
	assert.equal(blockKind(BLOCK_LINE_ITEM), "line-item");
	assert.equal(blockKind(BLOCK_ROOT_TEXT), "root-text");
});

test("blockKind retains unsupported block types as unknown", () => {
	assert.equal(blockKind(0), "unknown");
	assert.equal(blockKind(99), "unknown");
});
