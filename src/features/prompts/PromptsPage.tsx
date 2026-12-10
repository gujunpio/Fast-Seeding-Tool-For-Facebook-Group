import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import {
  LOCKED_PROMPT_RULES,
  validatePromptTemplate,
} from "../../core/ai/promptBuilder";
import { vi } from "../../i18n/vi";
import type { WordReplacement } from "../../shared/types";
import { WordReplacementLibraryCard } from "./WordReplacementLibraryCard";

type BannerState = { tone: "success" | "error"; text: string } | null;

export function PromptsPage() {
  const [content, setContent] = useState("");
  const [wordReplacements, setWordReplacements] = useState<WordReplacement[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<BannerState>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([api.getPrompt(), api.listWordReplacements()])
      .then(([promptData, words]) => {
        if (!mounted) return;
        setContent(promptData.content);
        setWordReplacements(words);
      })
      .catch((err) => {
        if (mounted) {
          setBanner({
            tone: "error",
            text: err instanceof Error ? err.message : String(err),
          });
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const validation = validatePromptTemplate(content);

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setBanner(null);
    if (!validation.valid) {
      setBanner({
        tone: "error",
        text: `Thiếu biến bắt buộc: ${validation.missingPlaceholders.join(", ")}.`,
      });
      return;
    }

    setBusy(true);
    try {
      const saved = await api.savePrompt(content);
      setContent(saved.content);
      setBanner({ tone: "success", text: vi.prompts.statusSaved });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResetDefault = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.resetPrompt();
      setContent(res.content);
      setBanner({ tone: "success", text: vi.prompts.statusReset });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="page">
        <p className="muted">{vi.app.loading}</p>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-header">
        <h1>{vi.prompts.title}</h1>
        <p className="muted">{vi.prompts.description}</p>
      </header>

      <section className="card">
        <form className="stack" onSubmit={handleSave} noValidate>
          <div className="field">
            <label htmlFor="admin-prompt-textarea">
              {vi.prompts.editorTitle}
            </label>
            <textarea
              id="admin-prompt-textarea"
              rows={10}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              aria-describedby="admin-prompt-hint"
            />
            <span id="admin-prompt-hint" className="hint">
              {vi.prompts.placeholdersHint}
            </span>
          </div>

          <div className="field">
            <span className="field-label">{vi.prompts.lockedRulesLabel}</span>
            <pre className="code-preview locked-rules-box">
              {LOCKED_PROMPT_RULES}
            </pre>
          </div>

          <div className="button-row">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !validation.valid}
            >
              {vi.prompts.saveButton}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void handleResetDefault()}
            >
              {vi.prompts.resetDefaultButton}
            </button>
          </div>

          {banner && (
            <div
              className={`status-banner status-${banner.tone}`}
              role={banner.tone === "error" ? "alert" : "status"}
              aria-live="polite"
            >
              {banner.text}
            </div>
          )}
        </form>
      </section>

      <WordReplacementLibraryCard
        items={wordReplacements}
        onChange={setWordReplacements}
      />
    </div>
  );
}
