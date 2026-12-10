import { htmlToPlainText } from "../ai/htmlSanitizer";
import {
  revertWordReplacementsInText,
  type WordReplacementRule,
} from "../ai/wordReplacements";

export interface ExtractedFacts {
  money: string[];
  phones: string[];
  emails: string[];
  urls: string[];
  numbers: string[];
}

export const SIMILARITY_WARNING_THRESHOLD = 0.9;

function parseScaledNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return null;

  // Handle thousand separators like 7.000.000 or 7,000,000
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(cleaned)) {
    const val = Number.parseInt(cleaned.replace(/[.,]/g, ""), 10);
    return Number.isFinite(val) ? val : null;
  }

  // Handle Vietnamese decimal comma or dot like 8,5 or 8.5
  const normalized = cleaned.replace(",", ".");
  const val = Number.parseFloat(normalized);
  return Number.isFinite(val) ? val : null;
}

function unitMultiplier(rawUnit: string): number {
  const unit = rawUnit.toLowerCase().normalize("NFC");
  if (
    unit === "triệu" ||
    unit === "trieu" ||
    unit === "tr" ||
    unit === "củ" ||
    unit === "cu"
  ) {
    return 1_000_000;
  }
  if (
    unit === "k" ||
    unit === "nghìn" ||
    unit === "nghin" ||
    unit === "ngàn" ||
    unit === "ngan"
  ) {
    return 1_000;
  }
  return 1;
}

function formatVndToken(amount: number): string {
  return `vnd:${Math.round(amount)}`;
}

function formatMoneyForDisplay(token: string): string {
  if (token.startsWith("vnd:")) {
    const num = Number.parseInt(token.slice(4), 10);
    if (Number.isFinite(num)) {
      return `${num.toLocaleString("vi-VN")}đ`;
    }
  }
  if (token.startsWith("usd:")) {
    return `$${token.slice(4)}`;
  }
  return token;
}

function maskSpan(text: string, start: number, length: number): string {
  return (
    text.slice(0, start) +
    " ".repeat(length) +
    text.slice(start + length)
  );
}

function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("84") && (digits.length === 11 || digits.length === 12)) {
    return `0${digits.slice(2)}`;
  }
  if (digits.startsWith("0") && digits.length >= 9 && digits.length <= 11) {
    return digits;
  }
  if (
    (digits.startsWith("1800") || digits.startsWith("1900")) &&
    digits.length >= 8 &&
    digits.length <= 10
  ) {
    return digits;
  }
  return null;
}

/**
 * Extracts and normalizes URLs, emails, phone numbers, Vietnamese money amounts,
 * and remaining standalone numbers from rich or plain text.
 */
