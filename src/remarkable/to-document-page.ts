import type {
	DocumentPage,
	ParagraphStyle,
	TextParagraph,
} from "./document-model";
import type { RemarkablePageModel } from "./model";
import { resolveRootTextBlock } from "./resolve-text";

const PARAGRAPH_STYLES: Record<number, ParagraphStyle> = {
	1: "plain",
	2: "heading",
	3: "bold",
	4: "bullet",
	5: "nested-bullet",
	6: "checkbox",
	7: "checked-checkbox",
	10: "numbered",
};

export function toDocumentPage(
	model: RemarkablePageModel,
	pageId: string
): DocumentPage {
	const elements: TextParagraph[] = [];

	for (const block of model.blocks) {
		if (block.kind !== "root-text" || !block.decoded) continue;
		const resolved = resolveRootTextBlock(block);
		if (!resolved) continue;

		let offset = 0;
		for (const text of resolved.text.split("\n")) {
			const formatCode = resolved.paragraphStyles.get(offset) ?? 1;
			elements.push({
				type: "text",
				text,
				style: PARAGRAPH_STYLES[formatCode] ?? "plain",
			});
			offset += text.length + 1;
		}
	}

	return { id: pageId, elements };
}
