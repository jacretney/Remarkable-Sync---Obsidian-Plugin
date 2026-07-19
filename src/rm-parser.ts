/** Compatibility facade for consumers that still parse directly to a render page. */
import { decodeRemarkablePage } from "./remarkable/decode-page";
import { toRenderPage, type Page } from "./remarkable/to-render-page";

export { PenType } from "./remarkable/model";
export type { Point, Stroke } from "./remarkable/model";
export type {
	Layer,
	Page,
	TextBlock,
	TextSpan,
} from "./remarkable/to-render-page";

export function parseRmFile(data: ArrayBuffer, _debug = false): Page {
	return toRenderPage(decodeRemarkablePage(new Uint8Array(data)));
}
