import { useState, type FormEvent } from "react";
import { api, setSessionToken } from "../../api/client";
import { vi } from "../../i18n/vi";
import type { AuthUser } from "../../shared/types";

interface LoginPageProps {
  onLoginSuccess: (user: AuthUser) => void;
}

export function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const trimmedUsername = username.trim();
    if (!trimmedUsername || !password) {
      setError("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.login(trimmedUsername, password);
      setSessionToken(res.token);
      onLoginSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="login-shell">
      <section className="card login-card" aria-labelledby="login-heading">
        <header className="login-header">
          <div className="login-brand">{vi.app.name}</div>
          <h1 id="login-heading">{vi.auth.title}</h1>
          <p className="muted">{vi.auth.subtitle}</p>
        </header>

        <form className="stack" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="login-username">{vi.auth.usernameLabel}</label>
            <input
              id="login-username"
              name="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={vi.auth.usernamePlaceholder}
              autoComplete="username"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              autoFocus
            />
          </div>

          <div className="field">
            <label htmlFor="login-password">{vi.auth.passwordLabel}</label>
            <div className="password-row">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={vi.auth.passwordPlaceholder}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-pressed={showPassword}
              >
                {showPassword ? vi.auth.hidePassword : vi.auth.showPassword}
              </button>
            </div>
          </div>

          {error && (
            <div className="status-banner status-error" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary login-submit-btn"
            disabled={submitting}
          >
            {submitting ? vi.auth.submitting : vi.auth.submitButton}
          </button>
        </form>

        <p className="hint login-footer-note">{vi.auth.footerNote}</p>
      </section>
    </main>
  );
}
