import { describe, expect, it } from "vitest";
import {
  hasFormattingMarkup,
  htmlToClipboardHtml,
  htmlToPlainText,
  isRichTextEmpty,
  sanitizeEditorHtml,
} from "./htmlSanitizer";

describe("htmlSanitizer", () => {
  it("preserves allowed tags and unwraps Tiptap <p> inside <li>", () => {
    const input =
      '<h1 class="x">Tuyển gấp</h1><h2 style="color:red">Quyền lợi</h2><ul><li><p><strong onclick="alert(1)">Lương 12tr</strong></p></li><li><p><em>Đào tạo</em></p></li></ul><p>Gọi ngay<br/>0912345678</p>';
    const clean = sanitizeEditorHtml(input);
    expect(clean).toBe(
      "<h1>Tuyển gấp</h1><h2>Quyền lợi</h2><ul><li><strong>Lương 12tr</strong></li><li><em>Đào tạo</em></li></ul><p>Gọi ngay<br>0912345678</p>",
    );
  });

  it("downgrades H3-H6 to paragraphs and strips scripts", () => {
    const input =
      "<h3>Không cho H3</h3><script>alert('xss')</script><p><b>Đậm</b> và <i>nghiêng</i></p>";
    const clean = sanitizeEditorHtml(input);
    expect(clean).not.toContain("<h3>");
    expect(clean).not.toContain("<script>");
    expect(clean).toBe(
      "<p>Không cho H3</p><p><strong>Đậm</strong> và <em>nghiêng</em></p>",
    );
  });

  it("produces tight single-line breaks without annoying extra blank lines", () => {
    const html =
      "<h1>Tuyển nhân viên</h1><h2>Quyền lợi</h2><p>Dòng 1</p><p>Dòng 2</p><ul><li><strong>Lương 10tr</strong></li><li>Thưởng nóng</li></ul><p>Liên hệ 0912 345 678</p>";

    expect(htmlToPlainText(html)).toBe(
      "TUYỂN NHÂN VIÊN\nQUYỀN LỢI\nDòng 1\nDòng 2\n• Lương 10tr\n• Thưởng nóng\nLiên hệ 0912 345 678",
    );

    const clipHtml = htmlToClipboardHtml(html);
    expect(clipHtml).toContain("<h1>Tuyển nhân viên</h1>");
    expect(clipHtml).toContain("<h2>Quyền lợi</h2>");
    expect(clipHtml).toContain("<strong>Lương 10tr</strong>");
    expect(clipHtml).toContain("Dòng 1<br>Dòng 2");
  });

  it("detects formatting markup and empty rich text", () => {
    expect(hasFormattingMarkup("<p>Văn bản thường</p>")).toBe(false);
    expect(hasFormattingMarkup("<p><strong>In đậm</strong></p>")).toBe(true);
    expect(isRichTextEmpty("<p><br></p>")).toBe(true);
    expect(isRichTextEmpty("<p>Xin chào</p>")).toBe(false);
  });
});