export function extractFacts(
  input: string,
  wordReplacements?: ReadonlyArray<WordReplacementRule>,
): ExtractedFacts {
  const plain = htmlToPlainText(input).normalize("NFC");
  let working =
    wordReplacements && wordReplacements.length > 0
      ? revertWordReplacementsInText(plain, wordReplacements)
      : plain;

  const urls: string[] = [];
  const emails: string[] = [];
  const phones: string[] = [];
  const money: string[] = [];
  const numbers: string[] = [];

  // 1. URLs
  const urlRegex = /(?:https?:\/\/|www\.)[^\s<>()"']+/gi;
  working = working.replace(urlRegex, (match) => {
    const trimmed = match.replace(/[.,;:!?)]+$/, "");
    const normalized = trimmed.toLowerCase().replace(/\/+$/, "");
    if (normalized) {
      urls.push(normalized);
    }
    return " ".repeat(match.length);
  });

  // 2. Emails
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  working = working.replace(emailRegex, (match) => {
    emails.push(match.toLowerCase());
    return " ".repeat(match.length);
  });

  // 3. Vietnamese phone numbers & hotlines
  const phoneRegex =
    /(?<![\d.,])(?:\+?84|0)(?:[\s.\-]*\d){8,10}(?![\d])|(?<![\d])(?:1800|1900)(?:[\s.\-]*\d){4,6}(?![\d])/g;
  working = working.replace(phoneRegex, (match) => {
    const normalized = normalizePhone(match);
    if (normalized) {
      phones.push(normalized);
      return " ".repeat(match.length);
    }
    return match;
  });

  // 4a. Vietnamese money ranges with shared trailing unit: e.g. "8-10 triệu", "8 - 10tr", "500-700k"
  const moneyRangeRegex =
    /(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(?:-|–|—|~|đến|tới)\s*(\d+(?:[.,]\d+)?)\s*(triệu|trieu|tr|củ|cu|nghìn|nghin|ngàn|ngan|k)(?![\p{L}\p{N}])/giu;
  working = working.replace(
    moneyRangeRegex,
    (match, firstRaw: string, secondRaw: string, unitRaw: string) => {
      const first = parseScaledNumber(firstRaw);
      const second = parseScaledNumber(secondRaw);
      const mult = unitMultiplier(unitRaw);
      if (first !== null && second !== null) {
        money.push(formatVndToken(first * mult));
        money.push(formatVndToken(second * mult));
        return " ".repeat(match.length);
      }
      return match;
    },
  );

  // 4b. Shorthand Vietnamese million form like "8tr5" (= 8,500,000đ)
  const shorthandMillionRegex =
    /(?<![\d.,])(\d+)\s*(?:tr|triệu|trieu)\s*(\d)(?!\d)/giu;
  working = working.replace(
    shorthandMillionRegex,
    (match, wholeRaw: string, tenthRaw: string) => {
      const whole = Number.parseInt(wholeRaw, 10);
      const tenth = Number.parseInt(tenthRaw, 10);
      if (Number.isFinite(whole) && Number.isFinite(tenth)) {
        money.push(formatVndToken(whole * 1_000_000 + tenth * 100_000));
        return " ".repeat(match.length);
      }
      return match;
    },
  );

  // 4c. Single VND amounts with explicit units: "8tr", "8,5 triệu", "500k", "7.000.000đ", "7,000,000 VNĐ"
  const vndSingleRegex =
    /(?<![\d.,])(\d+(?:[.,]\d{3})*(?:[.,]\d+)?)\s*(triệu|trieu|tr|củ|cu|nghìn|nghin|ngàn|ngan|k|vnđ|vnd|đồng|dong|đ)(?![\p{L}\p{N}])/giu;
  working = working.replace(
    vndSingleRegex,
    (match, amountRaw: string, unitRaw: string) => {
      const amount = parseScaledNumber(amountRaw);
      if (amount !== null) {
        money.push(formatVndToken(amount * unitMultiplier(unitRaw)));
        return " ".repeat(match.length);
      }
      return match;
    },
  );

  // 4d. USD amounts: "$500", "500 USD", "500$"
  const usdPrefixRegex = /\$\s*(\d+(?:[.,]\d{3})*(?:[.,]\d+)?)/g;
  working = working.replace(usdPrefixRegex, (match, amountRaw: string) => {
    const amount = parseScaledNumber(amountRaw);
    if (amount !== null) {
      money.push(`usd:${amount}`);
      return " ".repeat(match.length);
    }
    return match;
  });

  const usdSuffixRegex =
    /(?<![\d.,])(\d+(?:[.,]\d{3})*(?:[.,]\d+)?)\s*(?:usd|\$)(?![\p{L}\p{N}])/giu;
  working = working.replace(usdSuffixRegex, (match, amountRaw: string) => {
    const amount = parseScaledNumber(amountRaw);
    if (amount !== null) {
      money.push(`usd:${amount}`);
      return " ".repeat(match.length);
    }
    return match;
  });

  // 5. Remaining standalone numbers (hours, headcount, percentages, ages, etc.)
  const numberRegex = /\d+(?:[.,]\d{3})*(?:[.,]\d+)?/g;
  let numMatch: RegExpExecArray | null;
  while ((numMatch = numberRegex.exec(working)) !== null) {
    const parsed = parseScaledNumber(numMatch[0]);
    if (parsed !== null) {
      numbers.push(String(parsed));
    }
    working = maskSpan(working, numMatch.index, numMatch[0].length);
  }

  return {
    money: money.sort(),
    phones: phones.sort(),
    emails: emails.sort(),
    urls: urls.sort(),
    numbers: numbers.sort(),
  };
}

function toMultiset(items: ReadonlyArray<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(item, (counts.get(item) ?? 0) + 1);
  }
  return counts;
}

