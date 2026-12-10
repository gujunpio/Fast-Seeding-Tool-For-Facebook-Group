export interface WordReplacementRule {
  originalWord: string;
  replacementWord: string;
}

export const DEFAULT_WORD_REPLACEMENTS: ReadonlyArray<WordReplacementRule> = [
  { originalWord: "Thưởng", replacementWord: "T.h.ư.ở.n.g" },
  { originalWord: "Lương", replacementWord: "L.ư.ơ.n.g" },
  { originalWord: "Thu Nhập", replacementWord: "T.h.u n.h.ậ.p" },
  { originalWord: "Hồ Sơ", replacementWord: "H.ồ s.ơ" },
  { originalWord: "Tiền", replacementWord: "T.i.ề.n" },
  { originalWord: "Nóng", replacementWord: "N.ó.n.g" },
  { originalWord: "Nhất", replacementWord: "N.h.ấ.t" },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeRules(
  rules: ReadonlyArray<WordReplacementRule>,
): WordReplacementRule[] {
  return rules
    .map((r) => ({
      originalWord: r.originalWord.trim(),
      replacementWord: r.replacementWord.trim(),
    }))
    .filter((r) => r.originalWord.length > 0 && r.replacementWord.length > 0)
    .sort((a, b) => b.originalWord.length - a.originalWord.length);
}

/**
 * Matches the casing style of the found word when applying a replacement:
 * - ALL UPPERCASE (e.g. "THƯỞNG") -> "T.H.Ư.Ở.N.G"
 * - all lowercase (e.g. "thưởng") -> "t.h.ư.ở.n.g"
 * - Title/Sentence case (e.g. "Thưởng", "Thu nhập") -> exact rule replacementWord (e.g. "T.h.ư.ở.n.g", "T.h.u n.h.ậ.p")
 */
function matchCase(matched: string, replacement: string): string {
  const hasLetters = /\p{L}/u.test(matched);
  if (!hasLetters) return replacement;

  const upper = matched.toLocaleUpperCase("vi-VN");
  const lower = matched.toLocaleLowerCase("vi-VN");

  if (matched === upper && upper !== lower) {
    return replacement.toLocaleUpperCase("vi-VN");
  }
  if (matched === lower && upper !== lower) {
    return replacement.toLocaleLowerCase("vi-VN");
  }
  return replacement;
}

function buildFlexibleWordPattern(originalWord: string): RegExp {
  // Allow flexible spacing inside multi-word phrases (e.g. "Thu Nhập" matches "Thu  nhập")
  const tokens = originalWord.trim().split(/\s+/).map(escapeRegExp);
  const body = tokens.join("\\s+");
  return new RegExp(
    `(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`,
    "giu",
  );
}

function applyRulesToPlainText(
  text: string,
  rules: ReadonlyArray<WordReplacementRule>,
): string {
  let result = text;
  for (const rule of rules) {
    const pattern = buildFlexibleWordPattern(rule.originalWord);
    result = result.replace(pattern, (matched) =>
      matchCase(matched, rule.replacementWord),
    );
  }
  return result;
}

/**
 * Deterministically applies word replacement rules to text segments of HTML
 * while leaving HTML tags untouched. Executed strictly AFTER AI generation
 * so the model can never forget or skip platform-sensitive word disguises.
 */
export function applyWordReplacementsToHtml(
  html: string,
  rules: ReadonlyArray<WordReplacementRule>,
): string {
  const normalized = normalizeRules(rules);
  if (normalized.length === 0 || html.length === 0) {
    return html;
  }

  return html
    .split(/(<[^>]+>)/g)
    .map((segment) => {
      if (segment.startsWith("<") && segment.endsWith(">")) {
        return segment;
      }
      return applyRulesToPlainText(segment, normalized);
    })
    .join("");
}

/**
 * Reverses active replacement words back to their original words in plain text.
 * Used exclusively during fact-checking so platform-safe word disguises
 * (e.g. "triệu" -> "t.r.i.ệ.u") do not trigger false numeric/money mismatches.
 */
export function revertWordReplacementsInText(
  text: string,
  rules: ReadonlyArray<WordReplacementRule>,
): string {
  const normalized = normalizeRules(rules).sort(
    (a, b) => b.replacementWord.length - a.replacementWord.length,
  );
  let result = text;
  for (const rule of normalized) {
    const tokens = rule.replacementWord.trim().split(/\s+/).map(escapeRegExp);
    const pattern = new RegExp(tokens.join("\\s+"), "giu");
    result = result.replace(pattern, () => rule.originalWord);
  }
  return result;
}
