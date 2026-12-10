import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import { vi } from "../../i18n/vi";
import type { AiProviderKind } from "../../shared/types";

interface SettingsPageProps {
  onConfigUpdated: () => Promise<void>;
}

type BannerState = { tone: "success" | "error"; text: string } | null;

export function SettingsPage({ onConfigUpdated }: SettingsPageProps) {
  const [provider, setProvider] = useState<AiProviderKind>("gemini");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeyPreview, setApiKeyPreview] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState("");
  const [variantCount, setVariantCount] = useState(4);
  const [dailyLimitText, setDailyLimitText] = useState(""); // Empty = Unlimited!
  const [newPassword, setNewPassword] = useState("");

  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [modelSearch, setModelSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [connectingKey, setConnectingKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [apiBanner, setApiBanner] = useState<BannerState>(null);
  const [settingsBanner, setSettingsBanner] = useState<BannerState>(null);

  const loadModelsSilently = async (targetProvider: AiProviderKind) => {
    try {
      const res = await api.loadAdminModels(targetProvider);
      setDiscoveredModels(res.models);
    } catch {
      setDiscoveredModels([]);
    }
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const s = await api.getAdminSettings();
        if (!mounted) return;
        setProvider(s.provider);
        setModel(s.model);
        setVariantCount(s.variantCount);
        setDailyLimitText(s.dailyLimit ? String(s.dailyLimit) : "");
        setHasApiKey(s.hasApiKey);
        setApiKeyPreview(s.apiKeyPreview);
        setApiKeyInput("");
        setLoading(false);

        if (s.hasApiKey) {
          await loadModelsSilently(s.provider);
        }
      } catch (err) {
        if (!mounted) return;
        setSettingsBanner({
          tone: "error",
          text: err instanceof Error ? err.message : String(err),
        });
        setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleProviderChange = async (nextProvider: AiProviderKind) => {
    setProvider(nextProvider);
    setDiscoveredModels([]);
    setModelSearch("");
    setApiBanner(null);
    try {
      const s = await api.getAdminSettings(nextProvider);
      setHasApiKey(s.hasApiKey);
      setApiKeyPreview(s.apiKeyPreview);
      setApiKeyInput("");
      if (s.hasApiKey) {
        await loadModelsSilently(nextProvider);
      }
    } catch {
      setHasApiKey(false);
      setApiKeyPreview("");
      setApiKeyInput("");
    }
  };

  const handleSaveAndConnectKey = async () => {
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setApiBanner({
        tone: "error",
        text: "Vui lòng nhập khóa API trước khi lưu.",
      });
      return;
    }
    setConnectingKey(true);
    setApiBanner(null);
    try {
      const res = await api.saveAdminApiKey(provider, trimmed);
      setApiKeyInput(trimmed);
      setHasApiKey(true);
      setApiKeyPreview(res.apiKeyPreview);
      setDiscoveredModels(res.models);
      setApiBanner({
        tone: "success",
        text: vi.settings.connectedSuccess(res.models.length),
      });
      await onConfigUpdated();
    } catch (err) {
      setApiBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setConnectingKey(false);
    }
  };

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return discoveredModels;
    return discoveredModels.filter((m) => m.toLowerCase().includes(q));
  }, [discoveredModels, modelSearch]);

  const handleSaveSettings = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setSettingsBanner(null);
    try {
      const parsedLimit = Number.parseInt(dailyLimitText.trim(), 10);
      const dailyLimit =
        !Number.isNaN(parsedLimit) && parsedLimit > 0 ? parsedLimit : null;

      await api.saveAdminSettings({
        provider,
        model: model.trim(),
        variantCount,
        dailyLimit,
        newAdminPassword: newPassword.trim() || undefined,
      });
      setNewPassword("");
      await onConfigUpdated();
      setSettingsBanner({ tone: "success", text: vi.settings.statusSaved });
    } catch (err) {
      setSettingsBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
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
        <h1>{vi.settings.title}</h1>
        <p className="muted">{vi.settings.description}</p>
      </header>

      <section className="card">
        <form className="stack" onSubmit={handleSaveSettings} noValidate>
          <fieldset className="radio-fieldset">
            <legend>{vi.settings.providerLabel}</legend>
            <div className="radio-group">
              <div className="radio-option">
                <input
                  id="admin-provider-google"
                  type="radio"
                  name="provider"
                  checked={provider === "gemini"}
                  onChange={() => void handleProviderChange("gemini")}
                />
                <label htmlFor="admin-provider-google">
                  {vi.settings.providerGoogle}
                </label>
              </div>
              <div className="radio-option">
                <input
                  id="admin-provider-openrouter"
                  type="radio"
                  name="provider"
                  checked={provider === "openrouter"}
                  onChange={() => void handleProviderChange("openrouter")}
                />
                <label htmlFor="admin-provider-openrouter">
                  {vi.settings.providerOpenRouter}
                </label>
              </div>
            </div>
          </fieldset>

          <div className="field">
            <label htmlFor="admin-api-key">{vi.settings.apiKeyLabel}</label>
            <div className="badge-row">
              <span
                className={`pill ${hasApiKey ? "pill-success" : "pill-neutral"}`}
              >
                {hasApiKey
                  ? vi.settings.apiKeySavedBadge(apiKeyPreview)
                  : vi.settings.apiKeyMissingBadge}
              </span>
            </div>
            <div className="password-row">
              <input
                id="admin-api-key"
                type={showKey ? "text" : "password"}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={vi.settings.apiKeyPlaceholder}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowKey((s) => !s)}
              >
                {showKey ? vi.settings.hideKey : vi.settings.showKey}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={connectingKey}
                onClick={() => void handleSaveAndConnectKey()}
              >
                {connectingKey
                  ? vi.settings.connectingKey
                  : vi.settings.saveConnectKeyButton}
              </button>
            </div>
          </div>

          {apiBanner && (
            <div
              className={`status-banner status-${apiBanner.tone}`}
              role={apiBanner.tone === "error" ? "alert" : "status"}
            >
              {apiBanner.text}
            </div>
          )}

          <fieldset className="section-fieldset">
            <legend>{vi.settings.modelSectionLabel}</legend>
            <div className="stack">
              {discoveredModels.length > 0 && (
                <>
                  <div className="field">
                    <label htmlFor="admin-model-search">
                      {vi.settings.modelListLabel(
                        filteredModels.length,
                        discoveredModels.length,
                      )}
                    </label>
                    <input
                      id="admin-model-search"
                      type="search"
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder={vi.settings.modelSearchPlaceholder}
                    />
                  </div>
                  <div className="field">
                    <select
                      aria-label={vi.settings.modelSectionLabel}
                      value={filteredModels.includes(model) ? model : ""}
                      onChange={(e) => {
                        if (e.target.value) setModel(e.target.value);
                      }}
                    >
                      <option value="">
                        {vi.settings.modelSelectPlaceholder}
                      </option>
                      {filteredModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div className="field">
                <label htmlFor="admin-model-manual">
                  {vi.settings.modelManualLabel}
                </label>
                <input
                  id="admin-model-manual"
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={
                    provider === "openrouter"
                      ? "google/gemini-2.5-flash"
                      : "gemini-2.5-flash"
                  }
                />
              </div>
            </div>
          </fieldset>

          <fieldset className="section-fieldset">
            <legend>{vi.settings.workloadSectionLabel}</legend>
            <div className="two-col-grid">
              <div className="field">
                <label htmlFor="admin-variant-count">
                  {vi.settings.variantCountLabel}
                </label>
                <input
                  id="admin-variant-count"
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

              <div className="field">
                <label htmlFor="admin-daily-limit">
                  {vi.settings.dailyLimitLabel}
                </label>
                <input
                  id="admin-daily-limit"
                  type="number"
                  min={1}
                  value={dailyLimitText}
                  onChange={(e) => setDailyLimitText(e.target.value)}
                  placeholder={vi.settings.dailyLimitPlaceholder}
                  aria-describedby="admin-daily-limit-hint"
                />
                <span id="admin-daily-limit-hint" className="hint">
                  {vi.settings.dailyLimitHint}
                </span>
              </div>
            </div>

            <div className="field" style={{ marginBlockStart: "0.75rem" }}>
              <label htmlFor="admin-new-password">
                {vi.settings.newPasswordLabel}
              </label>
              <input
                id="admin-new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={vi.settings.newPasswordPlaceholder}
                autoComplete="new-password"
              />
            </div>
          </fieldset>

          <div className="button-row">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {vi.settings.saveSettingsButton}
            </button>
          </div>

          {settingsBanner && (
            <div
              className={`status-banner status-${settingsBanner.tone}`}
              role={settingsBanner.tone === "error" ? "alert" : "status"}
            >
              {settingsBanner.text}
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
