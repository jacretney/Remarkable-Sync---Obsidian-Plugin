import type { RemarkableBlockKind } from "./format";

export type CrdtId = [number, number];

export enum PenType {
	BRUSH = 0,
	PENCIL_1 = 1,
	BALLPOINT_1 = 2,
	MARKER_1 = 3,
	FINELINER_1 = 4,
	HIGHLIGHTER_1 = 5,
	ERASER = 6,
	MECHANICAL_PENCIL_1 = 7,
	ERASER_AREA = 8,
	PAINTBRUSH_2 = 12,
	MECHANICAL_PENCIL_2 = 13,
	PENCIL_2 = 14,
	BALLPOINT_2 = 15,
	MARKER_2 = 16,
	FINELINER_2 = 17,
	HIGHLIGHTER_2 = 18,
	CALLIGRAPHY = 21,
	SHADER = 23,
}

export interface Point {
	x: number;
	y: number;
	speed: number;
	direction: number;
	width: number;
	pressure: number;
}

export interface Stroke {
	penType: number;
	color: number;
	colorArgb: number | null;
	thicknessScale: number;
	points: Point[];
}

export interface RemarkableBlockHeader {
	length: number;
	reserved: number;
	minVersion: number;
	currentVersion: number;
	blockType: number;
}

interface RemarkableBlockBase {
	index: number;
	kind: RemarkableBlockKind;
	header: RemarkableBlockHeader;
	data: Uint8Array;
	raw: Uint8Array;
}

/**
 * Lossless envelope for a block in a v6 .rm file. Known block payloads are
 * interpreted by the parser, while raw bytes remain available for a future
 * encoder and for block types this version does not understand.
 */
export interface RawRemarkableBlock extends RemarkableBlockBase {
	decoded: false;
}

export interface SceneTreeBlock extends RemarkableBlockBase {
	kind: "scene-tree";
	decoded: true;
	treeId: CrdtId;
	nodeId: CrdtId;
	parentId: CrdtId;
}

export interface TreeNodeBlock extends RemarkableBlockBase {
	kind: "tree-node";
	decoded: true;
	nodeId: CrdtId;
	anchorOriginX: number | null;
	anchorOriginY: number | null;
	anchorId: CrdtId | null;
}

export interface LineItemBlock extends RemarkableBlockBase {
	kind: "line-item";
	decoded: true;
	parentId: CrdtId;
	itemId: CrdtId | null;
	leftId: CrdtId | null;
	rightId: CrdtId | null;
	deletedLength: number;
	stroke: Stroke | null;
}

export interface CrdtTextItem {
	itemId: CrdtId;
	leftId: CrdtId;
	rightId: CrdtId;
	deletedLength: number;
	value: string | number;
}

export interface CrdtTextFormat {
	charId: CrdtId;
	formatCode: number;
}

export interface RootTextBlock extends RemarkableBlockBase {
	kind: "root-text";
	decoded: true;
	blockId: CrdtId | null;
	posX: number;
	posY: number;
	width: number;
	items: CrdtTextItem[];
	formats: CrdtTextFormat[];
}

export type RemarkableBlock =
	| RawRemarkableBlock
	| SceneTreeBlock
	| TreeNodeBlock
	| LineItemBlock
	| RootTextBlock;

export interface ParseDiagnostic {
	severity: "warning" | "error";
	message: string;
	blockIndex?: number;
	blockType?: number;
}

export interface RemarkablePageModel {
	header: Uint8Array;
	blocks: RemarkableBlock[];
	diagnostics: ParseDiagnostic[];
}
