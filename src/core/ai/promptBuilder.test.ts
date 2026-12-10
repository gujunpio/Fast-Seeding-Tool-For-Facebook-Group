import { describe, expect, it } from "vitest";
import {
  buildFinalPrompt,
  buildPromptPreview,
  DEFAULT_PROMPT_CONTENT,
  LOCKED_PROMPT_RULES,
  validatePromptTemplate,
} from "./promptBuilder";

describe("promptBuilder", () => {
  it("validates required placeholders {n} and {text}", () => {
    expect(validatePromptTemplate(DEFAULT_PROMPT_CONTENT)).toEqual({
      valid: true,
      missingPlaceholders: [],
    });

    expect(validatePromptTemplate("Viết biến thể cho {text}")).toEqual({
      valid: false,
      missingPlaceholders: ["{n}"],
    });

    expect(validatePromptTemplate("Viết {n} biến thể")).toEqual({
      valid: false,
      missingPlaceholders: ["{text}"],
    });

    expect(validatePromptTemplate("Không có placeholder")).toEqual({
      valid: false,
      missingPlaceholders: ["{n}", "{text}"],
    });
  });

  it("isolates formatting rules strictly to the requested part so Hook, Body, and CTA never overlap", () => {
    const hookPrompt = buildFinalPrompt({
      template: DEFAULT_PROMPT_CONTENT,
      count: 3,
      part: "hook",
      level: "medium",
      text: "<p>Tuyển công nhân KCN Đại An</p>",
    });
    expect(hookPrompt).toContain("<h1><strong>");
    expect(hookPrompt).toContain("TUYỆT ĐỐI KHÔNG viết danh sách gạch đầu dòng");

    const bodyPrompt = buildFinalPrompt({
      template: DEFAULT_PROMPT_CONTENT,
      count: 4,
      part: "body",
      level: "high",
      text: "<p><strong>Lương $500</strong> + thưởng</p>",
      wordReplacements: [
        { originalWord: "Thưởng", replacementWord: "T.h.ư.ở.n.g" },
      ],
    });
    expect(bodyPrompt).toContain("Viết 4 biến thể");
    expect(bodyPrompt).toContain('phần "Nội dung (Body)"');
    expect(bodyPrompt).toContain("<ul><li>");
    expect(bodyPrompt).toContain("TUYỆT ĐỐI KHÔNG tự thêm tiêu đề");
    expect(bodyPrompt).toContain(LOCKED_PROMPT_RULES);
    // Word replacements run deterministically AFTER AI generation, never in prompt
    expect(bodyPrompt).not.toContain("T.h.ư.ở.n.g");

    const ctaPrompt = buildFinalPrompt({
      template: DEFAULT_PROMPT_CONTENT,
      count: 2,
      part: "cta",
      level: "light",
      text: "<p>Liên hệ 0912 345 678</p>",
    });
    expect(ctaPrompt).toContain("mọi số điện thoại");
    expect(ctaPrompt).toContain("TUYỆT ĐỐI KHÔNG tự thêm tiêu đề");
    expect(ctaPrompt).not.toContain("TỰ ĐỘNG THÊM ICON");

    const emojiPrompt = buildFinalPrompt({
      template: DEFAULT_PROMPT_CONTENT,
      count: 2,
      part: "body",
      level: "medium",
      text: "<p>Lương 12 triệu</p>",
      includeEmoji: true,
    });
    expect(emojiPrompt).toContain("TỰ ĐỘNG THÊM ICON (EMOJI)");
  });

  it("produces a preview with sample values and locked rules", () => {
    const preview = buildPromptPreview(DEFAULT_PROMPT_CONTENT);
    expect(preview).toContain("3");
    expect(preview).toContain("10 - 15 triệu");
    expect(preview).toContain(LOCKED_PROMPT_RULES);
  });
});
