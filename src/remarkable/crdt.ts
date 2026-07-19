import { BinaryReader } from "./binary-reader";
import type { CrdtId } from "./model";

export function readCrdtId(reader: BinaryReader): CrdtId {
	return [reader.readU8(), reader.readVarint()];
}

export function crdtKey(id: CrdtId): string {
	return `${id[0]}:${id[1]}`;
}
