import type { CreativityLevel, VariantPart } from "../../shared/types";
import type { WordReplacementRule } from "./wordReplacements";

export const PART_FORMAT_RULES: Record<VariantPart, string> = {
  hook: "CHỈ viết đúng 1–2 dòng tiêu đề mở đầu ngắn gọn và đặt trọn trong thẻ <h1><strong>...</strong></h1>. TUYỆT ĐỐI KHÔNG viết danh sách gạch đầu dòng (<ul>/<li>), KHÔNG thêm nội dung chi tiết quyền lợi, KHÔNG thêm câu liên hệ hay số điện thoại.",
  body: "CHỈ viết phần nội dung chi tiết bằng danh sách gạch đầu dòng (<ul><li>...</li></ul>) và tự động in đậm (<strong>...</strong>) mọi số tiền, mức lương, thưởng, phụ cấp. TUYỆT ĐỐI KHÔNG tự thêm tiêu đề <h1>/<h2> và KHÔNG tự thêm câu kêu gọi hành động hay số điện thoại.",
  cta: "CHỈ viết phần kêu gọi hành động / thông tin liên hệ dạng đoạn văn ngắn (<p>...</p>) và tự động in đậm (<strong>...</strong>) mọi số điện thoại có trong bản gốc. TUYỆT ĐỐI KHÔNG tự thêm tiêu đề <h1>/<h2> hay danh sách gạch đầu dòng.",
};

export const DEFAULT_PROMPT_CONTENT = `Bạn là biên tập viên tin tuyển dụng tiếng Việt.
Viết {n} biến thể CHỈ cho phần "{part}", mức sáng tạo: {level_rule}.
Yêu cầu định dạng riêng cho phần này: {part_rule}
Nội dung gốc của phần "{part}": {text}`;

export const LOCKED_PROMPT_RULES = `- CHỈ viết lại đúng phần nội dung được cung cấp; tuyệt đối KHÔNG tự thêm tiêu đề, danh sách quyền lợi hay số điện thoại của các phần khác.
- Giữ nguyên mọi con số, mức lương, thưởng, địa điểm, thời gian, SĐT, link, tên công ty.
- Không thêm quyền lợi hoặc lời hứa không có trong bản gốc.
- Không giật tít sai sự thật, không yêu cầu like/share để xem thông tin.
- Chỉ dùng các thẻ HTML hợp lệ: <h1>, <h2>, <p>, <br>, <strong>, <em>, <ul>, <li> (không dùng <h3> hay Markdown **).
- Chỉ trả về JSON: {"variants": ["..."]}`;

export const REQUIRED_PLACEHOLDERS = ["{n}", "{text}"] as const;
export const OPTIONAL_PLACEHOLDERS = [
  "{part}",
  "{level_rule}",
  "{part_rule}",
] as const;

export const CREATIVITY_LEVEL_RULES: Record<CreativityLevel, string> = {
  light: "Nhẹ (đảo trật tự từ, dùng từ đồng nghĩa, giữ nguyên cấu trúc)",
  medium: "Trung bình (viết lại câu tự nhiên hơn, sắp xếp lại thứ tự quyền lợi)",
  high: "Cao (thay đổi góc tiếp cận: thu nhập, sự ổn định, địa điểm, lộ trình phát triển)",
};

export const PART_LABELS_VI: Record<VariantPart, string> = {
  hook: "Mở đầu (Hook)",
  body: "Nội dung (Body)",
  cta: "Kêu gọi hành động (CTA)",
};

export interface PromptValidationResult {
  valid: boolean;
  missingPlaceholders: string[];
}

export function validatePromptTemplate(content: string): PromptValidationResult {
  const missingPlaceholders = REQUIRED_PLACEHOLDERS.filter(
    (placeholder) => !content.includes(placeholder),
  );
  return {
    valid: missingPlaceholders.length === 0,
    missingPlaceholders,
  };
}

export const AUTO_EMOJI_PROMPT_RULE =
  "- TỰ ĐỘNG THÊM ICON (EMOJI): Thêm 1 icon emoji phù hợp ngữ cảnh ở đầu tiêu đề hoặc đầu mỗi dòng / mỗi ý gạch đầu dòng để bài viết sinh động, nổi bật hơn (không chèn quá nhiều icon trên cùng một dòng).";

export interface BuildPromptInput {
  template: string;
  count: number;
  part: VariantPart;
  level: CreativityLevel;
  text: string;
  includeEmoji?: boolean;
  /** Kept for API compatibility; replacements are applied deterministically post-AI, not inside the prompt. */
  wordReplacements?: ReadonlyArray<WordReplacementRule>;
}

/**
 * Renders the user prompt template with dynamic placeholders (including part-specific
 * formatting rules via {part_rule} so Hook/Body/CTA never bleed into each other)
 * and appends locked compliance rules (plus optional emoji instruction).
 */
export function buildFinalPrompt(input: BuildPromptInput): string {
  const rendered = input.template
    .replaceAll("{n}", () => String(input.count))
    .replaceAll("{part}", () => PART_LABELS_VI[input.part])
    .replaceAll("{level_rule}", () => CREATIVITY_LEVEL_RULES[input.level])
    .replaceAll("{part_rule}", () => PART_FORMAT_RULES[input.part])
    .replaceAll("{text}", () => input.text);

  const rulesBlock = input.includeEmoji
    ? `${AUTO_EMOJI_PROMPT_RULE}\n${LOCKED_PROMPT_RULES}`
    : LOCKED_PROMPT_RULES;

  return `${rendered.trim()}\n\nQuy tắc bắt buộc:\n${rulesBlock}`;
}

export function buildPromptPreview(template: string): string {
  return buildFinalPrompt({
    template,
    count: 3,
    part: "body",
    level: "medium",
    text: "<p><strong>Thu nhập:</strong> 10 - 15 triệu + thưởng nóng. Làm việc tại Quận 1, TP.HCM.</p>",
  });
}
