import { crdtKey } from "./crdt";
import type {
	CrdtId,
	CrdtTextItem,
	RootTextBlock,
} from "./model";

export interface ResolvedRootText {
	text: string;
	posX: number;
	posY: number;
	width: number;
	paragraphStyles: Map<number, number>;
	charPositions: Map<string, number>;
}

export function resolveRootTextBlock(block: RootTextBlock): ResolvedRootText | null {
	const expanded = block.items.flatMap(expandTextItem);
	const sortedIds = topologicalSort(expanded);
	const itemMap = new Map(expanded.map((item) => [crdtKey(item.itemId), item]));
	const result: string[] = [];
	const charPositions = new Map<string, number>();
	let offset = 0;

	for (const id of sortedIds) {
		const item = itemMap.get(crdtKey(id));
		if (!item || item.deletedLength > 0 || typeof item.value === "number") continue;
		charPositions.set(crdtKey(id), offset);
		if (item.value) {
			result.push(item.value);
			offset += item.value.length;
		}
	}

	const text = result.join("");
	if (!text.trim()) return null;
	const paragraphStyles = new Map<number, number>();
	for (const format of block.formats) {
		if (format.charId[0] === 0 && format.charId[1] === 0) {
			paragraphStyles.set(0, format.formatCode);
		} else {
			const charOffset = charPositions.get(crdtKey(format.charId));
			if (charOffset !== undefined) paragraphStyles.set(charOffset + 1, format.formatCode);
		}
	}

	return {
		text,
		posX: block.posX,
		posY: block.posY,
		width: block.width,
		paragraphStyles,
		charPositions,
	};
}

function expandTextItem(item: CrdtTextItem): CrdtTextItem[] {
	if (item.deletedLength > 0) {
		return expandCharacters(item, Array(item.deletedLength).fill(""), 1);
	}
	if (typeof item.value === "number") return [item];
	return item.value ? expandCharacters(item, [...item.value], 0) : [];
}

function expandCharacters(
	item: CrdtTextItem,
	characters: string[],
	deletedLength: number
): CrdtTextItem[] {
	if (characters.length === 0) return [];
	const result: CrdtTextItem[] = [];
	let itemId = item.itemId;
	let leftId = item.leftId;
	for (let i = 0; i < characters.length - 1; i++) {
		const rightId: CrdtId = [itemId[0], itemId[1] + 1];
		result.push({ itemId, leftId, rightId, deletedLength, value: characters[i] });
		leftId = itemId;
		itemId = rightId;
	}
	result.push({ itemId, leftId, rightId: item.rightId, deletedLength, value: characters.at(-1)! });
	return result;
}

function compareIds(a: CrdtId, b: CrdtId): number {
	return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1];
}

function topologicalSort(items: CrdtTextItem[]): CrdtId[] {
	const byKey = new Map(items.map((item) => [crdtKey(item.itemId), item]));
	if (byKey.size === 0) return [];
	const start = "__start";
	const end = "__end";
	const dependencies = new Map<string, Set<string>>();
	const depsFor = (key: string): Set<string> => {
		let deps = dependencies.get(key);
		if (!deps) { deps = new Set(); dependencies.set(key, deps); }
		return deps;
	};
	const sideKey = (item: CrdtTextItem, side: "left" | "right"): string => {
		const key = crdtKey(side === "left" ? item.leftId : item.rightId);
		return key === "0:0" || !byKey.has(key) ? (side === "left" ? start : end) : key;
	};

	for (const item of byKey.values()) {
		const key = crdtKey(item.itemId);
		depsFor(key).add(sideKey(item, "left"));
		depsFor(sideKey(item, "right")).add(key);
	}
	for (const deps of [...dependencies.values()]) {
		for (const dependency of deps) depsFor(dependency);
	}

	const result: CrdtId[] = [];
	while (true) {
		const ready = [...dependencies].filter(([, deps]) => deps.size === 0).map(([key]) => key);
		if (ready.length === 1 && ready[0] === end) break;
		if (ready.length === 0) break;
		const readyItems = ready.flatMap((key) => byKey.has(key) ? [byKey.get(key)!] : [])
			.sort((a, b) => compareIds(a.itemId, b.itemId));
		for (const item of readyItems) result.push(item.itemId);
		for (const key of ready) dependencies.delete(key);
		for (const deps of dependencies.values()) for (const key of ready) deps.delete(key);
	}
	return result;
}
