import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import { vi } from "../../i18n/vi";
import type { MemberAccountSummary, PublicConfig } from "../../shared/types";

interface MembersPageProps {
  publicConfig: PublicConfig | null;
}

type BannerState = { tone: "success" | "error"; text: string } | null;

export function MembersPage({ publicConfig }: MembersPageProps) {
  const [members, setMembers] = useState<MemberAccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<BannerState>(null);

  // Create form state
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showNewKey, setShowNewKey] = useState(false);
  const [creating, setCreating] = useState(false);

  // Inline edit state for a selected member
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editApiKey, setEditApiKey] = useState("");
  const [showEditKey, setShowEditKey] = useState(false);
  const [editPassword, setEditPassword] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [visiblePasswordIds, setVisiblePasswordIds] = useState<
    Record<string, boolean>
  >({});

  const togglePasswordVisibility = (memberId: string) => {
    setVisiblePasswordIds((prev) => ({ ...prev, [memberId]: !prev[memberId] }));
  };

  const loadMembers = useCallback(async () => {
    try {
      const list = await api.listMembers();
      setMembers(list);
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const providerLabel =
    publicConfig?.provider === "openrouter"
      ? vi.settings.providerOpenRouter
      : vi.settings.providerGoogle;

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setBanner(null);

    if (password.length < 4) {
      setBanner({ tone: "error", text: vi.members.validationShortPassword });
      return;
    }

    setCreating(true);
    try {
      const trimmedKey = apiKey.trim();
      const created = await api.createMember({
        displayName: displayName.trim(),
        username: username.trim(),
        password,
        apiKey: trimmedKey || undefined,
      });
      setMembers((prev) => [created, ...prev]);
      setDisplayName("");
      setUsername("");
      setPassword("");
      setApiKey("");
      setShowNewKey(false);
      setBanner({
        tone: "success",
        text: trimmedKey
          ? vi.members.statusCreated(created.displayName)
          : vi.members.statusCreatedNoKey(created.displayName),
      });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setCreating(false);
    }
  };

  const startEditing = (member: MemberAccountSummary) => {
    if (editingId === member.id) {
      setEditingId(null);
      return;
    }
    setEditingId(member.id);
    setEditDisplayName(member.displayName);
    setEditApiKey("");
    setEditPassword("");
    setShowEditKey(false);
    setBanner(null);
  };

  const handleSaveEdit = async (event: FormEvent, memberId: string) => {
    event.preventDefault();
    setBanner(null);

    const trimmedPw = editPassword.trim();
    if (trimmedPw.length > 0 && trimmedPw.length < 4) {
      setBanner({ tone: "error", text: vi.members.validationShortPassword });
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await api.updateMember(memberId, {
        displayName: editDisplayName.trim() || undefined,
        apiKey: editApiKey.trim() || undefined,
        newPassword: trimmedPw || undefined,
      });
      setMembers((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setEditingId(null);
      setEditApiKey("");
      setEditPassword("");
      setBanner({
        tone: "success",
        text: vi.members.statusUpdated(updated.displayName),
      });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (member: MemberAccountSummary) => {
    setBanner(null);
    try {
      const updated = await api.updateMember(member.id, {
        active: !member.active,
      });
      setMembers((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setBanner({
        tone: "success",
        text: vi.members.statusUpdated(updated.displayName),
      });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleDelete = async (member: MemberAccountSummary) => {
    if (!window.confirm(vi.members.confirmDelete(member.displayName, member.username))) {
      return;
    }
    setBanner(null);
    try {
      await api.deleteMember(member.id);
      setMembers((prev) => prev.filter((item) => item.id !== member.id));
      if (editingId === member.id) setEditingId(null);
      setBanner({
        tone: "success",
        text: vi.members.statusDeleted(member.displayName),
      });
    } catch (err) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <div className="page page-wide">
      <header className="page-header">
        <h1>{vi.members.title}</h1>
        <p className="muted">{vi.members.description}</p>
      </header>

      <div className="status-banner status-idle">
        {vi.members.providerNotice(providerLabel, publicConfig?.model ?? "")}
      </div>

      {banner && (
        <div
          className={`status-banner status-${banner.tone}`}
          role={banner.tone === "error" ? "alert" : "status"}
        >
          {banner.text}
        </div>
      )}

      <section className="card">
        <h2>{vi.members.createTitle}</h2>
        <form className="stack" onSubmit={handleCreate} noValidate>
          <div className="two-col-grid">
            <div className="field">
              <label htmlFor="member-display-name">
                {vi.members.displayNameLabel}
              </label>
              <input
                id="member-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={vi.members.displayNamePlaceholder}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="member-username">
                {vi.members.usernameLabel}
              </label>
              <input
                id="member-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={vi.members.usernamePlaceholder}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="member-password">{vi.members.passwordLabel}</label>
            <input
              id="member-password"
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={vi.members.passwordPlaceholder}
              autoComplete="off"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="member-api-key">{vi.members.apiKeyLabel}</label>
            <div className="password-row">
              <input
                id="member-api-key"
                type={showNewKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={vi.members.apiKeyPlaceholder}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="member-api-key-hint"
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowNewKey((prev) => !prev)}
                aria-pressed={showNewKey}
              >
                {showNewKey ? vi.settings.hideKey : vi.settings.showKey}
              </button>
            </div>
            <span id="member-api-key-hint" className="hint">
              {vi.members.apiKeyHint}
            </span>
          </div>

          <div className="button-row">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={creating}
            >
              {creating ? vi.members.creatingButton : vi.members.createButton}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <h2>{vi.members.listTitle(members.length)}</h2>

        {loading ? (
          <p className="muted">{vi.app.loading}</p>
        ) : members.length === 0 ? (
          <p className="muted">{vi.members.emptyList}</p>
        ) : (
          <div className="member-list">
            {members.map((member) => {
              const isEditing = editingId === member.id;
              return (
                <article
                  key={member.id}
                  className={`member-card ${!member.active ? "member-card-locked" : ""}`}
                >
                  <div className="member-card-top">
                    <div className="member-card-identity">
                      <div className="member-name-row">
                        <strong>{member.displayName}</strong>
                        <span className="member-username">
                          @{member.username}
                        </span>
                        <span
                          className={`pill ${member.active ? "pill-success" : "pill-error"}`}
                        >
                          {member.active
                            ? vi.members.statusActive
                            : vi.members.statusLocked}
                        </span>
                      </div>
                      <div className="badge-row">
                        <span
                          className={`pill ${member.hasApiKey ? "pill-active" : "pill-warning"}`}
                        >
                          {member.hasApiKey
                            ? vi.members.keyAssignedBadge(member.apiKeyPreview)
                            : vi.members.keyMissingBadge}
                        </span>
                      </div>
                      <div className="member-password-row">
                        <span className="member-password-label">
                          {vi.members.currentPasswordRowLabel}
                        </span>
                        {member.password ? (
                          <>
                            <code className="member-password-value">
                              {visiblePasswordIds[member.id]
                                ? member.password
                                : "••••••••"}
                            </code>
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              onClick={() => togglePasswordVisibility(member.id)}
                            >
                              {visiblePasswordIds[member.id]
                                ? vi.members.hidePasswordButton
                                : vi.members.showPasswordButton}
                            </button>
                          </>
                        ) : (
                          <span className="hint">
                            {vi.members.passwordNotStored}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="button-row">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => startEditing(member)}
                      >
                        {isEditing
                          ? vi.members.closeEditButton
                          : vi.members.editButton}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void handleToggleActive(member)}
                      >
                        {member.active
                          ? vi.members.lockButton
                          : vi.members.unlockButton}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void handleDelete(member)}
                      >
                        {vi.members.deleteButton}
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <form
                      className="member-edit-panel stack"
                      onSubmit={(e) => void handleSaveEdit(e, member.id)}
                      noValidate
                    >
                      <div className="two-col-grid">
                        <div className="field">
                          <label htmlFor={`edit-name-${member.id}`}>
                            {vi.members.editDisplayNameLabel}
                          </label>
                          <input
                            id={`edit-name-${member.id}`}
                            type="text"
                            value={editDisplayName}
                            onChange={(e) => setEditDisplayName(e.target.value)}
                            required
                          />
                        </div>

                        <div className="field">
                          <label htmlFor={`edit-pw-${member.id}`}>
                            {vi.members.editPasswordLabel}
                          </label>
                          <input
                            id={`edit-pw-${member.id}`}
                            type="text"
                            value={editPassword}
                            onChange={(e) => setEditPassword(e.target.value)}
                            placeholder={vi.members.editPasswordPlaceholder}
                            autoComplete="off"
                          />
                        </div>
                      </div>

                      <div className="field">
                        <label htmlFor={`edit-key-${member.id}`}>
                          {vi.members.editApiKeyLabel}
                        </label>
                        <div className="password-row">
                          <input
                            id={`edit-key-${member.id}`}
                            type={showEditKey ? "text" : "password"}
                            value={editApiKey}
                            onChange={(e) => setEditApiKey(e.target.value)}
                            placeholder={vi.members.editApiKeyPlaceholder}
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                          />
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setShowEditKey((prev) => !prev)}
                          >
                            {showEditKey
                              ? vi.settings.hideKey
                              : vi.settings.showKey}
                          </button>
                        </div>
                      </div>

                      <div className="button-row">
                        <button
                          type="submit"
                          className="btn btn-primary btn-sm"
                          disabled={savingEdit}
                        >
                          {savingEdit
                            ? vi.members.savingChangesButton
                            : vi.members.saveChangesButton}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setEditingId(null)}
                        >
                          {vi.members.closeEditButton}
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
