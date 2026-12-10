import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect } from "react";
import { sanitizeEditorHtml } from "../../core/ai/htmlSanitizer";
import { vi } from "../../i18n/vi";

interface RichTextEditorProps {
  id: string;
  label: string;
  hint: string;
  value: string;
  onChange: (html: string) => void;
}

export function RichTextEditor({
  id,
  label,
  hint,
  value,
  onChange,
}: RichTextEditorProps) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2] },
        blockquote: false,
        code: false,
        codeBlock: false,
        strike: false,
        orderedList: false,
        horizontalRule: false,
      }),
    ],
    content: sanitizeEditorHtml(value),
    editorProps: {
      attributes: {
        id,
        class: "rte-content",
        "aria-label": label,
        "aria-describedby": `${id}-hint`,
      },
    },
    onUpdate: ({ editor: instance }) => {
      onChange(sanitizeEditorHtml(instance.getHTML()));
    },
  });

  useEffect(() => {
    if (!editor) return;
    const sanitizedIncoming = sanitizeEditorHtml(value);
    const current = sanitizeEditorHtml(editor.getHTML());
    if (sanitizedIncoming !== current) {
      editor.commands.setContent(sanitizedIncoming, { emitUpdate: false });
    }
  }, [editor, value]);

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="rte-shell">
        <div
          className="rte-toolbar"
          role="toolbar"
          aria-label={vi.compose.toolbar.ariaLabel}
        >
          <button
            type="button"
            className={`rte-btn ${editor?.isActive("heading", { level: 1 }) ? "rte-btn-active" : ""}`}
            aria-pressed={editor?.isActive("heading", { level: 1 }) ?? false}
            onClick={() =>
              editor?.chain().focus().toggleHeading({ level: 1 }).run()
            }
          >
            {vi.compose.toolbar.h1}
          </button>
          <button
            type="button"
            className={`rte-btn ${editor?.isActive("heading", { level: 2 }) ? "rte-btn-active" : ""}`}
            aria-pressed={editor?.isActive("heading", { level: 2 }) ?? false}
            onClick={() =>
              editor?.chain().focus().toggleHeading({ level: 2 }).run()
            }
          >
            {vi.compose.toolbar.h2}
          </button>
          <button
            type="button"
            className={`rte-btn ${editor?.isActive("bold") ? "rte-btn-active" : ""}`}
            aria-pressed={editor?.isActive("bold") ?? false}
            onClick={() => editor?.chain().focus().toggleBold().run()}
          >
            {vi.compose.toolbar.bold}
          </button>
          <button
            type="button"
            className={`rte-btn ${editor?.isActive("italic") ? "rte-btn-active" : ""}`}
            aria-pressed={editor?.isActive("italic") ?? false}
            onClick={() => editor?.chain().focus().toggleItalic().run()}
          >
            {vi.compose.toolbar.italic}
          </button>
          <button
            type="button"
            className={`rte-btn ${editor?.isActive("bulletList") ? "rte-btn-active" : ""}`}
            aria-pressed={editor?.isActive("bulletList") ?? false}
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
          >
            {vi.compose.toolbar.bulletList}
          </button>
        </div>

        <EditorContent editor={editor} />
      </div>
      <span id={`${id}-hint`} className="hint">
        {hint}
      </span>
    </div>
  );
}
