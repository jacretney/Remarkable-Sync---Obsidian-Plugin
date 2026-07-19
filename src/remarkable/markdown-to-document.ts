import type {
	DocumentPage,
	ParagraphStyle,
	RemarkableDocumentModel,
	TextParagraph,
} from "./document-model";

export interface MarkdownDiagnostic {
	line: number;
	message: string;
}

export interface MarkdownParseResult {
	model: RemarkableDocumentModel | null;
	diagnostics: MarkdownDiagnostic[];
	canSync: boolean;
}

const PAGE_MARKER = /^<!--\s*remarkable-page:\s*([^\s]+)\s*-->$/;

export function markdownToDocument(markdown: string): MarkdownParseResult {
	const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
	const diagnostics: MarkdownDiagnostic[] = [];
	const metadata = parseFrontmatter(lines, diagnostics);
	const pages: DocumentPage[] = [];
	let currentPage: DocumentPage | null = null;
	let inCodeFence = false;

	for (let index = metadata.bodyStart; index < lines.length; index++) {
		const line = lines[index];
		const lineNumber = index + 1;
		if (index === lines.length - 1 && line === "") continue;
		const marker = PAGE_MARKER.exec(line);
		if (marker) {
			currentPage = { id: marker[1], elements: [] };
			pages.push(currentPage);
			continue;
		}

		if (!currentPage) {
			if (line.trim()) {
				diagnostics.push({
					line: lineNumber,
					message: "Content must follow a remarkable-page marker.",
				});
			}
			continue;
		}

		if (/^\s*```/.test(line)) {
			inCodeFence = !inCodeFence;
			diagnostics.push({ line: lineNumber, message: "Code blocks are not supported." });
			continue;
		}
		if (inCodeFence) continue;

		const paragraph = parseParagraph(line, lineNumber, diagnostics);
		if (paragraph) currentPage.elements.push(paragraph);
	}

	if (!metadata.id) {
		diagnostics.push({ line: 1, message: "Missing remarkable-id frontmatter property." });
	}
	if (!metadata.title) {
		diagnostics.push({ line: 1, message: "Missing remarkable-title frontmatter property." });
	}
	if (pages.length === 0) {
		diagnostics.push({ line: metadata.bodyStart + 1, message: "No remarkable page markers found." });
	}

	const model = metadata.id && metadata.title && pages.length > 0
		? { id: metadata.id, title: metadata.title, pages }
		: null;
	return { model, diagnostics, canSync: model !== null && diagnostics.length === 0 };
}

function parseFrontmatter(
	lines: string[],
	diagnostics: MarkdownDiagnostic[]
): { id: string; title: string; bodyStart: number } {
	if (lines[0] !== "---") {
		return { id: "", title: "", bodyStart: 0 };
	}

	let id = "";
	let title = "";
	let index = 1;
	for (; index < lines.length && lines[index] !== "---"; index++) {
		const match = /^(remarkable-id|remarkable-title):\s*(.*)$/.exec(lines[index]);
		if (!match) continue;
		const value = parsePropertyValue(match[2], index + 1, diagnostics);
		if (match[1] === "remarkable-id") id = value;
		if (match[1] === "remarkable-title") title = value;
	}
	if (index >= lines.length) {
		diagnostics.push({ line: 1, message: "Frontmatter is not closed." });
		return { id, title, bodyStart: lines.length };
	}
	return { id, title, bodyStart: index + 1 };
}

function parsePropertyValue(
	value: string,
	line: number,
	diagnostics: MarkdownDiagnostic[]
): string {
	const trimmed = value.trim();
	if (!trimmed.startsWith("\"")) return trimmed;
	try {
		const parsed: unknown = JSON.parse(trimmed);
		if (typeof parsed === "string") return parsed;
	} catch {
		// Report below.
	}
	diagnostics.push({ line, message: "Invalid quoted frontmatter value." });
	return "";
}

function parseParagraph(
	line: string,
	lineNumber: number,
	diagnostics: MarkdownDiagnostic[]
): TextParagraph | null {
	if (!line) return { type: "text", text: "", style: "plain" };

	const supported: [RegExp, ParagraphStyle][] = [
		[/^# (.*)$/, "heading"],
		[/^\*\*(.*)\*\*$/, "bold"],
		[/^- \[ \] (.*)$/, "checkbox"],
		[/^- \[[xX]\] (.*)$/, "checked-checkbox"],
		[/^  - (.*)$/, "nested-bullet"],
		[/^- (.*)$/, "bullet"],
		[/^\d+\. (.*)$/, "numbered"],
	];
	for (const [pattern, style] of supported) {
		const match = pattern.exec(line);
		if (match) return { type: "text", text: unescapeMarkdownText(match[1]), style };
	}

	const syntax = line.replace(/\\./g, "");
	if (/^(#{2,6}|>|\s*([-*_])\2{2,}|\|)/.test(syntax) ||
		/!\[\[|!\[[^\]]*\]\(|<[^>]+>|`|\*\*|__|\[[^\]]+\]\([^)]+\)/.test(syntax)) {
		diagnostics.push({
			line: lineNumber,
			message: "This Markdown construct is not supported by reMarkable text.",
		});
		return null;
	}

	return { type: "text", text: unescapeMarkdownText(line), style: "plain" };
}

function unescapeMarkdownText(text: string): string {
	return text.replace(/\\([\\*_\[\]`<>])/g, "$1");
}
