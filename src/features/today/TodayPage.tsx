import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, copyRichPostToClipboard } from "../../api/client";
import {
  addLocalMediaFiles,
  copyImageBlobToClipboard,
  deleteLocalMedia,
  listLocalMedia,
  markLocalMediaUsed,
  type LocalMediaAsset,
} from "../../api/localMediaStore";
import { sanitizeEditorHtml } from "../../core/ai/htmlSanitizer";
import {
  composeFinalHtml,
  generateRotatedVersions,
} from "../../core/combine/combiner";
import { vi } from "../../i18n/vi";
import type {
  Campaign,
  PublicConfig,
  SimpleGroup,
  Variant,
} from "../../shared/types";

interface TodayPageProps {
  publicConfig: PublicConfig | null;
  activeCampaignId: string;
  onSelectCampaignId: (id: string) => void;
}

type GroupStepStatus = "waiting" | "done" | "skipped";
type BannerState = { tone: "success" | "error"; text: string } | null;

function shouldIgnoreShortcut(
  target: HTMLElement | null,
  isComposing: boolean,
): boolean {
  if (isComposing || !target) return isComposing;
  const tag = target.tagName?.toUpperCase();
  if (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "BUTTON" ||
    tag === "A"
  ) {
    return true;
  }
  return Boolean(
    target.isContentEditable ||
      target.closest?.("[contenteditable='true']") ||
      target.closest?.("dialog[open]"),
  );
}

const SIDE_WINDOW_PREF_KEY = "rpa_side_window_mode";

function readSideWindowPref(): boolean {
  const saved = localStorage.getItem(SIDE_WINDOW_PREF_KEY);
  return saved === null ? true : saved === "true";
}

/**
 * Opens a Facebook group URL either in a dedicated side-by-side popup window
 * positioned on the opposite half of the monitor from this WebApp window
 * (reusing the same named window target when the browser permits), or in a standard new tab.
 */
function openFacebookGroupWindow(url: string, sideBySide: boolean): void {
  if (!sideBySide) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }

  const availW = window.screen.availWidth || 1280;
  const availH = window.screen.availHeight || 800;
  const availLeft = (window.screen as Screen & { availLeft?: number }).availLeft ?? 0;
  const availTop = (window.screen as Screen & { availTop?: number }).availTop ?? 0;

  const width = Math.max(540, Math.floor(availW / 2));
  const height = Math.max(600, availH);

  // Place Facebook on the opposite side of the screen from the WebApp
  const appCenterX = window.screenX + window.outerWidth / 2;
  const screenMidX = availLeft + availW / 2;
  const left = appCenterX > screenMidX ? availLeft : availLeft + availW - width;

  const features = [
    "popup=yes",
    `width=${width}`,
    `height=${height}`,
    `left=${Math.round(left)}`,
    `top=${Math.round(availTop)}`,
    "resizable=yes",
    "scrollbars=yes",
  ].join(",");

  const win = window.open(url, "rpa_fb_posting_window", features);
  if (win) {
    try {
      win.focus();
    } catch {
      // ignore cross-origin focus restriction
    }
  }
}

interface LocalMediaView extends LocalMediaAsset {
  previewUrl: string;
}

