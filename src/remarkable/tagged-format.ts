import { BinaryReader } from "./binary-reader";
import {
	TAG_BYTE1,
	TAG_BYTE4,
	TAG_BYTE8,
	TAG_ID,
	TAG_LENGTH4,
} from "./format";

export interface Tag {
	index: number;
	type: number;
}

export function readTag(reader: BinaryReader): Tag {
	const raw = reader.readVarint();
	return { index: raw >> 4, type: raw & 0xF };
}

export function skipTagValue(reader: BinaryReader, tag: Tag): void {
	switch (tag.type) {
		case TAG_BYTE1:
			reader.skip(1);
			break;
		case TAG_BYTE4:
			reader.skip(4);
			break;
		case TAG_BYTE8:
			reader.skip(8);
			break;
		case TAG_LENGTH4: {
			const length = reader.readU32();
			reader.skip(length);
			break;
		}
		case TAG_ID:
			reader.skip(1);
			reader.readVarint();
			break;
		default:
			reader.readVarint();
	}
}
