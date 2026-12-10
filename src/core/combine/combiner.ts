import { sanitizeEditorHtml } from "../ai/htmlSanitizer";
import type { Variant } from "../../shared/types";

export interface CombinedVersion {
  key: string;
  hookId: string;
  bodyId: string;
  ctaId: string;
  finalText: string;
}

export function makeCombinationKey(
  hookId: string,
  bodyId: string,
  ctaId: string,
): string {
  return `${hookId}|${bodyId}|${ctaId}`;
}

export function composeFinalHtml(
  hookHtml: string,
  bodyHtml: string,
  ctaHtml: string,
): string {
  return [hookHtml, bodyHtml, ctaHtml]
    .map((part) => sanitizeEditorHtml(part))
    .filter((part) => part.length > 0)
    .join("\n");
}

/**
 * Generates all unique Hook x Body x CTA combinations ordered so that
 * consecutive versions differ in all three parts whenever enough variants exist.
 */
export function generateRotatedVersions(
  hooks: ReadonlyArray<Variant>,
  bodies: ReadonlyArray<Variant>,
  ctas: ReadonlyArray<Variant>,
): CombinedVersion[] {
  if (hooks.length === 0 || bodies.length === 0 || ctas.length === 0) {
    return [];
  }

  const remaining: CombinedVersion[] = [];
  for (const h of hooks) {
    for (const b of bodies) {
      for (const c of ctas) {
        remaining.push({
          key: makeCombinationKey(h.id, b.id, c.id),
          hookId: h.id,
          bodyId: b.id,
          ctaId: c.id,
          finalText: composeFinalHtml(h.text, b.text, c.text),
        });
      }
    }
  }

  const ordered: CombinedVersion[] = [];
  const hookUsage = new Map<string, number>();
  const bodyUsage = new Map<string, number>();
  const ctaUsage = new Map<string, number>();

  const recordUsage = (v: CombinedVersion) => {
    hookUsage.set(v.hookId, (hookUsage.get(v.hookId) ?? 0) + 1);
    bodyUsage.set(v.bodyId, (bodyUsage.get(v.bodyId) ?? 0) + 1);
    ctaUsage.set(v.ctaId, (ctaUsage.get(v.ctaId) ?? 0) + 1);
  };

  const first = remaining.shift()!;
  ordered.push(first);
  recordUsage(first);

  while (remaining.length > 0) {
    const prev = ordered[ordered.length - 1]!;
    let bestIdx = 0;
    let bestDiffCount = -1;
    let bestUsageScore = Number.POSITIVE_INFINITY;

    for (let i = 0; i < remaining.length; i += 1) {
      const candidate = remaining[i]!;
      const diffCount =
        (candidate.hookId !== prev.hookId ? 1 : 0) +
        (candidate.bodyId !== prev.bodyId ? 1 : 0) +
        (candidate.ctaId !== prev.ctaId ? 1 : 0);

      const usageScore =
        (hookUsage.get(candidate.hookId) ?? 0) +
        (bodyUsage.get(candidate.bodyId) ?? 0) +
        (ctaUsage.get(candidate.ctaId) ?? 0);

      if (
        diffCount > bestDiffCount ||
        (diffCount === bestDiffCount && usageScore < bestUsageScore)
      ) {
        bestDiffCount = diffCount;
        bestUsageScore = usageScore;
        bestIdx = i;
      }
    }

    const chosen = remaining.splice(bestIdx, 1)[0]!;
    ordered.push(chosen);
    recordUsage(chosen);
  }

  return ordered;
}