export function TodayPage({
  publicConfig,
  activeCampaignId,
  onSelectCampaignId,
}: TodayPageProps) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [groups, setGroups] = useState<SimpleGroup[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [mediaList, setMediaList] = useState<LocalMediaView[]>([]);
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [useSideWindow, setUseSideWindow] = useState<boolean>(readSideWindowPref);
  const objectUrlsRef = useRef<string[]>([]);

  const replaceMediaWithObjectUrls = useCallback((items: LocalMediaAsset[]) => {
    for (const oldUrl of objectUrlsRef.current) {
      URL.revokeObjectURL(oldUrl);
    }
    const nextUrls: string[] = [];
    const views: LocalMediaView[] = items.map((item) => {
      const previewUrl = URL.createObjectURL(item.blob);
      nextUrls.push(previewUrl);
      return { ...item, previewUrl };
    });
    objectUrlsRef.current = nextUrls;
    setMediaList(views);
  }, []);

  useEffect(() => {
    return () => {
      for (const oldUrl of objectUrlsRef.current) {
        URL.revokeObjectURL(oldUrl);
      }
      objectUrlsRef.current = [];
    };
  }, []);

  // Unlimited by default (empty string = unlimited); user decides freely!
  const [limitInput, setLimitInput] = useState<string>(
    publicConfig?.dailyLimit ? String(publicConfig.dailyLimit) : "",
  );
  const [stepStatuses, setStepStatuses] = useState<
    Record<string, GroupStepStatus>
  >({});
  const [currentIndex, setCurrentIndex] = useState(0);

  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<BannerState>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadCampaignResources = useCallback(
    async (campaignId: string) => {
      if (!campaignId) return;
      const [loadedVariants, loadedMedia] = await Promise.all([
        api.listVariants(campaignId),
        listLocalMedia(campaignId),
      ]);
      setVariants(loadedVariants);
      replaceMediaWithObjectUrls(loadedMedia);
      setSelectedMediaId((prev) =>
        prev && loadedMedia.some((m) => m.id === prev)
          ? prev
          : (loadedMedia[0]?.id ?? null),
      );
    },
    [replaceMediaWithObjectUrls],
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [loadedCampaigns, loadedGroups] = await Promise.all([
          api.listCampaigns(),
          api.listGroups(),
        ]);
        if (!mounted) return;
        setCampaigns(loadedCampaigns);
        setGroups(loadedGroups);
        const targetId =
          loadedCampaigns.find((c) => c.id === activeCampaignId)?.id ??
          loadedCampaigns[0]?.id ??
          "";
        if (targetId) {
          onSelectCampaignId(targetId);
          await loadCampaignResources(targetId);
        }
      } catch (err) {
        if (mounted) {
          setBanner({
            tone: "error",
            text: err instanceof Error ? err.message : String(err),
          });
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const activeCampaign = useMemo(
    () => campaigns.find((c) => c.id === activeCampaignId) ?? null,
    [campaigns, activeCampaignId],
  );

  // Build rotated combinations from approved variants (fallback to campaign draft text if variants not generated yet)
  const combinations = useMemo(() => {
    const hooks = variants.filter((v) => v.part === "hook" && v.approved);
    const bodies = variants.filter((v) => v.part === "body" && v.approved);
    const ctas = variants.filter((v) => v.part === "cta" && v.approved);
    const rotated = generateRotatedVersions(hooks, bodies, ctas);
    if (rotated.length > 0) {
      return rotated.map((r) => r.finalText);
    }
    if (activeCampaign) {
      const fallback = composeFinalHtml(
        activeCampaign.hook,
        activeCampaign.body,
        activeCampaign.cta,
      );
      return fallback ? [fallback] : [];
    }
    return [];
  }, [variants, activeCampaign]);

  const visibleGroups = useMemo(() => {
    const parsed = Number.parseInt(limitInput.trim(), 10);
    if (!Number.isNaN(parsed) && parsed > 0) {
      return groups.slice(0, parsed);
    }
    return groups; // Unlimited!
  }, [groups, limitInput]);

  const safeIndex =
    visibleGroups.length === 0
      ? 0
      : Math.min(currentIndex, visibleGroups.length - 1);
  const currentGroup = visibleGroups[safeIndex] ?? null;
  const currentComboIndex =
    combinations.length > 0 ? safeIndex % combinations.length : 0;
  const currentHtml = combinations[currentComboIndex] ?? "";

  const doneCount = useMemo(
    () =>
      visibleGroups.filter((g) => {
        const s = stepStatuses[g.id];
        return s === "done" || s === "skipped";
      }).length,
    [visibleGroups, stepStatuses],
  );

  const handleCopyCurrent = useCallback(async () => {
    if (!currentHtml) return;
    try {
      await copyRichPostToClipboard(currentHtml);
      setBanner({ tone: "success", text: vi.today.statusCopied });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  }, [currentHtml]);

  const handleOpenGroup = useCallback(
    (url: string) => {
      openFacebookGroupWindow(url, useSideWindow);
    },
    [useSideWindow],
  );

  const advanceToNextWaiting = useCallback(
    async (markAs: "done" | "skipped") => {
      if (!currentGroup) return;
      const nextStatuses: Record<string, GroupStepStatus> = {
        ...stepStatuses,
        [currentGroup.id]: markAs,
      };
      setStepStatuses(nextStatuses);

      if (markAs === "done" && selectedMediaId) {
        void markLocalMediaUsed(selectedMediaId).then(() =>
          loadCampaignResources(activeCampaignId),
        );
      }

      // Find next waiting group
      let nextIdx = -1;
      for (let i = safeIndex + 1; i < visibleGroups.length; i += 1) {
        const g = visibleGroups[i]!;
        if (!nextStatuses[g.id] || nextStatuses[g.id] === "waiting") {
          nextIdx = i;
          break;
        }
      }
      if (nextIdx === -1) {
        for (let i = 0; i < safeIndex; i += 1) {
          const g = visibleGroups[i]!;
          if (!nextStatuses[g.id] || nextStatuses[g.id] === "waiting") {
            nextIdx = i;
            break;
          }
        }
      }

      if (nextIdx === -1) {
        setBanner({ tone: "success", text: vi.today.statusAllFinished });
        return;
      }

      setCurrentIndex(nextIdx);
      const nextGroup = visibleGroups[nextIdx]!;
      const nextHtml =
        combinations.length > 0
          ? (combinations[nextIdx % combinations.length] ?? "")
          : "";

      if (markAs === "done" && nextHtml) {
        try {
          await copyRichPostToClipboard(nextHtml);
          handleOpenGroup(nextGroup.url);
          setBanner({
            tone: "success",
            text: vi.today.statusMovedNext(nextGroup.slug),
          });
        } catch {
          handleOpenGroup(nextGroup.url);
        }
      }
    },
    [
      activeCampaignId,
      combinations,
      currentGroup,
      handleOpenGroup,
      loadCampaignResources,
      safeIndex,
      selectedMediaId,
      stepStatuses,
      visibleGroups,
    ],
  );

  // Keyboard shortcuts: Enter (done & next), C (copy), S (skip)
  const actionsRef = useRef({
    onNext: () => {},
    onCopy: () => {},
    onSkip: () => {},
  });

  actionsRef.current = {
    onNext: () => void advanceToNextWaiting("done"),
    onCopy: () => void handleCopyCurrent(),
    onSkip: () => void advanceToNextWaiting("skipped"),
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (shouldIgnoreShortcut(e.target as HTMLElement | null, e.isComposing)) {
        return;
      }
      if (!currentGroup || !currentHtml) return;

      if (e.key === "Enter") {
        e.preventDefault();
        actionsRef.current.onNext();
      } else if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        actionsRef.current.onCopy();
      } else if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        actionsRef.current.onSkip();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentGroup, currentHtml]);

  const handleUploadMedia = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeCampaignId) return;
    try {
      await addLocalMediaFiles(activeCampaignId, files);
      await loadCampaignResources(activeCampaignId);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleCopyImage = async (asset: LocalMediaView) => {
    setSelectedMediaId(asset.id);
    try {
      await copyImageBlobToClipboard(asset.blob);
      setBanner({
        tone: "success",
        text: vi.today.statusCopiedImage(asset.fileName),
      });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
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
        <div className="section-toolbar">
          <h1>{vi.today.title}</h1>
          <div className="badge-row">
            <span className="pill pill-neutral">
              {limitInput.trim()
                ? `Giới hạn: ${visibleGroups.length} nhóm`
                : vi.today.unlimitedBadge}
            </span>
            <span className="pill pill-active">
              {vi.today.progressBadge(doneCount, visibleGroups.length)}
            </span>
          </div>
        </div>
        <p className="muted">{vi.today.description}</p>
      </header>

      <section className="card">
        <div className="two-col-grid">
          <div className="field">
            <label htmlFor="today-campaign">{vi.today.campaignLabel}</label>
            <select
              id="today-campaign"
              value={activeCampaignId}
              onChange={(e) => {
                onSelectCampaignId(e.target.value);
                void loadCampaignResources(e.target.value);
              }}
            >
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="today-limit">{vi.today.limitLabel}</label>
            <input
              id="today-limit"
              type="number"
              min={1}
              value={limitInput}
              onChange={(e) => setLimitInput(e.target.value)}
              placeholder={vi.today.limitPlaceholder}
            />
          </div>
        </div>

        <label className="checkbox-option">
          <input
            type="checkbox"
            checked={useSideWindow}
            onChange={(e) => {
              const checked = e.target.checked;
              setUseSideWindow(checked);
              localStorage.setItem(SIDE_WINDOW_PREF_KEY, String(checked));
            }}
          />
          <span>{vi.today.sideWindowLabel}</span>
        </label>

        <p className="hint">{vi.today.shortcutsHint}</p>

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

      {groups.length === 0 ? (
        <section className="card">
          <p className="muted">{vi.today.noGroupsNotice}</p>
        </section>
      ) : combinations.length === 0 ? (
        <section className="card">
          <p className="muted">{vi.today.noVariantsNotice}</p>
        </section>
      ) : (
        <>
          {currentGroup && (
            <section className="card">
              <div className="section-toolbar">
                <div className="group-card-main">
                  <h2>
                    {vi.today.currentGroupTitle(
                      safeIndex + 1,
                      visibleGroups.length,
                    )}
                  </h2>
                  <a
                    href={currentGroup.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group-link-anchor"
                    onClick={(e) => {
                      if (useSideWindow) {
                        e.preventDefault();
                        handleOpenGroup(currentGroup.url);
                      }
                    }}
                  >
                    {currentGroup.url}
                  </a>
                </div>
                <span className="pill pill-active">
                  {vi.today.comboBadge(
                    currentComboIndex + 1,
                    combinations.length,
                  )}
                </span>
              </div>

              {/* Rich formatted preview with tight single-line spacing */}
              <div className="today-post-box">
                <div
                  className="variant-html-body variant-tight-lines"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeEditorHtml(currentHtml),
                  }}
                />
              </div>

              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleCopyCurrent()}
                >
                  {vi.today.copyPostButton}
                </button>
                <a
                  href={currentGroup.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary link-btn"
                  onClick={(e) => {
                    if (useSideWindow) {
                      e.preventDefault();
                      handleOpenGroup(currentGroup.url);
                    }
                  }}
                >
                  {vi.today.openGroupButton}
                </a>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void advanceToNextWaiting("skipped")}
                >
                  {vi.today.skipButton}
                </button>
                <button
                  type="button"
                  className="btn btn-primary-soft"
                  onClick={() => void advanceToNextWaiting("done")}
                >
                  {vi.today.doneNextButton}
                </button>
              </div>

              {/* Optional Quick Image Strip */}
              <div className="media-strip-section">
                <div className="section-toolbar">
                  <span className="field-label">{vi.today.mediaTitle}</span>
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      hidden
                      onChange={(e) => void handleUploadMedia(e.target.files)}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {vi.today.addMediaButton}
                    </button>
                  </div>
                </div>

                {mediaList.length > 0 && (
                  <div className="media-strip">
                    {mediaList.map((item, idx) => (
                      <div
                        key={item.id}
                        className={`media-tile ${selectedMediaId === item.id ? "media-tile-selected" : ""}`}
                      >
                        <div className="media-thumb-box">
                          <img
                            src={item.previewUrl}
                            alt={item.fileName}
                            className="media-thumb-img"
                          />
                        </div>
                        <div className="media-filename">{item.fileName}</div>
                        {idx === 0 && (
                          <span className="pill pill-success">
                            {vi.today.suggestedMedia}
                          </span>
                        )}
                        <div className="media-actions">
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => void handleCopyImage(item)}
                          >
                            {vi.today.copyImageButton}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={async () => {
                              await deleteLocalMedia(item.id);
                              await loadCampaignResources(activeCampaignId);
                            }}
                          >
                            {vi.today.deleteMediaButton}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Simple Group Queue List */}
          <section className="card">
            <div className="section-toolbar">
              <h2>{vi.today.groupQueueTitle}</h2>
              {doneCount > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setStepStatuses({});
                    setCurrentIndex(0);
                  }}
                >
                  {vi.today.resetProgressButton}
                </button>
              )}
            </div>

            <div className="queue-list">
              {visibleGroups.map((group, idx) => {
                const st = stepStatuses[group.id] ?? "waiting";
                const isSelected = idx === safeIndex;
                return (
                  <div
                    key={group.id}
                    className={`simple-group-row ${isSelected ? "prompt-list-item-selected" : ""}`}
                  >
                    <button
                      type="button"
                      className="simple-group-select"
                      onClick={() => setCurrentIndex(idx)}
                    >
                      <span className="group-index">#{idx + 1}</span>
                      <span className="simple-group-url">{group.url}</span>
                    </button>
                    <div className="button-row">
                      <span
                        className={`pill ${st === "done" ? "pill-success" : st === "skipped" ? "pill-neutral" : "pill-active"}`}
                      >
                        {st === "done"
                          ? vi.today.doneStatus
                          : st === "skipped"
                            ? vi.today.skippedStatus
                            : vi.today.waitingStatus}
                      </span>
                      <a
                        href={group.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-secondary btn-sm link-btn"
                        onClick={(e) => {
                          if (useSideWindow) {
                            e.preventDefault();
                            handleOpenGroup(group.url);
                          }
                        }}
                      >
                        {vi.today.openGroupButton}
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
