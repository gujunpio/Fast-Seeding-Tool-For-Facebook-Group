import DOMPurify from "dompurify";

export const ALLOWED_EDITOR_TAGS = [
  "h1",
  "h2",
  "p",
  "br",
  "strong",
  "em",
  "ul",
  "li",
] as const;

const ALLOWED_TAG_SET = new Set<string>(ALLOWED_EDITOR_TAGS);

function normalizeDisallowedTags(raw: string): string {
  return raw
    .replace(/<(\/?)\s*b(\s[^>]*)?>/gi, "<$1strong>")
    .replace(/<(\/?)\s*i(\s[^>]*)?>/gi, "<$1em>")
    .replace(/<(\/?)\s*h[3-6](\s[^>]*)?>/gi, "<$1p>");
}

function sanitizeWithoutDom(html: string): string {
  const withoutDangerousBlocks = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  return withoutDangerousBlocks.replace(
    /<(\/?)\s*([a-zA-Z0-9-]+)(?:\s[^>]*)?(\/?)>/g,
    (_match, closing: string, rawTag: string) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED_TAG_SET.has(tag)) {
        return "";
      }
      if (tag === "br") {
        return "<br>";
      }
      return closing ? `</${tag}>` : `<${tag}>`;
    },
  );
}

/**
 * Sanitizes editor or AI-returned HTML strictly to H1, H2, p, br, strong, em, ul, li
 * with zero attributes, and unwraps <p> inside <li> so Tiptap list items stay compact.
 */
export function sanitizeEditorHtml(html: string): string {
  const normalized = normalizeDisallowedTags(html);

  const cleaned =
    typeof window !== "undefined" && typeof window.document !== "undefined"
      ? DOMPurify.sanitize(normalized, {
          ALLOWED_TAGS: [...ALLOWED_EDITOR_TAGS],
          ALLOWED_ATTR: [],
          KEEP_CONTENT: true,
        }).trim()
      : sanitizeWithoutDom(normalized).trim();

  // Unwrap Tiptap's <p> inside <li><p>...</p></li> to eliminate extra list line spacing.
  return cleaned.replace(
    /<li>\s*<p>([\s\S]*?)<\/p>\s*<\/li>/gi,
    "<li>$1</li>",
  );
}

export function hasFormattingMarkup(html: string): boolean {
  return /<(h1|h2|strong|em|ul|li)\b/i.test(html);
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/**
 * Converts sanitized editor HTML into Facebook-Lexical-friendly clipboard HTML:
 * - Preserves <h1>, <h2>, <b>/<strong>, <i>/<em>, <ul><li>.
 * - Joins consecutive paragraphs with a single <br> (NO extra blank line gaps),
 *   only inserting an empty line when the user explicitly left an empty paragraph.
 */
export function htmlToClipboardHtml(html: string): string {
  const clean = sanitizeEditorHtml(html);
  if (!clean) return "";

  return (
    clean
      // Mark intentional blank paragraphs (<p></p> or <p><br></p>)
      .replace(/<p>\s*(?:<br\s*\/?>)?\s*<\/p>/gi, "<br>")
      // Replace normal <p>...</p> with tight single-break lines instead of margin blocks
      .replace(/<p>([\s\S]*?)<\/p>/gi, "$1<br>")
      // Clean trailing <br> right before block tags or at the end
      .replace(/(?:<br>\s*)+(<(?:h1|h2|ul)\b)/gi, "<br>$1")
      .replace(/(<\/(?:h1|h2|ul)>)\s*<br>/gi, "$1")
      .replace(/(?:<br>\s*)+$/gi, "")
      .trim()
  );
}

/**
 * Converts sanitized editor HTML into tight, single-spaced plain text fallback.
 * Consecutive paragraphs use a single newline (\n); blank lines appear ONLY
 * where the user intentionally added an empty paragraph.
 */
export function htmlToPlainText(html: string): string {
  const clean = sanitizeEditorHtml(html);
  if (!clean) return "";

  const formatted = clean
    .replace(/<p>\s*(?:<br\s*\/?>)?\s*<\/p>/gi, "\n")
    .replace(/<h[12]>([\s\S]*?)<\/h[12]>/gi, (_m, inner: string) => {
      const text = decodeHtmlEntities(inner.replace(/<[^>]+>/g, "")).trim();
      return text ? `${text.toUpperCase()}\n` : "";
    })
    .replace(/<li>([\s\S]*?)<\/li>/gi, (_m, inner: string) => {
      const text = decodeHtmlEntities(
        inner.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""),
      ).trim();
      return text ? `• ${text}\n` : "";
    })
    .replace(/<\/?ul>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<p>([\s\S]*?)<\/p>/gi, "$1\n")
    .replace(/<[^>]+>/g, "");

  return decodeHtmlEntities(formatted)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isRichTextEmpty(html: string): boolean {
  return htmlToPlainText(html).length === 0;
}
