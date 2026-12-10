import { describe, expect, it } from "vitest";
import type { Variant } from "../../shared/types";
import { generateRotatedVersions } from "./combiner";

function makeVariant(
  id: string,
  part: "hook" | "body" | "cta",
  text: string,
): Variant {
  return {
    id,
    campaignId: "00000000-0000-4000-8000-000000000010",
    part,
    text,
    isOriginal: false,
    approved: true,
    warnings: [],
  };
}

describe("generateRotatedVersions", () => {
  it("produces all H x B x C combinations with consecutive versions differing in all 3 parts", () => {
    const hooks = [
      makeVariant("h1", "hook", "<p>Hook 1</p>"),
      makeVariant("h2", "hook", "<p>Hook 2</p>"),
      makeVariant("h3", "hook", "<p>Hook 3</p>"),
    ];
    const bodies = [
      makeVariant("b1", "body", "<p>Body 1</p>"),
      makeVariant("b2", "body", "<p>Body 2</p>"),
      makeVariant("b3", "body", "<p>Body 3</p>"),
    ];
    const ctas = [
      makeVariant("c1", "cta", "<p>CTA 1</p>"),
      makeVariant("c2", "cta", "<p>CTA 2</p>"),
      makeVariant("c3", "cta", "<p>CTA 3</p>"),
    ];

    const versions = generateRotatedVersions(hooks, bodies, ctas);
    expect(versions).toHaveLength(27);
    expect(new Set(versions.map((v) => v.key)).size).toBe(27);

    for (let i = 1; i < versions.length; i += 1) {
      const prev = versions[i - 1]!;
      const curr = versions[i]!;
      expect(curr.hookId).not.toBe(prev.hookId);
      expect(curr.bodyId).not.toBe(prev.bodyId);
      expect(curr.ctaId).not.toBe(prev.ctaId);
    }
  });

  it("returns empty array if any part has no variants", () => {
    const hooks = [makeVariant("h1", "hook", "<p>Hook 1</p>")];
    const bodies = [makeVariant("b1", "body", "<p>Body 1</p>")];
    expect(generateRotatedVersions(hooks, bodies, [])).toEqual([]);
  });
});
