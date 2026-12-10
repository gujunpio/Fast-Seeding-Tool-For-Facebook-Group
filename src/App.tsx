import { useCallback, useEffect, useState } from "react";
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
    </div>
  );
}
