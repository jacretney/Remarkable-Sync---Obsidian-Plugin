export type ParagraphStyle =
	| "plain"
	| "heading"
	| "bold"
	| "bullet"
	| "nested-bullet"
	| "checkbox"
	| "checked-checkbox"
	| "numbered";

export interface TextParagraph {
	type: "text";
	text: string;
	style: ParagraphStyle;
}

export type DocumentElement = TextParagraph;

export interface DocumentPage {
	id: string;
	elements: DocumentElement[];
}

export interface RemarkableDocumentModel {
	id: string;
	title: string;
	pages: DocumentPage[];
}
