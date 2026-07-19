import { DocumentConverter } from "../document-converter";
import { decodeRemarkablePage } from "./decode-page";
import { encodeDocumentPage } from "./encode-root-text";
import { markdownToDocument } from "./markdown-to-document";
import { toDocumentPage } from "./to-document-page";

export interface UpdatedRemarkableArchive {
	docId: string;
	title: string;
	files: Map<string, Uint8Array>;
	changedPageIds: string[];
}

export async function updateArchiveFromMarkdown(
	markdown: string,
	files: Map<string, Uint8Array>
): Promise<UpdatedRemarkableArchive> {
	const parsed = markdownToDocument(markdown);
	if (!parsed.canSync || !parsed.model) {
		const details = parsed.diagnostics
			.map(({ line, message }) => `line ${line}: ${message}`)
			.join("; ");
		throw new Error(`Markdown cannot be synced: ${details}`);
	}

	const document = parsed.model;
	const converter = new DocumentConverter(document.id, files);
	const content = await converter.parse();
	const remotePageIds = content.pages.map(({ pageId }) => pageId);
	const markdownPageIds = document.pages.map(({ id }) => id);
	if (!sameIds(remotePageIds, markdownPageIds)) {
		throw new Error(
			"Adding, removing, or reordering reMarkable pages from Markdown is not supported yet."
		);
	}

	const updatedFiles = new Map(files);
	const changedPageIds: string[] = [];
	for (const page of document.pages) {
		const archivePage = content.pages.find(({ pageId }) => pageId === page.id)!;
		if (!archivePage.rmData) {
			throw new Error(`Page ${page.id} has no editable .rm data.`);
		}
		const pageFile = findPageFile(updatedFiles, page.id);
		if (!pageFile) {
			throw new Error(`Could not locate archive file for page ${page.id}.`);
		}
		const pageModel = decodeRemarkablePage(archivePage.rmData);
		const currentPage = toDocumentPage(pageModel, page.id);
		if (!elementsEqual(currentPage, page)) {
			updatedFiles.set(pageFile, encodeDocumentPage(pageModel, page));
			changedPageIds.push(page.id);
		}
	}

	updateVisibleName(updatedFiles, document.title);
	return {
		docId: document.id,
		title: document.title,
		files: updatedFiles,
		changedPageIds,
	};
}

function sameIds(left: string[], right: string[]): boolean {
	return left.length === right.length && left.every((id, index) => id === right[index]);
}

function findPageFile(
	files: Map<string, Uint8Array>,
	pageId: string
): string | null {
	for (const name of files.keys()) {
		if (name.endsWith(`${pageId}.rm`)) return name;
	}
	return null;
}

function updateVisibleName(files: Map<string, Uint8Array>, title: string): void {
	for (const [name, data] of files) {
		if (!name.endsWith(".metadata")) continue;
		try {
			const metadata = JSON.parse(new TextDecoder().decode(data));
			metadata.visibleName = title;
			files.set(name, new TextEncoder().encode(JSON.stringify(metadata)));
		} catch {
			throw new Error(`Could not update document metadata file ${name}.`);
		}
		return;
	}
}

function elementsEqual(
	left: { elements: { text: string; style: string }[] },
	right: { elements: { text: string; style: string }[] }
): boolean {
	return left.elements.length === right.elements.length &&
		left.elements.every((element, index) =>
			element.text === right.elements[index].text &&
			element.style === right.elements[index].style
		);
}
