import { useEffect, useMemo, useRef, useState } from "react";
import { api, copyRichPostToClipboard } from "../../api/client";
import {
  isRichTextEmpty,
  sanitizeEditorHtml,
} from "../../core/ai/htmlSanitizer";
import {
  composeFinalHtml,
  generateRotatedVersions,
} from "../../core/combine/combiner";
import { vi } from "../../i18n/vi";
import type {
  AppliedReplacementItem,
  Campaign,
  CreativityLevel,
  PublicConfig,
  Variant,
  VariantPart,
} from "../../shared/types";

function formatReplacementSummary(items: AppliedReplacementItem[]): string {
  return items
    .map((r) =>
      r.count > 1 ? `"${r.from}" → "${r.to}" (${r.count})` : `"${r.from}" → "${r.to}"`,
    )
    .join(", ");
}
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

  // Per-part "Tự động icon bởi AI" toggle (default unchecked for all 3 parts)
  const [emojiByPart, setEmojiByPart] = useState<Record<VariantPart, boolean>>({
    hook: false,
    body: false,
    cta: false,
  });

  const [variants, setVariants] = useState<Variant[]>([]);
  const [previewComboIdx, setPreviewComboIdx] = useState(0);

  const [variantCount, setVariantCount] = useState(
    publicConfig?.variantCount ?? 4,
  );
  const [creativity, setCreativity] = useState<CreativityLevel>("medium");

  const [loading, setLoading] = useState(true);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [busyAi, setBusyAi] = useState(false);
  const [banner, setBanner] = useState<BannerState>(null);

  const skipAutosaveRef = useRef(true);

  const loadCampaignDetails = async (campaign: Campaign) => {
    skipAutosaveRef.current = true;
    onSelectCampaignId(campaign.id);
    setTitle(campaign.title);
    setHook(campaign.hook);
    setBody(campaign.body);
    setCta(campaign.cta);
    const loadedVariants = await api.listVariants(campaign.id);
    setVariants(loadedVariants);
    setPreviewComboIdx(0);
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
        applyReplacements: true,
      });
      skipAutosaveRef.current = true;
      setHook(saved.hook);
      setBody(saved.body);
      setCta(saved.cta);
      setCampaigns((prev) => prev.map((c) => (c.id === saved.id ? saved : c)));

      const replaced = saved.replacementsApplied ?? [];
      setBanner({
        tone: "success",
        text:
          replaced.length > 0
            ? vi.compose.statusSavedWithReplacements(
                formatReplacementSummary(replaced),
              )
            : vi.compose.statusSaved,
      });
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

  const activeEmojiParts = (["hook", "body", "cta"] as const).filter(
    (p) => emojiByPart[p],
  );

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
        emojiParts: activeEmojiParts,
      });
      setVariants(updatedVariants);
      setPreviewComboIdx(0);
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
    const res = await api.updateVariant(variant.id, {
      approved: !variant.approved,
    });
    setVariants(res.variants);
  };

  const handleSaveEditVariant = async (variant: Variant, newHtml: string) => {
    setBanner(null);
    const res = await api.updateVariant(variant.id, { text: newHtml });
    setVariants(res.variants);
    if (res.replacementsApplied.length > 0) {
      setBanner({
        tone: "success",
        text: vi.compose.statusVariantSavedWithReplacements(
          formatReplacementSummary(res.replacementsApplied),
        ),
      });
    }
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
        emojiParts: activeEmojiParts,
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
    if (rotatedCombinations.length > 0) {
      const idx = previewComboIdx % rotatedCombinations.length;
      return rotatedCombinations[idx]?.finalText ?? "";
    }
    return composeFinalHtml(hook, body, cta);
  }, [rotatedCombinations, previewComboIdx, hook, body, cta]);

  const handleNextPreviewCombo = () => {
    if (rotatedCombinations.length <= 1) return;
    setPreviewComboIdx((prev) => (prev + 1) % rotatedCombinations.length);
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

  const renderEmojiToggle = (part: VariantPart) => (
    <label className="checkbox-option part-emoji-toggle">
      <input
        type="checkbox"
        checked={emojiByPart[part]}
        onChange={(e) =>
          setEmojiByPart((prev) => ({ ...prev, [part]: e.target.checked }))
        }
      />
      <span>{vi.compose.autoEmojiToggle}</span>
    </label>
  );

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

      {/* 3 Rich Text Editors with per-part Auto AI Emoji toggle */}
      <section className="card">
        <div className="part-editor-group">
          <RichTextEditor
            id="editor-hook"
            label={vi.compose.hookLabel}
            hint={vi.compose.hookHint}
            value={hook}
            onChange={setHook}
          />
          {renderEmojiToggle("hook")}
        </div>

        <div className="part-editor-group">
          <RichTextEditor
            id="editor-body"
            label={vi.compose.bodyLabel}
            hint={vi.compose.bodyHint}
            value={body}
            onChange={setBody}
          />
          {renderEmojiToggle("body")}
        </div>

        <div className="part-editor-group">
          <RichTextEditor
            id="editor-cta"
            label={vi.compose.ctaLabel}
            hint={vi.compose.ctaHint}
            value={cta}
            onChange={setCta}
          />
          {renderEmojiToggle("cta")}
        </div>

        <div className="inline-form">
          <div className="field">
            <label htmlFor="compose-count">
              {vi.compose.variantCountLabel}
            </label>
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
              busy={busyAi}
              onToggleApproved={(v) => void handleToggleApproved(v)}
              onSaveEdit={handleSaveEditVariant}
              onRegenerateOne={handleRegenerateOne}
              onGeneratePart={(p) => handleGenerateParts([p])}
            />
          ))}
        </div>
      </section>

      {/* Sample Combined Post Preview & Jump to Đăng bài */}
      {combinedPreviewHtml && (
        <section className="card" aria-labelledby="combiner-heading">
          <div className="section-toolbar">
            <div>
              <h2 id="combiner-heading">{vi.compose.combinerTitle}</h2>
              <p className="muted">{vi.compose.combinerDesc}</p>
            </div>
            <div className="button-row">
              {rotatedCombinations.length > 1 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleNextPreviewCombo}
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
