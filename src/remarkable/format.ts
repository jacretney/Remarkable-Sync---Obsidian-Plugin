export const HEADER_LENGTH = 43;

export const BLOCK_SCENE_TREE = 1;
export const BLOCK_TREE_NODE = 2;
export const BLOCK_LINE_ITEM = 5;
export const BLOCK_ROOT_TEXT = 7;

export const TAG_BYTE1 = 0x1;
export const TAG_BYTE4 = 0x4;
export const TAG_BYTE8 = 0x8;
export const TAG_LENGTH4 = 0xC;
export const TAG_ID = 0xF;

export const ITEM_LINE = 3;

export type RemarkableBlockKind =
	| "scene-tree"
	| "tree-node"
	| "line-item"
	| "root-text"
	| "unknown";

export function blockKind(blockType: number): RemarkableBlockKind {
	switch (blockType) {
		case BLOCK_SCENE_TREE: return "scene-tree";
		case BLOCK_TREE_NODE: return "tree-node";
		case BLOCK_LINE_ITEM: return "line-item";
		case BLOCK_ROOT_TEXT: return "root-text";
		default: return "unknown";
	}
}
