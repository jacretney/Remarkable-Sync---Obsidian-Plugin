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

import { BinaryReader } from "./remarkable/binary-reader";
import { crdtKey, readCrdtId } from "./remarkable/crdt";
import { decodeRemarkablePage } from "./remarkable/decode-page";
import {
	TAG_BYTE4,
	TAG_ID,
	TAG_LENGTH4,
} from "./remarkable/format";
import type {
	CrdtId,
	SceneTreeBlock,
	Stroke,
	TreeNodeBlock,
} from "./remarkable/model";
import { readTag, skipTagValue } from "./remarkable/tagged-format";

export { PenType } from "./remarkable/model";
export type { Point, Stroke } from "./remarkable/model";

// --- Text CRDT types ---

interface CrdtTextItem {
	itemId: CrdtId;
	leftId: CrdtId;
	rightId: CrdtId;
	deletedLength: number;
	value: string | number; // string for text content, number for inline format code
}

interface CrdtTextFormat {
	charId: CrdtId;
	formatCode: number;
}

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

// --- RootText parsing ---

interface RootTextResult {
	textBlock: TextBlock;
	charPositions: Map<string, number>;
}

function parseRootTextBlock(reader: BinaryReader): RootTextResult | null {
	let posX = -576.0;
	let posY = 234.0;
	let width = 1152.0;
	const textItems: CrdtTextItem[] = [];
	const textFormats: CrdtTextFormat[] = [];

	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_ID) {
			readCrdtId(reader); // block_id — skip
		} else if (tag.index === 2 && tag.type === TAG_LENGTH4) {
			const len = reader.readU32();
			const subReader = reader.slice(reader.tell(), len);
			try { parseTextContent(subReader, textItems, textFormats); } catch { /* skip */ }
			reader.skip(len);
		} else if (tag.index === 3 && tag.type === TAG_LENGTH4) {
			const len = reader.readU32();
			const subReader = reader.slice(reader.tell(), len);
			if (subReader.remaining() >= 16) {
				posX = subReader.readF64();
				posY = subReader.readF64();
			}
			reader.skip(len);
		} else if (tag.index === 4 && tag.type === TAG_BYTE4) {
			width = reader.readF32();
		} else {
			skipTagValue(reader, tag);
		}
	}

	const resolved = resolveTextContent(textItems, textFormats);
	if (!resolved.text.trim()) return null;

	return {
		textBlock: { text: resolved.text, posX, posY, width, paragraphStyles: resolved.paragraphStyles },
		charPositions: resolved.charPositions,
	};
}

function parseTextContent(
	reader: BinaryReader,
	textItems: CrdtTextItem[],
	textFormats: CrdtTextFormat[]
): void {
	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_LENGTH4) {
			const len = reader.readU32();
			const subReader = reader.slice(reader.tell(), len);
			try { parseTextItemsContainer(subReader, textItems); } catch { /* skip */ }
			reader.skip(len);
		} else if (tag.index === 2 && tag.type === TAG_LENGTH4) {
			const len = reader.readU32();
			const subReader = reader.slice(reader.tell(), len);
			try { parseFormattingContainer(subReader, textFormats); } catch { /* skip */ }
			reader.skip(len);
		} else {
			skipTagValue(reader, tag);
		}
	}
}

function parseTextItemsContainer(reader: BinaryReader, textItems: CrdtTextItem[]): void {
	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_LENGTH4) {
			const len = reader.readU32();
			const subReader = reader.slice(reader.tell(), len);
			try { parseTextItemList(subReader, textItems); } catch { /* skip */ }
			reader.skip(len);
		} else {
			skipTagValue(reader, tag);
		}
	}
}

function parseTextItemList(reader: BinaryReader, textItems: CrdtTextItem[]): void {
	const numItems = reader.readVarint();
	for (let i = 0; i < numItems && reader.remaining() > 0; i++) {
		const tag = readTag(reader);
		if (tag.type === TAG_LENGTH4) {
			const len = reader.readU32();
			const subReader = reader.slice(reader.tell(), len);
			try {
				const item = parseTextItem(subReader);
				if (item) textItems.push(item);
			} catch { /* skip */ }
			reader.skip(len);
		} else {
			skipTagValue(reader, tag);
		}
	}
}

function parseTextItem(reader: BinaryReader): CrdtTextItem | null {
	let itemId: CrdtId | null = null;
	let leftId: CrdtId = [0, 0];
	let rightId: CrdtId = [0, 0];
	let deletedLength = 0;
	let value: string | number = "";

	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 2 && tag.type === TAG_ID) {
			itemId = readCrdtId(reader);
		} else if (tag.index === 3 && tag.type === TAG_ID) {
			leftId = readCrdtId(reader);
		} else if (tag.index === 4 && tag.type === TAG_ID) {
			rightId = readCrdtId(reader);
		} else if (tag.index === 5 && tag.type === TAG_BYTE4) {
			deletedLength = reader.readU32();
		} else if (tag.index === 6 && tag.type === TAG_LENGTH4) {
			const len = reader.readU32();
			const subReader = reader.slice(reader.tell(), len);
			try {
				const result = parseTextValue(subReader);
				if (result.formatCode !== null) {
					// Format code item: value is the format code number
					value = result.formatCode;
				} else {
					value = result.text;
				}
			} catch { /* skip */ }
			reader.skip(len);
		} else {
			skipTagValue(reader, tag);
		}
	}

	if (!itemId) return null;
	return { itemId, leftId, rightId, deletedLength, value };
}

