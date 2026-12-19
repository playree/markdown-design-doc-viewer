/**
 * The text of the labels of the diagrams and of the headings, as they are compared. Without the parsers (sequence.ts,
 * which reads `%% @link-headings` options with js-yaml), so that the webview and the script of exported HTML do not
 * bundle them.
 */

/**
 * Removes the HTML tags Mermaid 13 draws as styled SVG text or as a link (`<a href>`, whose text it draws even when it
 * refuses the URL). Use on Mermaid source labels before comparing them to drawn text. Preserve literal angle-bracket
 * text and tags written with entity codes such as `#60;b#62;`.
 */
export const withoutLabelFormatting = (text: string): string =>
  text.replace(/<\/?(?:a|b|strong|i|em|sub|sup|u|ins|s|strike|del)(?:\s[^<>]*)?\/?>/gi, '');

/** A label without any whitespace: as mermaid draws it, which may break it into lines. */
export const compactLabel = (text: string): string => normalizeLabel(text).replace(/\s+/g, '');

/** Normalizes label/heading text for comparison. */
export function normalizeLabel(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Replaces the full-width digits (`１２`) with ASCII ones, keeping the length of the string. */
export const toAsciiDigits = (s: string): string => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
