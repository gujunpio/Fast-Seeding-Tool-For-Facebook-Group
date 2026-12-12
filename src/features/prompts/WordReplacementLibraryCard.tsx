import { useState, type FormEvent } from "react";
import { api } from "../../api/client";
import { autoDotWord } from "../../core/ai/wordReplacements";
import { vi } from "../../i18n/vi";
import type { WordReplacement } from "../../shared/types";

interface WordReplacementLibraryCardProps {
  items: WordReplacement[];
  onChange: (nextItems: WordReplacement[]) => void;
}

type BannerState = { tone: "success" | "error"; text: string } | null;

export function WordReplacementLibraryCard({
  items,
  onChange,
}: WordReplacementLibraryCardProps) {
  const [newOriginal, setNewOriginal] = useState("");
  const [newReplacement, setNewReplacement] = useState("");
  const [drafts, setDrafts] = useState<
    Record<string, { originalWord: string; replacementWord: string }>
  >({});
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<BannerState>(null);

  const getDraft = (item: WordReplacement) =>
    drafts[item.id] ?? {
      originalWord: item.originalWord,
      replacementWord: item.replacementWord,
    };

  const setDraftField = (
    item: WordReplacement,
    field: "originalWord" | "replacementWord",
    value: string,
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [item.id]: {
        ...getDraft(item),
        [field]: value,
      },
    }));
  };

  const handleAutoDotNew = () => {
    const source = newOriginal.trim() || newReplacement.trim();
    if (!source) return;
    setNewReplacement(autoDotWord(source));
  };

  const handleAutoDotRow = (item: WordReplacement) => {
    const draft = getDraft(item);
    const source = draft.originalWord.trim() || draft.replacementWord.trim();
    if (!source) return;
    setDraftField(item, "replacementWord", autoDotWord(source));
  };

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!newOriginal.trim() || !newReplacement.trim()) return;
    setBusy(true);
    setBanner(null);
    try {
      const created = await api.createWordReplacement(
        newOriginal,
        newReplacement,
      );
      onChange([...items, created]);
      setNewOriginal("");
      setNewReplacement("");
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRow = async (
    item: WordReplacement,
    enabledOverride?: boolean,
  ) => {
    const draft = getDraft(item);
    if (!draft.originalWord.trim() || !draft.replacementWord.trim()) return;
    setBusy(true);
    setBanner(null);
    try {
      const updated = await api.updateWordReplacement(item.id, {
        originalWord: draft.originalWord,
        replacementWord: draft.replacementWord,
        enabled: enabledOverride ?? item.enabled,
      });
      onChange(items.map((r) => (r.id === updated.id ? updated : r)));
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    setBanner(null);
    try {
      await api.deleteWordReplacement(id);
      onChange(items.filter((r) => r.id !== id));
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="word-lib-heading">
      <div className="card-header">
        <h2 id="word-lib-heading">{vi.prompts.wordLibraryTitle}</h2>
        <p className="muted">{vi.prompts.wordLibraryDesc}</p>
      </div>

      <form className="word-grid-form" onSubmit={handleAdd} noValidate>
        <div className="word-grid-header" aria-hidden="true">
          <span>{vi.prompts.originalCol}</span>
          <span>{vi.prompts.replacementCol}</span>
          <span>{vi.prompts.actionsCol}</span>
        </div>

        <div className="word-grid-row">
          <input
            type="text"
            aria-label={vi.prompts.originalCol}
            value={newOriginal}
            onChange={(e) => setNewOriginal(e.target.value)}
            placeholder={vi.prompts.originalPlaceholder}
          />
          <div className="word-replacement-input-group">
            <input
              type="text"
              aria-label={vi.prompts.replacementCol}
              value={newReplacement}
              onChange={(e) => setNewReplacement(e.target.value)}
              placeholder={vi.prompts.replacementPlaceholder}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title={vi.prompts.autoDotTitle}
              disabled={busy || (!newOriginal.trim() && !newReplacement.trim())}
              onClick={handleAutoDotNew}
            >
              {vi.prompts.autoDotButton}
            </button>
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || !newOriginal.trim() || !newReplacement.trim()}
          >
            {vi.prompts.addWordButton}
          </button>
        </div>
      </form>

      {items.length === 0 ? (
        <p className="muted">{vi.prompts.emptyWords}</p>
      ) : (
        <div className="word-grid-list">
          {items.map((item) => {
            const draft = getDraft(item);
            const dirty =
              draft.originalWord !== item.originalWord ||
              draft.replacementWord !== item.replacementWord;
            return (
              <div
                key={item.id}
                className={`word-grid-row ${!item.enabled ? "word-grid-row-disabled" : ""}`}
              >
                <input
                  type="text"
                  aria-label={vi.prompts.originalCol}
                  value={draft.originalWord}
                  onChange={(e) =>
                    setDraftField(item, "originalWord", e.target.value)
                  }
                />
                <div className="word-replacement-input-group">
                  <input
                    type="text"
                    aria-label={vi.prompts.replacementCol}
                    value={draft.replacementWord}
                    onChange={(e) =>
                      setDraftField(item, "replacementWord", e.target.value)
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    title={vi.prompts.autoDotTitle}
                    disabled={busy}
                    onClick={() => handleAutoDotRow(item)}
                  >
                    {vi.prompts.autoDotShortButton}
                  </button>
                </div>
                <div className="word-row-actions">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    disabled={busy}
                    onChange={(e) => void handleSaveRow(item, e.target.checked)}
                  />
                  {dirty && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busy}
                      onClick={() => void handleSaveRow(item)}
                    >
                      {vi.prompts.saveWordButton}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={busy}
                    onClick={() => void handleDelete(item.id)}
                  >
                    {vi.prompts.deleteWordButton}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {banner && (
        <div className={`status-banner status-${banner.tone}`} role="alert">
          {banner.text}
        </div>
      )}
    </section>
  );
}
