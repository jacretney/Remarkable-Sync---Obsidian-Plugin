export class BinaryWriter {
	private bytes: number[] = [];

	writeU8(value: number): void {
		this.bytes.push(value & 0xff);
	}

	writeU32(value: number): void {
		const buffer = new ArrayBuffer(4);
		new DataView(buffer).setUint32(0, value, true);
		this.writeBytes(new Uint8Array(buffer));
	}

	writeF32(value: number): void {
		const buffer = new ArrayBuffer(4);
		new DataView(buffer).setFloat32(0, value, true);
		this.writeBytes(new Uint8Array(buffer));
	}

	writeF64(value: number): void {
		const buffer = new ArrayBuffer(8);
		new DataView(buffer).setFloat64(0, value, true);
		this.writeBytes(new Uint8Array(buffer));
	}

	writeVarint(value: number): void {
		if (!Number.isSafeInteger(value) || value < 0) {
			throw new Error(`Invalid varint value: ${value}`);
		}
		let remaining = value;
		do {
			let byte = remaining % 128;
			remaining = Math.floor(remaining / 128);
			if (remaining > 0) byte |= 0x80;
			this.writeU8(byte);
		} while (remaining > 0);
	}

	writeBytes(bytes: Uint8Array): void {
		for (const byte of bytes) this.bytes.push(byte);
	}

	toUint8Array(): Uint8Array {
		return Uint8Array.from(this.bytes);
	}
}