function parseTextValue(reader: BinaryReader): { text: string; formatCode: number | null } {
	const strLen = reader.readVarint();
	const _isAscii = reader.readU8();

	let text = "";
	if (strLen > 0 && reader.remaining() >= strLen) {
		const bytes = reader.readBytes(strLen);
		try {
			text = new TextDecoder("utf-8").decode(bytes);
		} catch {
			text = String.fromCharCode(...bytes);
		}
	}

	// Check for format code tag(2, Byte4) after the string
	let formatCode: number | null = null;
	if (reader.remaining() >= 2) {
		const pos = reader.tell();
		try {
			const tag = readTag(reader);
			if (tag.index === 2 && tag.type === TAG_BYTE4) {
				formatCode = reader.readU32();
			} else {
				reader.seek(pos);
			}
		} catch {
			reader.seek(pos);
		}
	}

	return { text, formatCode };
}

function parseFormattingContainer(reader: BinaryReader, textFormats: CrdtTextFormat[]): void {
	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_LENGTH4) {
			const len = reader.readU32();
			const subReader = reader.slice(reader.tell(), len);
			try { parseFormatList(subReader, textFormats); } catch { /* skip */ }
			reader.skip(len);
		} else {
			skipTagValue(reader, tag);
		}
	}
}

function parseFormatList(reader: BinaryReader, textFormats: CrdtTextFormat[]): void {
	// Format entries are NOT wrapped in tag subblocks (unlike text items).
	// Each entry is: raw CrdtId + tag(1,ID) timestamp + tag(2,Length4) format subblock
	const numFormats = reader.readVarint();
	for (let i = 0; i < numFormats && reader.remaining() > 0; i++) {
		const fmt = parseFormatEntry(reader);
		if (fmt) textFormats.push(fmt);
	}
}

function parseFormatEntry(reader: BinaryReader): CrdtTextFormat | null {
	// Raw CrdtId (no tag prefix) for character position
	const charId = readCrdtId(reader);
	let formatCode = 1; // default: PLAIN

	while (reader.remaining() > 0) {
		const tag = readTag(reader);
		if (tag.index === 1 && tag.type === TAG_ID) {
			readCrdtId(reader); // timestamp — skip
		} else if (tag.index === 2 && tag.type === TAG_LENGTH4) {
			const len = reader.readU32();
			const subReader = reader.slice(reader.tell(), len);
			if (subReader.remaining() >= 2) {
				subReader.readU8(); // marker byte (17)
				formatCode = subReader.readU8();
			}
			reader.skip(len);
			break; // Done with this format entry
		} else {
			skipTagValue(reader, tag);
		}
	}

	return { charId, formatCode };
}

// --- CRDT text expansion ---

function expandTextItem(item: CrdtTextItem): CrdtTextItem[] {
	if (item.deletedLength > 0) {
		// Deleted item: expand to deletedLength single-char items
		const chars: string[] = Array(item.deletedLength).fill("");
		return expandChars(item, chars, 1);
	}
	if (typeof item.value === "number") {
		// Format code: return as-is (single entity, no expansion)
		return [item];
	}
	// Text string: expand each character into its own item
	const text = item.value;
	if (!text || text.length === 0) return [];
	return expandChars(item, [...text], 0);
}

function expandChars(
	item: CrdtTextItem,
	chars: string[],
	deletedLength: number
): CrdtTextItem[] {
	if (chars.length === 0) return [];
	const result: CrdtTextItem[] = [];
	let itemId = item.itemId;
	let leftId = item.leftId;

	for (let i = 0; i < chars.length - 1; i++) {
		const rightId: CrdtId = [itemId[0], itemId[1] + 1];
		result.push({ itemId, leftId, rightId, deletedLength, value: chars[i] });
		leftId = itemId;
		itemId = rightId;
	}
	// Last character uses the original item's rightId
	result.push({ itemId, leftId, rightId: item.rightId, deletedLength, value: chars[chars.length - 1] });
	return result;
}

function expandTextItems(items: CrdtTextItem[]): CrdtTextItem[] {
	const result: CrdtTextItem[] = [];
	for (const item of items) {
		result.push(...expandTextItem(item));
	}
	return result;
}

// --- Topological sort ---

function compareCrdtId(a: CrdtId, b: CrdtId): number {
	if (a[0] !== b[0]) return a[0] - b[0];
	return a[1] - b[1];
}

const END_MARKER_KEY = "0:0";
const START_SENTINEL = "__start";
const END_SENTINEL = "__end";

