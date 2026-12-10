import { describe, expect, it } from "vitest";
import { normalizeFacebookGroupUrl, parseGroupLinks } from "./groupImport";

describe("normalizeFacebookGroupUrl", () => {
  it("normalizes Facebook group links to canonical form", () => {
    expect(
      normalizeFacebookGroupUrl("https://facebook.com/groups/TuyenDungHCM/?ref=share"),
    ).toEqual({
      url: "https://www.facebook.com/groups/tuyendunghcm",
      slug: "tuyendunghcm",
    });

    expect(
      normalizeFacebookGroupUrl("https://m.facebook.com/groups/123456789/about"),
    ).toEqual({
      url: "https://www.facebook.com/groups/123456789",
      slug: "123456789",
    });
  });

  it("rejects non-group URLs", () => {
    expect(normalizeFacebookGroupUrl("https://www.facebook.com/pages/abc")).toBeNull();
    expect(normalizeFacebookGroupUrl("https://www.facebook.com/groups/feed")).toBeNull();
    expect(normalizeFacebookGroupUrl("https://example.com/groups/abc")).toBeNull();
  });
});

describe("parseGroupLinks", () => {
  it("parses 70+ bare URL lines with blank lines and deduplicates cleanly", () => {
    const lines: string[] = [];
    for (let i = 1; i <= 75; i += 1) {
      lines.push(`https://www.facebook.com/groups/kcn_group_${i}`);
      if (i % 7 === 0) lines.push("");
    }
    lines.push("https://m.facebook.com/groups/KCN_GROUP_1");
    lines.push("https://facebook.com/groups/kcn_group_2/");
    lines.push("https://www.facebook.com/profile.php?id=99");

    const res = parseGroupLinks(lines.join("\n"));
    expect(res.validGroups).toHaveLength(75);
    expect(res.duplicateCount).toBe(2);
    expect(res.invalidLines).toHaveLength(1);
  });
});
