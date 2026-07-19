import { DocumentConverter } from "./document-converter";

export type DocumentOutputFormat = "pdf" | "markdown";

export interface ImportedDocument {
	format: DocumentOutputFormat;
	extension: ".pdf" | ".md";
	data: Uint8Array;
	writeAsText: boolean;
}

interface DocumentImportStrategy {
	format: DocumentOutputFormat;
	canImport(converter: DocumentConverter): Promise<boolean>;
	import(converter: DocumentConverter): Promise<ImportedDocument>;
}

class PdfImportStrategy implements DocumentImportStrategy {
	format = "pdf" as const;

	async canImport(_converter: DocumentConverter): Promise<boolean> {
		return true;
	}

	async import(converter: DocumentConverter): Promise<ImportedDocument> {
		return {
			format: this.format,
			extension: ".pdf",
			data: await converter.convertToPdf(),
			writeAsText: false,
		};
	}
}

class MarkdownImportStrategy implements DocumentImportStrategy {
	format = "markdown" as const;

	canImport(converter: DocumentConverter): Promise<boolean> {
		return converter.canConvertToMarkdown();
	}

	async import(converter: DocumentConverter): Promise<ImportedDocument> {
		return {
			format: this.format,
			extension: ".md",
			data: new TextEncoder().encode(await converter.convertToMarkdown()),
			writeAsText: true,
		};
	}
}

const PDF_STRATEGY = new PdfImportStrategy();
const MARKDOWN_STRATEGY = new MarkdownImportStrategy();

export async function importDocument(
	docId: string,
	files: Map<string, Uint8Array>,
	preference: DocumentOutputFormat
): Promise<ImportedDocument> {
	const converter = new DocumentConverter(docId, files);
	const preferred = preference === "markdown" ? MARKDOWN_STRATEGY : PDF_STRATEGY;
	const strategy = await preferred.canImport(converter) ? preferred : PDF_STRATEGY;
	return strategy.import(converter);
}
