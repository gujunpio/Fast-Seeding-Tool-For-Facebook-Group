export interface ParsedSimpleGroup {
  url: string;
  slug: string;
}

export interface GroupLinkParseResult {
  validGroups: ParsedSimpleGroup[];
  duplicateCount: number;
  invalidLines: Array<{ line: number; raw: string }>;
}

/**
 * Normalizes a Facebook group URL to canonical form:
 * https://www.facebook.com/groups/<slug>
 */
export function normalizeFacebookGroupUrl(raw: string): ParsedSimpleGroup | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(?:www\.|m\.|mbasic\.)?facebook\.com\/groups\//i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }

    const host = parsed.hostname.toLowerCase();
    const isFacebookHost =
      host === "facebook.com" ||
      host === "www.facebook.com" ||
      host === "m.facebook.com" ||
      host === "mbasic.facebook.com";
    if (!isFacebookHost) {
      return null;
    }

    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments[0]?.toLowerCase() !== "groups") {
      return null;
    }

    const groupSlug = segments[1]?.trim().toLowerCase();
    if (!groupSlug) {
      return null;
    }

    const reserved = new Set(["feed", "discover", "joins", "create", "search"]);
    if (reserved.has(groupSlug)) {
      return null;
    }

    return {
      url: `https://www.facebook.com/groups/${groupSlug}`,
      slug: groupSlug,
    };
  } catch {
    return null;
  }
}

/**
 * Parses pasted lines of Facebook group links (1 link per line, blank lines ignored,
 * also extracts URLs from comma/space-separated lines) and removes duplicates.
 */
export function parseGroupLinks(
  input: string,
  existingUrls: ReadonlySet<string> = new Set(),
): GroupLinkParseResult {
  const clean = input.replace(/^\uFEFF/, "");
  const lines = clean.split(/\r?\n/);

  const seenUrls = new Set<string>(
    [...existingUrls].map(
      (u) => normalizeFacebookGroupUrl(u)?.url ?? u.toLowerCase(),
    ),
  );

  const validGroups: ParsedSimpleGroup[] = [];
  const invalidLines: Array<{ line: number; raw: string }> = [];
  let duplicateCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]!.trim();
    if (!raw) continue;

    // Try direct URL first, then look for any token on the line that is a Facebook group URL
    let parsed = normalizeFacebookGroupUrl(raw);
    if (!parsed) {
      const tokens = raw.split(/[\s,|;]+/);
      for (const token of tokens) {
        parsed = normalizeFacebookGroupUrl(token);
        if (parsed) break;
      }
    }

    if (!parsed) {
      invalidLines.push({ line: i + 1, raw });
      continue;
    }

    if (seenUrls.has(parsed.url)) {
      duplicateCount += 1;
      continue;
    }

    seenUrls.add(parsed.url);
    validGroups.push(parsed);
  }

  return { validGroups, duplicateCount, invalidLines };
}
