import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  api,
  getSessionToken,
  setOnUnauthorized,
  setSessionToken,
} from "./api/client";
import { LoginPage } from "./features/auth/LoginPage";
import { ComposePage } from "./features/compose/ComposePage";
import { GroupsPage } from "./features/groups/GroupsPage";
import { MembersPage } from "./features/members/MembersPage";
import { PromptsPage } from "./features/prompts/PromptsPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { TodayPage } from "./features/today/TodayPage";
import { vi } from "./i18n/vi";
import type { AuthUser, PublicConfig } from "./shared/types";

type ScreenId =
  | "compose"
  | "today"
  | "groups"
  | "members"
  | "prompts"
  | "settings";

export function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeScreen, setActiveScreen] = useState<ScreenId>("compose");
  const [activeCampaignId, setActiveCampaignId] = useState<string>("");
  const [publicConfig, setPublicConfig] = useState<PublicConfig | null>(null);

  // Self-service password change dialog state
  const pwDialogRef = useRef<HTMLDialogElement | null>(null);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  const openChangePasswordDialog = () => {
    setCurrentPw("");
    setNewPw("");
    setConfirmPw("");
    setPwError(null);
    setPwSuccess(null);
    pwDialogRef.current?.showModal();
  };

  const handleChangePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (newPw.length < 4) {
      setPwError(vi.auth.passwordTooShortError);
      return;
    }
    if (newPw !== confirmPw) {
      setPwError(vi.auth.passwordMismatchError);
      return;
    }

    setPwSaving(true);
    try {
      await api.changePassword(currentPw, newPw);
      setCurrentPw("");
      setNewPw("");
      setConfirmPw("");
      setPwSuccess(vi.auth.changePasswordSuccess);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : String(err));
    } finally {
      setPwSaving(false);
    }
  };

  const handleLogout = useCallback(() => {
    setSessionToken(null);
    setUser(null);
    setPublicConfig(null);
    setActiveCampaignId("");
    setActiveScreen("compose");
  }, []);

  const refreshPublicConfig = useCallback(async () => {
    try {
      const cfg = await api.getPublicConfig();
      setPublicConfig(cfg);
    } catch {
      // ignore if session expired (onUnauthorized will reset state)
    }
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setUser(null);
      setPublicConfig(null);
      setActiveCampaignId("");
      setActiveScreen("compose");
    });
    return () => setOnUnauthorized(null);
  }, []);

  useEffect(() => {
    let active = true;
    const token = getSessionToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }

    api
      .me()
      .then((res) => {
        if (!active) return;
        setUser(res.user);
      })
      .catch(() => {
        if (!active) return;
        setSessionToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (user) {
      void refreshPublicConfig();
    }
  }, [user, refreshPublicConfig]);

  if (authChecking) {
    return (
      <main className="login-shell">
        <p className="muted">{vi.app.loading}</p>
      </main>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onLoginSuccess={(loggedInUser) => {
          setUser(loggedInUser);
          setActiveScreen("compose");
        }}
      />
    );
  }

  const isAdmin = user.role === "admin";

  const memberNavItems: ReadonlyArray<{ id: ScreenId; label: string }> = [
    { id: "compose", label: vi.nav.compose },
    { id: "today", label: vi.nav.today },
    { id: "groups", label: vi.nav.groups },
    { id: "prompts", label: vi.nav.prompts },
  ];

  const adminNavItems: ReadonlyArray<{ id: ScreenId; label: string }> = [
    { id: "members", label: vi.nav.members },
    { id: "settings", label: vi.nav.settings },
  ];

  const aiStatusText = publicConfig?.aiReady
    ? vi.app.aiReadyBadge(publicConfig.model)
    : isAdmin
      ? vi.app.aiNotReadyAdmin
      : vi.app.aiMissingKeyMember;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-header-row">
            <img
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              className="brand-logo-icon"
            />
            <div className="brand-title">{vi.app.name}</div>
          </div>
          <div className="brand-tagline">{vi.app.tagline}</div>
          <div className="brand-subtitle">{vi.app.subtitle}</div>

          <div className="sidebar-user-card">
            <div className="sidebar-user-name">{user.displayName}</div>
            <div className="sidebar-user-meta">
              <span>@{user.username}</span>
              <span
                className={`role-chip ${isAdmin ? "role-chip-admin" : "role-chip-member"}`}
              >
                {isAdmin ? vi.app.roleAdmin : vi.app.roleMember}
              </span>
            </div>
          </div>

          {publicConfig && (
            <div
              className={`ai-status-dot ${publicConfig.aiReady ? "ai-status-ok" : "ai-status-warn"}`}
            >
              {aiStatusText}
            </div>
          )}
        </div>

        <nav className="sidebar-nav" aria-label={vi.nav.ariaLabel}>
          {memberNavItems.map((item) => {
            const isCurrent = item.id === activeScreen;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${isCurrent ? "nav-item-active" : ""}`}
                aria-current={isCurrent ? "page" : undefined}
                onClick={() => setActiveScreen(item.id)}
              >
                {item.label}
              </button>
            );
          })}

          {isAdmin && (
            <>
              <div className="sidebar-divider">{vi.app.adminSectionLabel}</div>
              {adminNavItems.map((item) => {
                const isCurrent = item.id === activeScreen;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`nav-item ${isCurrent ? "nav-item-active" : ""}`}
                    aria-current={isCurrent ? "page" : undefined}
                    onClick={() => setActiveScreen(item.id)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </>
          )}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-credit">
            <div className="sidebar-credit-author">{vi.app.creditAuthor}</div>
            <div className="sidebar-credit-contact">{vi.app.creditContact}</div>
          </div>
          <div className="sidebar-footer">
            <button
              type="button"
              className="nav-item sidebar-admin-btn"
              onClick={openChangePasswordDialog}
            >
              {vi.app.changePasswordButton}
            </button>
            <button
              type="button"
              className="nav-item sidebar-admin-btn"
              onClick={handleLogout}
            >
              {vi.app.logoutButton}
            </button>
          </div>
        </div>
      </aside>

      <main className="main-content">
        {activeScreen === "compose" && (
          <ComposePage
            publicConfig={publicConfig}
            activeCampaignId={activeCampaignId}
            onSelectCampaignId={setActiveCampaignId}
            onJumpToToday={(campaignId) => {
              setActiveCampaignId(campaignId);
              setActiveScreen("today");
            }}
          />
        )}
        {activeScreen === "today" && (
          <TodayPage
            publicConfig={publicConfig}
            activeCampaignId={activeCampaignId}
            onSelectCampaignId={setActiveCampaignId}
          />
        )}
        {activeScreen === "groups" && <GroupsPage />}
        {activeScreen === "prompts" && <PromptsPage />}
        {activeScreen === "members" && isAdmin && (
          <MembersPage publicConfig={publicConfig} />
        )}
        {activeScreen === "settings" && isAdmin && (
          <SettingsPage onConfigUpdated={refreshPublicConfig} />
        )}
      </main>

      <dialog
        ref={pwDialogRef}
        className="meta-dialog"
        aria-labelledby="change-pw-title"
      >
        <form className="stack" onSubmit={handleChangePassword} noValidate>
          <h2 id="change-pw-title">{vi.auth.changePasswordTitle}</h2>
          <div className="field">
            <label htmlFor="self-current-pw">
              {vi.auth.currentPasswordLabel}
            </label>
            <input
              id="self-current-pw"
              type="password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="self-new-pw">{vi.auth.newPasswordLabel}</label>
            <input
              id="self-new-pw"
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder={vi.auth.newPasswordPlaceholder}
              autoComplete="new-password"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="self-confirm-pw">
              {vi.auth.confirmPasswordLabel}
            </label>
            <input
              id="self-confirm-pw"
              type="password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder={vi.auth.confirmPasswordPlaceholder}
              autoComplete="new-password"
              required
            />
          </div>

          {pwError && (
            <div className="status-banner status-error" role="alert">
              {pwError}
            </div>
          )}
          {pwSuccess && (
            <div className="status-banner status-success" role="status">
              {pwSuccess}
            </div>
          )}

          <div className="button-row dialog-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => pwDialogRef.current?.close()}
            >
              {vi.auth.changePasswordCancel}
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={pwSaving}
            >
              {pwSaving
                ? vi.auth.changePasswordSaving
                : vi.auth.changePasswordSubmit}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
