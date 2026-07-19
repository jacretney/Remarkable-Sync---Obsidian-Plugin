import type { RemarkableBlockKind } from "./format";

export type CrdtId = [number, number];

export interface RemarkableBlockHeader {
	length: number;
	reserved: number;
	minVersion: number;
	currentVersion: number;
	blockType: number;
}

/**
 * Lossless envelope for a block in a v6 .rm file. Known block payloads are
 * interpreted by the parser, while raw bytes remain available for a future
 * encoder and for block types this version does not understand.
 */
export interface RemarkableBlock {
	index: number;
	kind: RemarkableBlockKind;
	header: RemarkableBlockHeader;
	data: Uint8Array;
	raw: Uint8Array;
}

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