function toposortItems(items: CrdtTextItem[]): CrdtId[] {
	const itemDict = new Map<string, CrdtTextItem>();
	for (const item of items) {
		itemDict.set(crdtKey(item.itemId), item);
	}
	if (itemDict.size === 0) return [];

	function sideId(item: CrdtTextItem, side: "left" | "right"): string {
		const id = side === "left" ? item.leftId : item.rightId;
		const key = crdtKey(id);
		if (key === END_MARKER_KEY || !itemDict.has(key)) {
			return side === "left" ? START_SENTINEL : END_SENTINEL;
		}
		return key;
	}

	// Build dependency graph: key "comes after" all values in its set
	const data = new Map<string, Set<string>>();
	const getOrCreate = (key: string): Set<string> => {
		let s = data.get(key);
		if (!s) { s = new Set(); data.set(key, s); }
		return s;
	};

	for (const item of itemDict.values()) {
		const key = crdtKey(item.itemId);
		const leftKey = sideId(item, "left");
		const rightKey = sideId(item, "right");
		getOrCreate(key).add(leftKey);     // item comes after its left neighbor
		getOrCreate(rightKey).add(key);    // right neighbor comes after this item
	}

	// Fill in dependency sources that aren't keys yet
	const allDeps = new Set<string>();
	for (const deps of data.values()) {
		for (const dep of deps) allDeps.add(dep);
	}
	for (const dep of allDeps) {
		if (!data.has(dep)) data.set(dep, new Set());
	}

	// Kahn's algorithm: repeatedly yield items with no remaining dependencies
	const result: CrdtId[] = [];
	while (true) {
		const ready: string[] = [];
		for (const [key, deps] of data) {
			if (deps.size === 0) ready.push(key);
		}

		if (ready.length === 1 && ready[0] === END_SENTINEL) break;
		if (ready.length === 0) break; // safety: no progress possible

		// Sort ready items by CrdtId for deterministic ordering
		const readyReal = ready
			.filter(k => itemDict.has(k))
			.map(k => itemDict.get(k)!)
			.sort((a, b) => compareCrdtId(a.itemId, b.itemId));

		for (const item of readyReal) {
			result.push(item.itemId);
		}

		// Remove ready items from the graph
		const readySet = new Set(ready);
		for (const key of ready) {
			data.delete(key);
		}
		for (const deps of data.values()) {
			for (const dep of readySet) {
				deps.delete(dep);
			}
		}
	}

	return result;
}

// --- CRDT text resolution ---

interface ResolvedText {
	text: string;
	paragraphStyles: Map<number, number>;
	charPositions: Map<string, number>; // CrdtId key → char offset in resolved text
}

function resolveTextContent(
	items: CrdtTextItem[],
	formats: CrdtTextFormat[]
): ResolvedText {
	// Expand multi-char items into single-char items with explicit IDs
	const expanded = expandTextItems(items);
	// Topological sort to get correct ordering
	const sortedIds = toposortItems(expanded);

	// Build id → item map for value lookup
	const itemMap = new Map<string, CrdtTextItem>();
	for (const item of expanded) {
		itemMap.set(crdtKey(item.itemId), item);
	}

	// Build result string and char positions map in a single pass
	const result: string[] = [];
	const charPositions = new Map<string, number>();
	let offset = 0;
	for (const id of sortedIds) {
		const item = itemMap.get(crdtKey(id));
		if (!item) continue;
		if (item.deletedLength > 0) continue;
		if (typeof item.value === "number") continue; // skip format codes
		charPositions.set(crdtKey(id), offset);
		if (item.value) {
			result.push(item.value);
			offset += item.value.length;
		}
	}

	// Map format CrdtIds to paragraph start offsets
	const paragraphStyles = new Map<number, number>();
	for (const fmt of formats) {
		const key = crdtKey(fmt.charId);
		if (fmt.charId[0] === 0 && fmt.charId[1] === 0) {
			paragraphStyles.set(0, fmt.formatCode);
		} else {
			const charOffset = charPositions.get(key);
			if (charOffset !== undefined) {
				paragraphStyles.set(charOffset + 1, fmt.formatCode);
			}
		}
	}

	return {
		text: result.join(""),
		paragraphStyles,
		charPositions,
	};
}

// --- Main parser ---

export function parseRmFile(data: ArrayBuffer, debug = false): Page {
	const model = decodeRemarkablePage(new Uint8Array(data));

	// Collect line items with their parent group IDs
	const lineItems: { parentId: CrdtId; stroke: Stroke }[] = [];

	// Scene tree data
	const sceneTreeEntries: SceneTreeBlock[] = [];
	const treeNodeMap = new Map<string, TreeNodeBlock>();
	let textResult: RootTextResult | null = null;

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
			} else if (block.kind === "root-text" && blockLen > 0) {
				try {
					const contentReader = new BinaryReader(
						block.data.buffer as ArrayBuffer,
						block.data.byteOffset,
						block.data.byteLength
					);
					textResult = parseRootTextBlock(contentReader);
				} catch { /* skip */ }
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

	const textBlock = textResult?.textBlock ?? null;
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
