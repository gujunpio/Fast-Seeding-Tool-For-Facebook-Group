import { describe, expect, it } from "vitest";
import {
  applyWordReplacementsToHtml,
  applyWordReplacementsToHtmlWithReport,
  autoDotWord,
  DEFAULT_WORD_REPLACEMENTS,
  revertWordReplacementsInText,
} from "./wordReplacements";

describe("wordReplacements", () => {
  it("provides the 7 default platform-safe Vietnamese word rules", () => {
    expect(DEFAULT_WORD_REPLACEMENTS).toEqual([
      { originalWord: "Thưởng", replacementWord: "T.h.ư.ở.n.g" },
      { originalWord: "Lương", replacementWord: "L.ư.ơ.n.g" },
      { originalWord: "Thu Nhập", replacementWord: "T.h.u n.h.ậ.p" },
      { originalWord: "Hồ Sơ", replacementWord: "H.ồ s.ơ" },
      { originalWord: "Tiền", replacementWord: "T.i.ề.n" },
      { originalWord: "Nóng", replacementWord: "N.ó.n.g" },
      { originalWord: "Nhất", replacementWord: "N.h.ấ.t" },
    ]);
  });

  it("autoDotWord inserts dots between characters inside each word cleanly", () => {
    expect(autoDotWord("Thưởng")).toBe("T.h.ư.ở.n.g");
    expect(autoDotWord("Thu Nhập")).toBe("T.h.u N.h.ậ.p");
    expect(autoDotWord("kinh nghiệm")).toBe("k.i.n.h n.g.h.i.ệ.m");
    expect(autoDotWord("Th.ưởng")).toBe("T.h.ư.ở.n.g");
  });

  it("handles custom partial-dot rules like Thưởng -> Th.ưởng across UPPER, lower, Title, NFD, and &nbsp;", () => {
    const customRules = [
      { originalWord: "Thưởng", replacementWord: "Th.ưởng" },
      { originalWord: "Thu Nhập", replacementWord: "Thu nh.ập" },
    ];
    const nfdUpper = "THƯỞNG".normalize("NFD");
    const html = `<h1><strong>${nfdUpper} 15 CỦ</strong></h1><p>Thưởng thêm, thưởng nóng, Thu&nbsp;nhập và Thu Nhập cao.</p>`;

    const firstPass = applyWordReplacementsToHtmlWithReport(html, customRules);
    expect(firstPass.html).toBe(
      "<h1><strong>TH.ƯỞNG 15 CỦ</strong></h1><p>Th.ưởng thêm, th.ưởng nóng, Thu nh.ập và Thu Nh.ập cao.</p>",
    );
    expect(firstPass.replacements.length).toBe(5);

    // Running a second time must be idempotent (never double-dot Th.ưởng)
    const secondPass = applyWordReplacementsToHtmlWithReport(
      firstPass.html,
      customRules,
    );
    expect(secondPass.html).toBe(firstPass.html);
    expect(secondPass.replacements).toEqual([]);
  });

  it("applies deterministic post-AI replacements preserving case and leaving HTML tags intact", () => {
    const html =
      "<h1><strong>THƯỞNG NÓNG NHẤT 15 CỦ</strong></h1><ul><li>Thu Nhập <strong>15 triệu</strong>, lương ổn định, hỗ trợ hồ sơ và nhận tiền ngay.</li></ul>";
    const result = applyWordReplacementsToHtml(
      html,
      DEFAULT_WORD_REPLACEMENTS,
    );
    expect(result).toBe(
      "<h1><strong>T.H.Ư.Ở.N.G N.Ó.N.G N.H.Ấ.T 15 CỦ</strong></h1><ul><li>T.h.u N.h.ậ.p <strong>15 triệu</strong>, l.ư.ơ.n.g ổn định, hỗ trợ h.ồ s.ơ và nhận t.i.ề.n ngay.</li></ul>",
    );
  });

  it("reverts disguised words back to original words for accurate fact-checking", () => {
    const disguised = "T.h.u n.h.ậ.p 10 t.r.i.ệ.u + T.h.ư.ở.n.g";
    const reverted = revertWordReplacementsInText(disguised, [
      ...DEFAULT_WORD_REPLACEMENTS,
      { originalWord: "triệu", replacementWord: "t.r.i.ệ.u" },
    ]);
    expect(reverted).toBe("Thu Nhập 10 triệu + Thưởng");
  });
});
