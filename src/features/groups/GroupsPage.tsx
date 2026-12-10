import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import { vi } from "../../i18n/vi";
import type { SimpleGroup } from "../../shared/types";

type BannerState = { tone: "success" | "error"; text: string } | null;

export function GroupsPage() {
  const [groups, setGroups] = useState<SimpleGroup[]>([]);
  const [pasteText, setPasteText] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<BannerState>(null);

  const reload = async () => {
    const list = await api.listGroups();
    setGroups(list);
  };

  useEffect(() => {
    let mounted = true;
    api
      .listGroups()
      .then((list) => {
        if (mounted) setGroups(list);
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

  const handlePasteSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!pasteText.trim()) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.importGroupLinks(pasteText);
      await reload();
      setPasteText("");
      setBanner({
        tone: "success",
        text: vi.groups.statusImported(
          res.inserted,
          res.duplicates,
          res.invalidCount,
        ),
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

  const handleDeleteOne = async (id: string) => {
    await api.deleteGroup(id);
    setGroups((prev) => prev.filter((g) => g.id !== id));
  };

  const handleClearAll = async () => {
    if (!window.confirm(vi.groups.confirmClearAll)) return;
    setBusy(true);
    try {
      await api.clearAllGroups();
      setGroups([]);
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
        <h1>{vi.groups.title}</h1>
        <p className="muted">{vi.groups.description}</p>
      </header>

      <section className="card">
        <form className="stack" onSubmit={handlePasteSubmit} noValidate>
          <div className="field">
            <label htmlFor="groups-paste-box">{vi.groups.pasteLabel}</label>
            <textarea
              id="groups-paste-box"
              rows={8}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={vi.groups.pastePlaceholder}
              aria-describedby="groups-paste-hint"
            />
            <span id="groups-paste-hint" className="hint">
              {vi.groups.pasteHint}
            </span>
          </div>

          <div className="button-row">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !pasteText.trim()}
            >
              {vi.groups.importButton}
            </button>
          </div>
        </form>

        {banner && (
          <div
            className={`status-banner status-${banner.tone}`}
            role={banner.tone === "error" ? "alert" : "status"}
            aria-live="polite"
          >
            {banner.text}
          </div>
        )}
      </section>

      <section className="card">
        <div className="section-toolbar">
          <h2>{vi.groups.listTitle(groups.length)}</h2>
          {groups.length > 0 && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={busy}
              onClick={() => void handleClearAll()}
            >
              {vi.groups.clearAllButton}
            </button>
          )}
        </div>

        {groups.length === 0 ? (
          <p className="muted">{vi.groups.emptyList}</p>
        ) : (
          <div className="simple-group-list">
            {groups.map((group, idx) => (
              <div key={group.id} className="simple-group-row">
                <div className="simple-group-info">
                  <span className="group-index">#{idx + 1}</span>
                  <a
                    href={group.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group-link-anchor"
                  >
                    {group.url}
                  </a>
                </div>
                <div className="button-row">
                  <a
                    href={group.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-sm link-btn"
                  >
                    {vi.groups.openLinkButton}
                  </a>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleDeleteOne(group.id)}
                  >
                    {vi.groups.deleteRowButton}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
