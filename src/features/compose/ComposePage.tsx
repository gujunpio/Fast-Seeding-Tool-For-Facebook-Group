import { useEffect, useMemo, useRef, useState } from "react";
import { api, copyRichPostToClipboard } from "../../api/client";
import { isRichTextEmpty, sanitizeEditorHtml } from "../../core/ai/htmlSanitizer";
import {
  composeFinalHtml,
  generateRotatedVersions,
} from "../../core/combine/combiner";
import { vi } from "../../i18n/vi";
import type {
  Campaign,
  CreativityLevel,
  PublicConfig,
  Variant,
  VariantPart,
} from "../../shared/types";
import { RichTextEditor } from "./RichTextEditor";
import { VariantCarouselRow } from "./VariantCarouselRow";

interface ComposePageProps {
  publicConfig: PublicConfig | null;
  activeCampaignId: string;
  onSelectCampaignId: (id: string) => void;
  onJumpToToday: (campaignId: string) => void;
}

type BannerState = { tone: "success" | "error"; text: string } | null;

export function ComposePage({
  publicConfig,
  activeCampaignId,
  onSelectCampaignId,
  onJumpToToday,
}: ComposePageProps) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [title, setTitle] = useState("");
  const [hook, setHook] = useState("");
  const [body, setBody] = useState("");
  const [cta, setCta] = useState("");

  const [variants, setVariants] = useState<Variant[]>([]);
  const [selectedIds, setSelectedIds] = useState<Record<VariantPart, string | null>>({
    hook: null,
    body: null,
    cta: null,
  });

  const [variantCount, setVariantCount] = useState(
    publicConfig?.variantCount ?? 4,
  );
  const [creativity, setCreativity] = useState<CreativityLevel>("medium");

  const [loading, setLoading] = useState(true);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [busyAi, setBusyAi] = useState(false);
  const [banner, setBanner] = useState<BannerState>(null);

  const skipAutosaveRef = useRef(true);

  const syncSelectedIds = (loaded: Variant[]) => {
    setSelectedIds((prev) => {
      const next: Record<VariantPart, string | null> = { ...prev };
      for (const part of ["hook", "body", "cta"] as const) {
        const partList = loaded.filter((v) => v.part === part);
        if (!next[part] || !partList.some((v) => v.id === next[part])) {
          next[part] =
            partList.find((v) => !v.isOriginal)?.id ?? partList[0]?.id ?? null;
        }
      }
      return next;
    });
  };

  const loadCampaignDetails = async (campaign: Campaign) => {
    skipAutosaveRef.current = true;
    onSelectCampaignId(campaign.id);
    setTitle(campaign.title);
    setHook(campaign.hook);
    setBody(campaign.body);
    setCta(campaign.cta);
    const loadedVariants = await api.listVariants(campaign.id);
    setVariants(loadedVariants);
    syncSelectedIds(loadedVariants);
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const list = await api.listCampaigns();
        if (!mounted) return;
        setCampaigns(list);
        const target =
          list.find((c) => c.id === activeCampaignId) ?? list[0] ?? null;
        if (target) {
          await loadCampaignDetails(target);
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

  useEffect(() => {
    if (publicConfig?.variantCount) {
      setVariantCount(publicConfig.variantCount);
    }
  }, [publicConfig?.variantCount]);

  // Background autosave so drafts are never lost
  useEffect(() => {
    if (loading || !activeCampaignId) return;
    if (skipAutosaveRef.current) {
      skipAutosaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const updated = await api.saveCampaign(activeCampaignId, {
          title: title.trim() || "Chiến dịch tuyển dụng",
          hook,
          body,
          cta,
        });
        setCampaigns((prev) =>
          prev.map((c) => (c.id === updated.id ? updated : c)),
        );
      } catch {
        // Ignore silent autosave error
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [loading, activeCampaignId, title, hook, body, cta]);

  const handleSaveCampaignExplicit = async () => {
    if (!activeCampaignId) return;
    setSavingCampaign(true);
    setBanner(null);
    try {
      const saved = await api.saveCampaign(activeCampaignId, {
        title: title.trim() || "Chiến dịch tuyển dụng",
        hook,
        body,
        cta,
      });
      setCampaigns((prev) => prev.map((c) => (c.id === saved.id ? saved : c)));
      setBanner({ tone: "success", text: vi.compose.statusSaved });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingCampaign(false);
    }
  };

  const handleCreateCampaign = async () => {
    setBanner(null);
    try {
      const created = await api.createCampaign(
        `Chiến dịch #${campaigns.length + 1}`,
      );
      setCampaigns((prev) => [created, ...prev]);
      await loadCampaignDetails(created);
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const getEditorText = (part: VariantPart) =>
    part === "hook" ? hook : part === "body" ? body : cta;

  const handleGenerateParts = async (parts: VariantPart[]) => {
    if (!activeCampaignId) return;
    setBanner(null);

    for (const part of parts) {
      if (isRichTextEmpty(getEditorText(part))) {
        setBanner({
          tone: "error",
          text: vi.compose.validationEmptyPart(vi.compose.partTitles[part]),
        });
        return;
      }
    }

    setBusyAi(true);
    try {
      const saved = await api.saveCampaign(activeCampaignId, {
        title: title.trim() || "Chiến dịch tuyển dụng",
        hook,
        body,
        cta,
      });
      setCampaigns((prev) => prev.map((c) => (c.id === saved.id ? saved : c)));

      const updatedVariants = await api.generateVariants({
        campaignId: activeCampaignId,
        parts,
        count: variantCount,
        level: creativity,
      });
      setVariants(updatedVariants);
      syncSelectedIds(updatedVariants);
      setBanner({ tone: "success", text: vi.compose.statusGenerated });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyAi(false);
    }
  };

  const handleToggleApproved = async (variant: Variant) => {
    const updated = await api.updateVariant(variant.id, {
      approved: !variant.approved,
    });
    setVariants(updated);
  };

  const handleSaveEditVariant = async (variant: Variant, newHtml: string) => {
    const updated = await api.updateVariant(variant.id, { text: newHtml });
    setVariants(updated);
  };

  const handleRegenerateOne = async (variant: Variant) => {
    if (!activeCampaignId) return;
    setBusyAi(true);
    setBanner(null);
    try {
      const updated = await api.generateVariants({
        campaignId: activeCampaignId,
        parts: [variant.part],
        level: creativity,
        regenerateVariantId: variant.id,
      });
      setVariants(updated);
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyAi(false);
    }
  };

  const variantsByPart = useMemo(() => {
    const grouped: Record<VariantPart, Variant[]> = {
      hook: [],
      body: [],
      cta: [],
    };
    for (const v of variants) grouped[v.part].push(v);
    return grouped;
  }, [variants]);

  const rotatedCombinations = useMemo(() => {
    const approvedHooks = variantsByPart.hook.filter((v) => v.approved);
    const approvedBodies = variantsByPart.body.filter((v) => v.approved);
    const approvedCtas = variantsByPart.cta.filter((v) => v.approved);
    return generateRotatedVersions(approvedHooks, approvedBodies, approvedCtas);
  }, [variantsByPart]);

  const combinedPreviewHtml = useMemo(() => {
    const pick = (part: VariantPart, fallback: string) => {
      const id = selectedIds[part];
      const found = variantsByPart[part].find((v) => v.id === id);
      return found ? found.text : fallback;
    };
    return composeFinalHtml(
      pick("hook", hook),
      pick("body", body),
      pick("cta", cta),
    );
  }, [selectedIds, variantsByPart, hook, body, cta]);

  const handleShuffleCombination = () => {
    const next: Record<VariantPart, string | null> = { ...selectedIds };
    for (const part of ["hook", "body", "cta"] as const) {
      const pool = variantsByPart[part];
      if (pool.length <= 1) continue;
      const others = pool.filter((v) => v.id !== selectedIds[part]);
      const randomItem = others[Math.floor(Math.random() * others.length)];
      if (randomItem) next[part] = randomItem.id;
    }
    setSelectedIds(next);
  };

  const handleCopyPreviewCombo = async () => {
    if (!combinedPreviewHtml) return;
    try {
      await copyRichPostToClipboard(combinedPreviewHtml);
      setBanner({ tone: "success", text: vi.compose.statusCopiedCombo });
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
    <div className="page page-wide">
      <header className="page-header">
        <h1>{vi.compose.title}</h1>
        <p className="muted">{vi.compose.description}</p>
      </header>

      {/* Simplified Campaign Header: Name + Save (No Delete Button) */}
      <section className="card">
        <div className="campaign-bar">
          {campaigns.length > 1 && (
            <div className="field campaign-select-field">
              <label htmlFor="compose-campaign-select">
                {vi.compose.campaignSelectLabel}
              </label>
              <select
                id="compose-campaign-select"
                value={activeCampaignId}
                onChange={(e) => {
                  const found = campaigns.find((c) => c.id === e.target.value);
                  if (found) void loadCampaignDetails(found);
                }}
              >
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field grow">
            <label htmlFor="compose-campaign-name">
              {vi.compose.campaignNameLabel}
            </label>
            <input
              id="compose-campaign-name"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={vi.compose.campaignNamePlaceholder}
            />
          </div>

          <div className="button-row campaign-bar-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={savingCampaign}
              onClick={() => void handleSaveCampaignExplicit()}
            >
              {savingCampaign
                ? vi.compose.savingCampaign
                : vi.compose.saveCampaignButton}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleCreateCampaign()}
            >
              {vi.compose.newCampaignButton}
            </button>
          </div>
        </div>
      </section>

      {/* 3 Rich Text Editors */}
      <section className="card">
        <RichTextEditor
          id="editor-hook"
          label={vi.compose.hookLabel}
          hint={vi.compose.hookHint}
          value={hook}
          onChange={setHook}
        />
        <RichTextEditor
          id="editor-body"
          label={vi.compose.bodyLabel}
          hint={vi.compose.bodyHint}
          value={body}
          onChange={setBody}
        />
        <RichTextEditor
          id="editor-cta"
          label={vi.compose.ctaLabel}
          hint={vi.compose.ctaHint}
          value={cta}
          onChange={setCta}
        />

        <div className="inline-form">
          <div className="field">
            <label htmlFor="compose-count">{vi.compose.variantCountLabel}</label>
            <input
              id="compose-count"
              type="number"
              min={1}
              max={5}
              value={variantCount}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                if (!Number.isNaN(n)) {
                  setVariantCount(Math.min(5, Math.max(1, n)));
                }
              }}
            />
          </div>

          <div className="field grow">
            <label htmlFor="compose-creativity">
              {vi.compose.creativityLabel}
            </label>
            <select
              id="compose-creativity"
              value={creativity}
              onChange={(e) => setCreativity(e.target.value as CreativityLevel)}
            >
              <option value="light">{vi.compose.creativityOptions.light}</option>
              <option value="medium">
                {vi.compose.creativityOptions.medium}
              </option>
              <option value="high">{vi.compose.creativityOptions.high}</option>
            </select>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            disabled={busyAi}
            onClick={() => void handleGenerateParts(["hook", "body", "cta"])}
          >
            {busyAi ? vi.compose.generating : vi.compose.generateAllButton}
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
      </section>

      {/* 3-Part Horizontal Scroll Carousels */}
      <section className="card" aria-labelledby="carousels-heading">
        <h2 id="carousels-heading">{vi.compose.carouselsTitle}</h2>
        <div className="carousels-stack">
          {(["hook", "body", "cta"] as const).map((part) => (
            <VariantCarouselRow
              key={part}
              part={part}
              variants={variantsByPart[part]}
              selectedVariantId={selectedIds[part]}
              busy={busyAi}
              onSelectForCombine={(id) =>
                setSelectedIds((prev) => ({ ...prev, [part]: id }))
              }
              onToggleApproved={(v) => void handleToggleApproved(v)}
              onSaveEdit={handleSaveEditVariant}
              onRegenerateOne={handleRegenerateOne}
              onGeneratePart={(p) => handleGenerateParts([p])}
            />
          ))}
        </div>
      </section>

      {/* Interactive Variant Combiner */}
      {combinedPreviewHtml && (
        <section className="card" aria-labelledby="combiner-heading">
          <div className="section-toolbar">
            <div>
              <h2 id="combiner-heading">{vi.compose.combinerTitle}</h2>
              <p className="muted">{vi.compose.combinerDesc}</p>
            </div>
            <div className="button-row">
              {variants.length > 3 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleShuffleCombination}
                >
                  {vi.compose.shuffleComboButton}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleCopyPreviewCombo()}
              >
                {vi.compose.copyComboButton}
              </button>
              {rotatedCombinations.length > 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onJumpToToday(activeCampaignId)}
                >
                  {vi.compose.goToTodayButton(rotatedCombinations.length)}
                </button>
              )}
            </div>
          </div>

          <div className="today-post-box">
            <div
              className="variant-html-body"
              dangerouslySetInnerHTML={{
                __html: sanitizeEditorHtml(combinedPreviewHtml),
              }}
            />
          </div>
        </section>
      )}
    </div>
  );
}
