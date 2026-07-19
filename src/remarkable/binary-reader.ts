export class BinaryReader {
	private view: DataView;
	private pos: number;
	private length: number;

	constructor(buffer: ArrayBuffer, offset = 0, length?: number) {
		this.view = new DataView(buffer, offset, length);
		this.pos = 0;
		this.length = length ?? buffer.byteLength - offset;
	}

	tell(): number { return this.pos; }
	seek(pos: number): void { this.pos = pos; }
	remaining(): number { return this.length - this.pos; }

	readU8(): number {
		if (this.pos >= this.length) throw new Error("EOF");
		return this.view.getUint8(this.pos++);
	}

	readU16(): number {
		if (this.pos + 2 > this.length) throw new Error("EOF");
		const val = this.view.getUint16(this.pos, true);
		this.pos += 2;
		return val;
	}

	readU32(): number {
		if (this.pos + 4 > this.length) throw new Error("EOF");
		const val = this.view.getUint32(this.pos, true);
		this.pos += 4;
		return val;
	}

	readF32(): number {
		if (this.pos + 4 > this.length) throw new Error("EOF");
		const val = this.view.getFloat32(this.pos, true);
		this.pos += 4;
		return val;
	}

	readF64(): number {
		if (this.pos + 8 > this.length) throw new Error("EOF");
		const val = this.view.getFloat64(this.pos, true);
		this.pos += 8;
		return val;
	}

	readVarint(): number {
		let result = 0;
		let shift = 0;
		while (true) {
			if (this.pos >= this.length) throw new Error("EOF");
			const byte = this.view.getUint8(this.pos++);
			result |= (byte & 0x7f) << shift;
			if ((byte & 0x80) === 0) break;
			shift += 7;
		}
		return result;
	}

	readBytes(length: number): Uint8Array {
		if (this.pos + length > this.length) throw new Error("EOF");
		const bytes = new Uint8Array(length);
		for (let i = 0; i < length; i++) {
			bytes[i] = this.view.getUint8(this.pos++);
		}
		return bytes;
	}

	skip(length: number): void {
		this.pos += length;
	}

	slice(offset: number, length: number): BinaryReader {
		const bufferOffset = this.view.byteOffset + offset;
		return new BinaryReader(this.view.buffer as ArrayBuffer, bufferOffset, length);
	}
}
