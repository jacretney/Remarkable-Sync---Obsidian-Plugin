/**
 * reMarkable v6 .rm File Parser
 *
 * Parses the v6 binary format used by reMarkable software version 3+
 * (including Paper Pro).
 *
 * Based on / inspired by rmscene by Rick Lupton
 * https://github.com/ricklupton/rmscene
 * Licensed under the MIT License
 * Copyright (c) 2023 Rick Lupton
 *
 * Block format: u32 LE (length) + u8 (reserved) + u8 (minV) + u8 (curV) + u8 (type)
 * Tag format: varint where index = varint >> 4, type = varint & 0xF
 */

import { crdtKey } from "./remarkable/crdt";
import { decodeRemarkablePage } from "./remarkable/decode-page";
import type {
	CrdtId,
	SceneTreeBlock,
	Stroke,
	TreeNodeBlock,
} from "./remarkable/model";
import { resolveRootTextBlock, type ResolvedRootText } from "./remarkable/resolve-text";

export { PenType } from "./remarkable/model";
export type { Point, Stroke } from "./remarkable/model";

// --- Data structures ---

export interface TextSpan {
	text: string;
	bold: boolean;
	italic: boolean;
}

export interface TextBlock {
	text: string;
	posX: number;
	posY: number;
	width: number;
	paragraphStyles: Map<number, number>;
}

export interface Layer {
	name: string;
	strokes: Stroke[];
}

export interface Page {
	pageId: string;
	layers: Layer[];
	textSpans: TextSpan[];
	textBlocks: TextBlock[];
	width: number;
	height: number;
}

function computeOffsetForNode(
	nodeTreeId: CrdtId,
	entryByTreeId: Map<string, SceneTreeBlock>,
	nodes: Map<string, TreeNodeBlock>
): { x: number; y: number } {
	// Walk from nodeTreeId up to root, accumulating anchor_origin_x and anchor_origin_y.
	let xOffset = 0;
	let yOffset = 0;
	let currentKey = crdtKey(nodeTreeId);
	const visited = new Set<string>();

	while (currentKey && currentKey !== "0:0") {
		if (visited.has(currentKey)) break;
		visited.add(currentKey);

		const nd = nodes.get(currentKey);
		if (nd?.anchorOriginX != null) {
			xOffset += nd.anchorOriginX;
		}
		if (nd?.anchorOriginY != null) {
			yOffset += nd.anchorOriginY;
		}

		// Walk to parent via SceneTreeBlock
		const entry = entryByTreeId.get(currentKey);
		if (!entry) break;
		currentKey = crdtKey(entry.parentId);
	}

	return { x: xOffset, y: yOffset };
}

// --- Text anchor Y positioning ---

// Line heights in reMarkable pixels, matching pdf-renderer.ts font settings.
// Computed as: lineHeightPt * (RM_WIDTH_PX / RM_WIDTH_PT) = lineHeightPt * 1404/514
const RM_PX_PER_PT = 1404 / 514;
const STYLE_PLAIN = 1;
const STYLE_HEADING = 2;
const STYLE_BOLD = 3;

function getLineHeightPx(style: number): number {
	switch (style) {
		case STYLE_HEADING: return 26 * RM_PX_PER_PT;
		case STYLE_BOLD: return 23 * RM_PX_PER_PT;
		default: return 23 * RM_PX_PER_PT;
	}
}

function computeAnchorYOffset(tb: TextBlock, anchorCharOffset: number): number {
	const paragraphs = tb.text.split("\n");
	let yOffset = tb.posY;
	let charOff = 0;

	for (let i = 0; i < paragraphs.length; i++) {
		const style = tb.paragraphStyles.get(charOff) ?? STYLE_PLAIN;
		yOffset += getLineHeightPx(style);
		charOff += paragraphs[i].length + 1; // +1 for newline
		if (charOff > anchorCharOffset) break;
	}

	return yOffset;
}

// --- Main parser ---

export function parseRmFile(data: ArrayBuffer, debug = false): Page {
	const model = decodeRemarkablePage(new Uint8Array(data));

	// Collect line items with their parent group IDs
	const lineItems: { parentId: CrdtId; stroke: Stroke }[] = [];

	// Scene tree data
	const sceneTreeEntries: SceneTreeBlock[] = [];
	const treeNodeMap = new Map<string, TreeNodeBlock>();
	let textResult: ResolvedRootText | null = null;

	// Interpret known blocks from the lossless block model. Unknown blocks stay
	// available on the model for future round-trip encoding.
	for (const block of model.blocks) {
		try {
			const blockLen = block.header.length;

			if (
				block.kind === "line-item" &&
				block.decoded &&
				block.stroke &&
				block.stroke.points.length > 0
			) {
				lineItems.push({ parentId: block.parentId, stroke: block.stroke });
			} else if (block.kind === "scene-tree" && block.decoded) {
				sceneTreeEntries.push(block);
			} else if (block.kind === "tree-node" && block.decoded) {
				treeNodeMap.set(crdtKey(block.nodeId), block);
			} else if (block.kind === "root-text" && block.decoded && blockLen > 0) {
				textResult = resolveRootTextBlock(block);
			}

		} catch {
			// Preserve the existing parser's tolerance of malformed blocks.
		}
	}

	// Build tree_id → entry map for walking parent chain
	const entryByTreeId = new Map<string, SceneTreeBlock>();
	for (const entry of sceneTreeEntries) {
		entryByTreeId.set(crdtKey(entry.treeId), entry);
	}

	const textBlock: TextBlock | null = textResult ? {
		text: textResult.text,
		posX: textResult.posX,
		posY: textResult.posY,
		width: textResult.width,
		paragraphStyles: textResult.paragraphStyles,
	} : null;
	const charPositions = textResult?.charPositions ?? null;

	// Apply per-line offsets based on each line's parent group:
	// - X offset from anchor_origin_x (tree walk)
	// - Y offset from text anchor (anchor_id → paragraph position)
	const strokes: Stroke[] = [];
	for (const { parentId, stroke } of lineItems) {
		const treeOffset = computeOffsetForNode(parentId, entryByTreeId, treeNodeMap);

		// Compute text-anchor Y offset: walk up the tree to find the first
		// node with an anchor_id linking to a text character position.
		let anchorY = 0;
		if (textBlock && charPositions) {
			let walkKey = crdtKey(parentId);
			const walked = new Set<string>();
			while (walkKey && walkKey !== "0:0" && !walked.has(walkKey)) {
				walked.add(walkKey);
				const nd = treeNodeMap.get(walkKey);
				if (nd?.anchorId) {
					const charOff = charPositions.get(crdtKey(nd.anchorId));
					if (charOff !== undefined) {
						anchorY = computeAnchorYOffset(textBlock, charOff);
					}
					break;
				}
				const entry = entryByTreeId.get(walkKey);
				if (!entry) break;
				walkKey = crdtKey(entry.parentId);
			}
		}

		const totalX = treeOffset.x;
		const totalY = treeOffset.y + anchorY;
		if (totalX !== 0 || totalY !== 0) {
			for (const pt of stroke.points) {
				pt.x += totalX;
				pt.y += totalY;
			}
		}
		strokes.push(stroke);
	}

	const layers: Layer[] = strokes.length > 0
		? [{ name: "", strokes }]
		: [];

	return {
		pageId: "",
		layers,
		textSpans: [],
		textBlocks: textBlock ? [textBlock] : [],
		width: 1404,
		height: 1872,
	};
}
