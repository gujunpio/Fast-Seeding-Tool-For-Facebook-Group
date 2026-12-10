import { describe, expect, it } from "vitest";
import {
  computeTextSimilarity,
  evaluatePartVariants,
  extractFacts,
  factCheckVariant,
} from "./factChecker";

describe("factChecker Vietnamese normalization", () => {
  it("normalizes equivalent Vietnamese money and phone forms without false warnings", () => {
    const source =
      "<p>Thu nhập 8-10 triệu, phụ cấp 500k, lương cứng 7.000.000đ. Liên hệ 0912 345 678 hoặc hr@congty.vn.</p>";
    const equivalentVariant =
      "<p>Lương cơ bản 7tr, thu nhập từ 8tr đến 10tr cộng hỗ trợ 500.000đ. Gọi +84 912.345.678, email hr@congty.vn.</p>";

    const warnings = factCheckVariant(source, equivalentVariant);
    expect(warnings).toEqual([]);
  });

  it("flags changed salary amounts (8-10 triệu -> 9-12 triệu or 8tr -> 9tr)", () => {
    const source = "<p>Lương 8-10 triệu + thưởng 500k.</p>";
    const changedSalary = "<p>Lương 9-12 triệu + thưởng 500k.</p>";

    const warnings = factCheckVariant(source, changedSalary);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings.some((w) => w.includes("mức tiền/lương"))).toBe(true);
  });

  it("flags changed or missing phone numbers", () => {
    const source = "<p>Ứng tuyển gọi 0912 345 678 ngay hôm nay.</p>";
    const changedPhone = "<p>Ứng tuyển gọi 0912 345 679 ngay hôm nay.</p>";

    const warnings = factCheckVariant(source, changedPhone);
    expect(warnings.some((w) => w.includes("số điện thoại"))).toBe(true);
    expect(warnings.some((w) => w.includes("0912345678"))).toBe(true);
    expect(warnings.some((w) => w.includes("0912345679"))).toBe(true);
  });

  it("flags changed emails, URLs, and standalone numbers", () => {
    const source =
      "<p>Tuyển 5 bạn, gửi CV về tuyendung@abc.vn hoặc https://abc.vn/apply.</p>";
    const mutated =
      "<p>Tuyển 10 bạn, gửi CV về hr@xyz.vn hoặc https://abc.vn/other.</p>";

    const warnings = factCheckVariant(source, mutated);
    expect(warnings.some((w) => w.includes("email"))).toBe(true);
    expect(warnings.some((w) => w.includes("URL"))).toBe(true);
    expect(warnings.some((w) => w.includes("con số"))).toBe(true);
  });

  it("supports Vietnamese shorthand million like 8tr5 and word replacements", () => {
    const facts = extractFacts("Lương 8tr5, phụ cấp 500 nghìn");
    expect(facts.money).toEqual(["vnd:500000", "vnd:8500000"]);

    const warnings = factCheckVariant(
      "<p>Thu nhập 8 triệu + thưởng 500k</p>",
      "<p>T.h.u N.h.ậ.p 8 t.r.i.ệ.u + T.h.ư.ở.n.g 500k</p>",
      [
        { originalWord: "Thu nhập", replacementWord: "T.h.u N.h.ậ.p" },
        { originalWord: "Thưởng", replacementWord: "T.h.ư.ở.n.g" },
        { originalWord: "triệu", replacementWord: "t.r.i.ệ.u" },
      ],
    );
    expect(warnings).toEqual([]);
  });

  it("warns when two variants are over 90% similar", () => {
    const source =
      "<p>Tuyển gấp nhân viên kinh doanh tại Quận 1, lương 10 triệu, liên hệ 0912345678.</p>";
    const v1 =
      "<p>Tuyển nhanh nhân viên kinh doanh tại Quận 1, lương 10 triệu, liên hệ 0912345678.</p>";
    const v2 =
      "<p>Tuyển nhanh nhân viên kinh doanh tại Quận 1, lương 10 triệu, liên hệ 0912345678!</p>";

    expect(computeTextSimilarity(v1, v2)).toBeGreaterThan(0.9);

    const evaluated = evaluatePartVariants(source, [
      { id: "orig", text: source, isOriginal: true },
      { id: "v1", text: v1, isOriginal: false },
      { id: "v2", text: v2, isOriginal: false },
    ]);

    expect(evaluated.get("v1")?.some((w) => w.includes("90%"))).toBe(true);
    expect(evaluated.get("v2")?.some((w) => w.includes("90%"))).toBe(true);
  });
});