function compareMultisetCategory(
  sourceItems: ReadonlyArray<string>,
  variantItems: ReadonlyArray<string>,
  categoryLabel: string,
  formatter: (value: string) => string = (v) => v,
): string[] {
  const sourceMap = toMultiset(sourceItems);
  const variantMap = toMultiset(variantItems);
  const allKeys = new Set([...sourceMap.keys(), ...variantMap.keys()]);
  const warnings: string[] = [];

  for (const key of [...allKeys].sort()) {
    const srcCount = sourceMap.get(key) ?? 0;
    const varCount = variantMap.get(key) ?? 0;
    const display = formatter(key);

    if (varCount < srcCount) {
      warnings.push(
        `Thiếu hoặc bị đổi ${categoryLabel}: bản gốc có "${display}".`,
      );
    } else if (varCount > srcCount) {
      warnings.push(
        `Biến thể tự thêm hoặc đổi ${categoryLabel}: "${display}".`,
      );
    }
  }

  return warnings;
}

/**
 * Compares extracted fact multisets between original source text and a variant.
 */
export function factCheckVariant(
  sourceHtml: string,
  variantHtml: string,
  wordReplacements?: ReadonlyArray<WordReplacementRule>,
): string[] {
  const sourceFacts = extractFacts(sourceHtml, wordReplacements);
  const variantFacts = extractFacts(variantHtml, wordReplacements);

  return [
    ...compareMultisetCategory(
      sourceFacts.money,
      variantFacts.money,
      "mức tiền/lương",
      formatMoneyForDisplay,
    ),
    ...compareMultisetCategory(
      sourceFacts.phones,
      variantFacts.phones,
      "số điện thoại",
    ),
    ...compareMultisetCategory(
      sourceFacts.emails,
      variantFacts.emails,
      "email",
    ),
    ...compareMultisetCategory(
      sourceFacts.urls,
      variantFacts.urls,
      "đường dẫn (URL)",
    ),
    ...compareMultisetCategory(
      sourceFacts.numbers,
      variantFacts.numbers,
      "con số",
    ),
  ];
}

function normalizeForSimilarity(html: string): string {
  return htmlToPlainText(html)
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildTrigrams(text: string): Map<string, number> {
  const map = new Map<string, number>();
  if (text.length === 0) return map;
  if (text.length < 3) {
    map.set(text, 1);
    return map;
  }
  for (let i = 0; i <= text.length - 3; i += 1) {
    const gram = text.slice(i, i + 3);
    map.set(gram, (map.get(gram) ?? 0) + 1);
  }
  return map;
}

/**
 * Computes Sørensen–Dice similarity in [0, 1] over normalized character trigrams.
 */
export function computeTextSimilarity(htmlA: string, htmlB: string): number {
  const normA = normalizeForSimilarity(htmlA);
  const normB = normalizeForSimilarity(htmlB);
  if (!normA && !normB) return 1;
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const gramsA = buildTrigrams(normA);
  const gramsB = buildTrigrams(normB);

  let totalA = 0;
  let totalB = 0;
  let intersection = 0;

  for (const [gram, countA] of gramsA) {
    totalA += countA;
    const countB = gramsB.get(gram) ?? 0;
    intersection += Math.min(countA, countB);
  }
  for (const countB of gramsB.values()) {
    totalB += countB;
  }

  return (2 * intersection) / (totalA + totalB);
}

export interface VariantForCheck {
  id: string;
  text: string;
  isOriginal: boolean;
}

/**
 * Runs fact-check AND pairwise >90% similarity check across all variants of a part.
 * Returns a map from variant ID to its full list of Vietnamese warnings.
 */
export function evaluatePartVariants(
  sourceHtml: string,
  variants: ReadonlyArray<VariantForCheck>,
  wordReplacements?: ReadonlyArray<WordReplacementRule>,
): Map<string, string[]> {
  const warningsById = new Map<string, string[]>();

  for (const variant of variants) {
    if (variant.isOriginal) {
      warningsById.set(variant.id, []);
      continue;
    }

    const warnings = factCheckVariant(
      sourceHtml,
      variant.text,
      wordReplacements,
    );

    let maxSimilarity = 0;
    for (const other of variants) {
      if (other.id === variant.id) continue;
      const similarity = computeTextSimilarity(variant.text, other.text);
      if (similarity > maxSimilarity) {
        maxSimilarity = similarity;
      }
    }

    if (maxSimilarity > SIMILARITY_WARNING_THRESHOLD) {
      const pct = Math.round(maxSimilarity * 100);
      warnings.push(
        `Nội dung quá giống bản gốc hoặc biến thể khác (tương đồng ${pct}%, vượt ngưỡng 90%).`,
      );
    }

    warningsById.set(variant.id, warnings);
  }

  return warningsById;
}
