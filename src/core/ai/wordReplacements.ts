export interface WordReplacementRule {
  originalWord: string;
  replacementWord: string;
}

export interface AppliedWordReplacement {
  from: string;
  to: string;
  count: number;
}

export interface WordReplacementApplyResult {
  html: string;
  replacements: AppliedWordReplacement[];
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

/**
 * Inserts a dot (.) between every character inside each word while preserving spaces.
 * Examples:
 * - "Thưởng" -> "T.h.ư.ở.n.g"
 * - "Thu Nhập" -> "T.h.u N.h.ậ.p"
 * - "kinh nghiệm" -> "k.i.n.h n.g.h.i.ệ.m"
 */
export function autoDotWord(input: string): string {
  const cleaned = input.normalize("NFC").trim().replace(/\./g, "");
  if (!cleaned) return "";
  return cleaned
    .split(/\s+/)
    .map((word) => Array.from(word).join("."))
    .join(" ");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Normalizes rules to Unicode NFC, deduplicates case-insensitively in Vietnamese locale
 * (so "Thưởng" and "thưởng" never conflict), and sorts longest phrases first.
 */
function normalizeRules(
  rules: ReadonlyArray<WordReplacementRule>,
): WordReplacementRule[] {
  const seen = new Set<string>();
  const deduped: WordReplacementRule[] = [];

  for (const r of rules) {
    const originalWord = r.originalWord.normalize("NFC").trim().replace(/\s+/g, " ");
    const replacementWord = r.replacementWord.normalize("NFC").trim();
    if (!originalWord || !replacementWord) continue;

    const key = originalWord.toLocaleLowerCase("vi-VN");
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push({ originalWord, replacementWord });
  }

  return deduped.sort((a, b) => b.originalWord.length - a.originalWord.length);
}

function capitalizeFirstLetter(text: string): string {
  const chars = Array.from(text.toLocaleLowerCase("vi-VN"));
  for (let i = 0; i < chars.length; i += 1) {
    if (/\p{L}/u.test(chars[i]!)) {
      chars[i] = chars[i]!.toLocaleUpperCase("vi-VN");
      break;
    }
  }
  return chars.join("");
}

function capitalizeEachWord(text: string): string {
  return text
    .split(/(\s+)/)
    .map((part) => (/\S/.test(part) ? capitalizeFirstLetter(part) : part))
    .join("");
}

function isWordCapitalized(word: string): boolean {
  const chars = Array.from(word);
  for (const ch of chars) {
    if (/\p{L}/u.test(ch)) {
      const upper = ch.toLocaleUpperCase("vi-VN");
      const lower = ch.toLocaleLowerCase("vi-VN");
      return ch === upper && upper !== lower;
    }
  }
  return false;
}

/**
 * Adapts the replacement's casing to match the exact casing of the matched word in the article:
 * - ALL UPPERCASE ("THƯỞNG", "THU NHẬP") -> "TH.ƯỞNG", "T.H.U N.H.Ậ.P"
 * - all lowercase ("thưởng", "thu nhập") -> "th.ưởng", "t.h.u n.h.ậ.p"
 * - Title Case (every word capitalized, e.g. "Thu Nhập") -> "T.h.u N.h.ậ.p" / "Thu Nh.ập"
 * - Sentence case (only first word capitalized, e.g. "Thưởng", "Thu nhập") -> "Th.ưởng" / "T.h.u n.h.ậ.p"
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

  const words = matched.trim().split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every(isWordCapitalized)) {
    return capitalizeEachWord(replacement);
  }
  if (words.length > 0 && isWordCapitalized(words[0]!)) {
    return capitalizeFirstLetter(replacement);
  }
  return replacement;
}

function buildFlexibleWordPattern(originalWord: string): RegExp {
  // Allow flexible whitespace (including NBSP / &nbsp; decoded beforehand) inside multi-word phrases
  const tokens = originalWord.normalize("NFC").trim().split(/\s+/).map(escapeRegExp);
  const body = tokens.join("[\\s\\u00A0]+");
  return new RegExp(
    `(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`,
    "giu",
  );
}

function applyRulesToPlainText(
  rawSegment: string,
  rules: ReadonlyArray<WordReplacementRule>,
  counts: Map<string, AppliedWordReplacement>,
): string {
  // Normalize NFD Vietnamese diacritics to NFC and convert &nbsp; to spaces so multi-word phrases never miss
  let result = rawSegment.normalize("NFC").replace(/&nbsp;/gi, " ");
  for (const rule of rules) {
    const pattern = buildFlexibleWordPattern(rule.originalWord);
    result = result.replace(pattern, (matched) => {
      const replaced = matchCase(matched, rule.replacementWord);
      const reportKey = `${matched}\u0000${replaced}`;
      const existing = counts.get(reportKey);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(reportKey, { from: matched, to: replaced, count: 1 });
      }
      return replaced;
    });
  }
  return result;
}

/**
 * Deterministically applies word replacement rules to text segments of HTML
 * while leaving HTML tags untouched, and returns a detailed list of all replaced terms.
 */
export function applyWordReplacementsToHtmlWithReport(
  html: string,
  rules: ReadonlyArray<WordReplacementRule>,
): WordReplacementApplyResult {
  const normalized = normalizeRules(rules);
  if (normalized.length === 0 || html.length === 0) {
    return { html, replacements: [] };
  }

  const counts = new Map<string, AppliedWordReplacement>();
  const nextHtml = html
    .split(/(<[^>]+>)/g)
    .map((segment) => {
      if (segment.startsWith("<") && segment.endsWith(">")) {
        return segment;
      }
      return applyRulesToPlainText(segment, normalized, counts);
    })
    .join("");

  return {
    html: nextHtml,
    replacements: Array.from(counts.values()),
  };
}

/**
 * Deterministically applies word replacement rules to text segments of HTML
 * while leaving HTML tags untouched.
 */
export function applyWordReplacementsToHtml(
  html: string,
  rules: ReadonlyArray<WordReplacementRule>,
): string {
  return applyWordReplacementsToHtmlWithReport(html, rules).html;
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
  let result = text.normalize("NFC");
  for (const rule of normalized) {
    const tokens = rule.replacementWord.trim().split(/\s+/).map(escapeRegExp);
    const pattern = new RegExp(tokens.join("\\s+"), "giu");
    result = result.replace(pattern, () => rule.originalWord);
  }
  return result;
}
