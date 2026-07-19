import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

export interface SyncV3IndexEntry {
	hash: string;
	flags: string;
	name: string;
	version: number;
	size: number;
}

export interface SyncV3Index {
	schemaVersion: number;
	entries: SyncV3IndexEntry[];
}

export function parseSyncV3Index(data: Uint8Array): SyncV3Index {
	const lines = new TextDecoder().decode(data).trim().split("\n");
	const schemaVersion = Number.parseInt(lines[0], 10);
	if (schemaVersion !== 3 && schemaVersion !== 4) {
		throw new Error(`Unsupported sync index schema: ${lines[0]}`);
	}
	const entryStart = schemaVersion === 4 ? 2 : 1;
	const entries = lines.slice(entryStart).filter(Boolean).map((line) => {
		const parts = line.split(":");
		if (parts.length !== 5) throw new Error(`Invalid sync index entry: ${line}`);
		return {
			hash: parts[0],
			flags: parts[1],
			name: parts[2],
			version: Number.parseInt(parts[3], 10),
			size: Number.parseInt(parts[4], 10),
		};
	});
	return { schemaVersion, entries };
}

export function encodeDocumentIndex(entries: SyncV3IndexEntry[]): {
	data: Uint8Array;
	hash: string;
} {
	const sorted = [...entries].sort((left, right) => left.name.localeCompare(right.name));
	const data = encodeLines([
		"3",
		...sorted.map(formatEntry),
	]);
	const hasher = createHash("sha256");
	for (const entry of sorted) hasher.update(Buffer.from(entry.hash, "hex"));
	return { data, hash: hasher.digest("hex") };
}

export function encodeRootIndex(entries: SyncV3IndexEntry[]): {
	data: Uint8Array;
	hash: string;
} {
	const sorted = [...entries].sort((left, right) => left.name.localeCompare(right.name));
	const totalSize = sorted.reduce((sum, entry) => sum + entry.size, 0);
	const data = encodeLines([
		"4",
		`0:.:${sorted.length}:${totalSize}`,
		...sorted.map(formatEntry),
	]);
	return { data, hash: sha256(data) };
}

export function sha256(data: Uint8Array): string {
	return createHash("sha256").update(data).digest("hex");
}

export function crc32cBase64(data: Uint8Array): string {
	let crc = 0xffffffff;
	for (const byte of data) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) {
			crc = (crc >>> 1) ^ (crc & 1 ? 0x82f63b78 : 0);
		}
	}
	crc = (crc ^ 0xffffffff) >>> 0;
	const bytes = new Uint8Array(4);
	new DataView(bytes.buffer).setUint32(0, crc, false);
	return Buffer.from(bytes).toString("base64");
}

function formatEntry(entry: SyncV3IndexEntry): string {
	return `${entry.hash}:${entry.flags}:${entry.name}:${entry.version}:${entry.size}`;
}

function encodeLines(lines: string[]): Uint8Array {
	return new TextEncoder().encode(lines.join("\n") + "\n");
}
