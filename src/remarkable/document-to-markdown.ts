import type {
	ParagraphStyle,
	RemarkableDocumentModel,
	TextParagraph,
} from "./document-model";

const PAGE_MARKER = "remarkable-page";

function paragraphPrefix(style: ParagraphStyle): string {
	switch (style) {
		case "heading": return "# ";
		case "bold": return "**";
		case "bullet": return "- ";
		case "nested-bullet": return "  - ";
		case "checkbox": return "- [ ] ";
		case "checked-checkbox": return "- [x] ";
		case "numbered": return "1. ";
		default: return "";
	}
}

function paragraphSuffix(style: ParagraphStyle): string {
	return style === "bold" ? "**" : "";
}

export function textParagraphToMarkdown(paragraph: TextParagraph): string {
	if (!paragraph.text) return "";
	return paragraphPrefix(paragraph.style) +
		paragraph.text +
		paragraphSuffix(paragraph.style);
}

export function documentToMarkdown(document: RemarkableDocumentModel): string {
	return document.pages.map((page) => {
		const marker = `<!-- ${PAGE_MARKER}: ${page.id} -->`;
		const content = page.elements.map(textParagraphToMarkdown).join("\n");
		return content ? `${marker}\n${content}` : marker;
	}).join("\n\n").trimEnd() + "\n";
}
