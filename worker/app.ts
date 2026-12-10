import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  AiProviderError,
  DEFAULT_PROMPT_CONTENT,
  DEFAULT_WORD_REPLACEMENTS,
  GeminiProvider,
  OpenRouterProvider,
  sanitizeEditorHtml,
  validatePromptTemplate,
  type AiProvider,
  type HttpFetchFn,
} from "../src/core/ai";
import { evaluatePartVariants } from "../src/core/factcheck";
import { parseGroupLinks } from "../src/features/groups/groupImport";
import {
  creativityLevelSchema,
  providerSchema,
  variantPartSchema,
  type AdminSettings,
  type AiProviderKind,
  type AuthUser,
  type Campaign,
  type MemberAccountSummary,
  type PublicConfig,
  type SimpleGroup,
  type UserRole,
  type Variant,
  type VariantPart,
  type WordReplacement,
} from "../src/shared/types";
import {
  createSessionToken,
  decryptSecret,
  encryptSecret,
  hashPassword,
  maskApiKey,
  verifyPassword,
  verifySessionToken,
} from "./crypto";
import type { D1LikeDatabase, WorkerBindings } from "./d1Types";

interface SystemConfigRow {
  provider: AiProviderKind;
  encrypted_key_gemini: string;
  encrypted_key_openrouter: string;
  model: string;
  variant_count: number;
  daily_limit: number | null;
  admin_password_hash: string;
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: UserRole;
  encrypted_api_key: string;
  prompt_content: string;
  word_library_seeded: number;
  word_library_v2_seeded: number;
  active: number;
  created_at: string;
}

interface LoginAttemptRow {
  key: string;
  attempts: number;
  window_start: number;
  locked_until: number;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;

export interface CreateWorkerAppOptions {
  fetchFn?: HttpFetchFn;
}

export function createWorkerApp(options: CreateWorkerAppOptions = {}) {
  const { fetchFn } = options;

  const app = new Hono<{
    Bindings: WorkerBindings;
    Variables: { user: UserRow; appSecret: string };
  }>();

  async function seedDefaultWordReplacementsForUser(
    db: D1LikeDatabase,
    userId: string,
  ): Promise<void> {
    const now = new Date().toISOString();
    const statements = DEFAULT_WORD_REPLACEMENTS.map((rule) =>
      db
        .prepare(
          `INSERT INTO word_replacements (id, user_id, original_word, replacement_word, enabled, updated_at)
           VALUES (?, ?, ?, ?, 1, ?)`,
        )
        .bind(
          crypto.randomUUID(),
          userId,
          rule.originalWord,
          rule.replacementWord,
          now,
        ),
    );
    statements.push(
      db
        .prepare(
          "UPDATE users SET word_library_seeded = 1, word_library_v2_seeded = 1 WHERE id = ?",
        )
        .bind(userId),
    );
    await db.batch(statements);
  }

  /**
   * Ensures system_config and default Admin account exist in D1.
   * Requires env.ADMIN_PASSWORD (min 8 chars) on first initialization — never falls back to weak "admin123".
   */
  async function ensureSystemBootstrapped(
    db: D1LikeDatabase,
    adminPassword: string | undefined,
  ): Promise<void> {
    const existingCfg = await db
      .prepare("SELECT id FROM system_config WHERE id = 1")
      .first<{ id: number }>();

    const adminUser = await db
      .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
      .first<{ id: string }>();

    if (existingCfg && adminUser) return;

    const cleanPw = adminPassword?.trim() ?? "";
    if (!adminUser && cleanPw.length < 8) {
      throw new Error(
        "Chưa cấu hình bí mật ADMIN_PASSWORD (tối thiểu 8 ký tự) trên Cloudflare Worker.",
      );
    }

    const pwHash = cleanPw ? await hashPassword(cleanPw) : "";

    if (!existingCfg) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO system_config (
             id, provider, encrypted_key_gemini, encrypted_key_openrouter,
             model, variant_count, daily_limit, admin_password_hash
           )
           VALUES (1, 'gemini', '', '', '', 4, NULL, ?)`,
        )
        .bind(pwHash)
        .run();
    }

    if (!adminUser) {
      const adminId = crypto.randomUUID();
      await db
        .prepare(
          `INSERT OR IGNORE INTO users (
             id, username, display_name, password_hash, role, encrypted_api_key,
             prompt_content, word_library_seeded, word_library_v2_seeded, active, created_at
           )
           VALUES (?, 'admin', 'Quản trị viên (Admin)', ?, 'admin', '', ?, 0, 0, 1, ?)`,
        )
        .bind(adminId, pwHash, DEFAULT_PROMPT_CONTENT, new Date().toISOString())
        .run();

      const actualAdmin = await db
        .prepare("SELECT id, word_library_seeded FROM users WHERE role = 'admin' LIMIT 1")
        .first<{ id: string; word_library_seeded: number }>();
      if (actualAdmin && actualAdmin.word_library_seeded === 0) {
        await seedDefaultWordReplacementsForUser(db, actualAdmin.id);
      }

      console.log(
        JSON.stringify({
          event: "bootstrap_admin_created",
          username: "admin",
        }),
      );
    }
  }

  async function getConfigRow(db: D1LikeDatabase): Promise<SystemConfigRow> {
    const row = await db
      .prepare("SELECT * FROM system_config WHERE id = 1")
      .first<SystemConfigRow>();
    if (!row) {
      throw new Error("Thiếu cấu hình hệ thống trong cơ sở dữ liệu D1.");
    }
    return row;
  }

  async function getAdminProviderKey(
    cfg: SystemConfigRow,
    provider: AiProviderKind,
    appSecret: string,
  ): Promise<string> {
    const raw =
      provider === "openrouter"
        ? cfg.encrypted_key_openrouter
        : cfg.encrypted_key_gemini;
    return decryptSecret(raw, appSecret);
  }

  /**
   * Resolves the exact API key for a logged-in user:
   * - Admin uses the Admin provider key configured in Settings.
   * - Member STRICTLY uses their own Admin-assigned per-member API key
   *   (never falls back to Admin's key, ensuring 100% per-member cost isolation).
   */
  async function resolveApiKeyForUser(
    user: UserRow,
    cfg: SystemConfigRow,
    appSecret: string,
  ): Promise<string> {
    if (user.role === "admin") {
      return getAdminProviderKey(cfg, cfg.provider, appSecret);
    }
    return decryptSecret(user.encrypted_api_key, appSecret);
  }

  async function toAuthUser(
    user: UserRow,
    cfg: SystemConfigRow,
    appSecret: string,
  ): Promise<AuthUser> {
    const resolvedKey = await resolveApiKeyForUser(user, cfg, appSecret);
    return {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      role: user.role,
      hasApiKey: Boolean(resolvedKey),
    };
  }

  function buildProvider(
    provider: AiProviderKind,
    apiKey: string,
    model: string,
  ): AiProvider {
    if (provider === "openrouter") {
      return new OpenRouterProvider({ apiKey, model, fetchFn });
    }
    return new GeminiProvider({ apiKey, model, fetchFn });
  }

  function translateAiError(err: unknown): { status: number; message: string } {
    if (err instanceof AiProviderError) {
      switch (err.code) {
        case "UNAUTHORIZED":
          return {
            status: 401,
            message:
              "Khóa API không hợp lệ hoặc đã hết hạn mức (HTTP 401/403). Vui lòng báo Admin kiểm tra lại khóa API.",
          };
        case "RATE_LIMITED":
          return {
            status: 429,
            message:
              "Khóa API của bạn đã vượt giới hạn tốc độ/chi tiêu (HTTP 429). Hãy đợi ít phút hoặc báo Admin.",
          };
        case "TIMEOUT":
          return {
            status: 504,
            message: "Yêu cầu gọi AI bị quá thời gian chờ. Vui lòng thử lại.",
          };
        case "INVALID_JSON":
          return {
            status: 502,
            message: "AI trả về JSON không đúng cấu trúc sau 2 lần thử lại.",
          };
        default:
          return { status: 502, message: err.message };
      }
    }
    return {
      status: 500,
      message: err instanceof Error ? err.message : String(err),
    };
  }

  async function readJsonBody(c: Context): Promise<Record<string, unknown>> {
    const raw = await c.req.json().catch(() => ({}));
    return raw && typeof raw === "object"
      ? (raw as Record<string, unknown>)
      : {};
  }

  async function listEnabledWordRules(
    db: D1LikeDatabase,
    userId: string,
  ): Promise<WordReplacement[]> {
    const { results } = await db
      .prepare(
        `SELECT id, original_word, replacement_word, enabled, updated_at
         FROM word_replacements
         WHERE user_id = ? AND enabled = 1
         ORDER BY rowid ASC`,
      )
      .bind(userId)
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      id: String(r.id),
      originalWord: String(r.original_word),
      replacementWord: String(r.replacement_word),
      enabled: Number(r.enabled) === 1,
      updatedAt: String(r.updated_at),
    }));
  }

  async function listVariantsForCampaign(
    db: D1LikeDatabase,
    campaignId: string,
  ): Promise<Variant[]> {
    const { results } = await db
      .prepare(
        `SELECT id, campaign_id, part, text, is_original, approved, warnings
         FROM variants
         WHERE campaign_id = ?
         ORDER BY is_original DESC, rowid ASC`,
      )
      .bind(campaignId)
      .all<Record<string, unknown>>();

    return results.map((r) => {
      let warnings: string[] = [];
      try {
        const parsed = JSON.parse(String(r.warnings));
        if (Array.isArray(parsed)) warnings = parsed.map(String);
      } catch {
        warnings = [];
      }
      return {
        id: String(r.id),
        campaignId: String(r.campaign_id),
        part: String(r.part) as VariantPart,
        text: String(r.text),
        isOriginal: Number(r.is_original) === 1,
        approved: Number(r.approved) === 1,
        warnings,
      };
    });
  }

  async function recheckPartWarnings(
    db: D1LikeDatabase,
    userId: string,
    campaignId: string,
    part: VariantPart,
    sourceHtml: string,
  ): Promise<void> {
    const [rules, allVariants] = await Promise.all([
      listEnabledWordRules(db, userId),
      listVariantsForCampaign(db, campaignId),
    ]);
    const partVariants = allVariants.filter((v) => v.part === part);
    const warningsMap = evaluatePartVariants(sourceHtml, partVariants, rules);
    if (partVariants.length === 0) return;

    await db.batch(
      partVariants.map((v) =>
        db
          .prepare("UPDATE variants SET warnings = ? WHERE id = ?")
          .bind(JSON.stringify(warningsMap.get(v.id) ?? []), v.id),
      ),
    );
  }

  // ==================== ENV GUARD & BOOTSTRAP MIDDLEWARE ====================

  app.use("/api/*", async (c, next) => {
    const appSecret = c.env.APP_SECRET?.trim() ?? "";
    if (appSecret.length < 16) {
      console.error(
        JSON.stringify({
          event: "config_error",
          message: "Missing or weak APP_SECRET secret",
        }),
      );
      return c.json(
        {
          error:
            "Hệ thống chưa được cấu hình bí mật APP_SECRET (tối thiểu 16 ký tự). Vui lòng liên hệ quản trị viên.",
        },
        500,
      );
    }

    c.set("appSecret", appSecret);

    try {
      await ensureSystemBootstrapped(c.env.DB, c.env.ADMIN_PASSWORD);
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "bootstrap_error",
          error: err instanceof Error ? err.message : String(err),
        }),
      );
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        500,
      );
    }

    return next();
  });

  // ==================== UNIFIED AUTH WITH D1 BRUTE-FORCE RATE LIMIT ====================

  app.post("/api/auth/login", async (c) => {
    const body = await readJsonBody(c);
    const username =
      typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!username || !password) {
      return c.json(
        { error: "Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu." },
        400,
      );
    }

    const clientIp =
      c.req.header("cf-connecting-ip") ??
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
      "unknown";
    const rateKey = `${clientIp}|${username.toLowerCase()}`;
    const now = Date.now();

    const attemptRow = await c.env.DB.prepare(
      "SELECT key, attempts, window_start, locked_until FROM login_attempts WHERE key = ?",
    )
      .bind(rateKey)
      .first<LoginAttemptRow>();

    if (attemptRow && attemptRow.locked_until > now) {
      const waitMin = Math.max(
        1,
        Math.ceil((attemptRow.locked_until - now) / 60_000),
      );
      return c.json(
        {
          error: `Quá nhiều lần đăng nhập sai. Vui lòng thử lại sau ${waitMin} phút.`,
        },
        429,
      );
    }

    const user = await c.env.DB.prepare(
      "SELECT * FROM users WHERE username = ? COLLATE NOCASE",
    )
      .bind(username)
      .first<UserRow>();

    const validPassword = user
      ? await verifyPassword(password, user.password_hash)
      : false;

    if (!user || !validPassword) {
      const withinWindow =
        attemptRow && now - attemptRow.window_start < LOGIN_WINDOW_MS;
      const nextAttempts = withinWindow ? attemptRow.attempts + 1 : 1;
      const nextWindowStart = withinWindow ? attemptRow.window_start : now;
      const nextLockedUntil =
        nextAttempts >= LOGIN_MAX_ATTEMPTS ? now + LOGIN_WINDOW_MS : 0;

      await c.env.DB.prepare(
        `INSERT INTO login_attempts (key, attempts, window_start, locked_until)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           attempts = excluded.attempts,
           window_start = excluded.window_start,
           locked_until = excluded.locked_until`,
      )
        .bind(rateKey, nextAttempts, nextWindowStart, nextLockedUntil)
        .run();

      console.log(
        JSON.stringify({
          event: "login_failed",
          username: username.toLowerCase(),
          attempts: nextAttempts,
          locked: nextLockedUntil > 0,
        }),
      );

      if (nextLockedUntil > 0) {
        return c.json(
          {
            error:
              "Đăng nhập sai quá 5 lần. Tài khoản tạm khóa đăng nhập trong 15 phút để bảo vệ an toàn.",
          },
          429,
        );
      }

      return c.json(
        { error: "Tên đăng nhập hoặc mật khẩu không đúng." },
        401,
      );
    }

    if (user.active !== 1) {
      return c.json(
        { error: "Tài khoản này đang bị tạm khóa. Vui lòng liên hệ Admin." },
        403,
      );
    }

    // Clear failed attempts counter on successful login
    await c.env.DB.prepare("DELETE FROM login_attempts WHERE key = ?")
      .bind(rateKey)
      .run();

    const cfg = await getConfigRow(c.env.DB);
    const appSecret = c.get("appSecret");
    const token = await createSessionToken(user.id, user.role, appSecret);
    return c.json({
      token,
      user: await toAuthUser(user, cfg, appSecret),
    });
  });

  // Require authenticated user for all remaining /api/* endpoints
  app.use("/api/*", async (c, next) => {
    if (c.req.path === "/api/auth/login") {
      return next();
    }
    const auth = c.req.header("authorization") ?? "";
    if (!auth.toLowerCase().startsWith("bearer ")) {
      return c.json(
        { error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." },
        401,
      );
    }
    const token = auth.slice(7).trim();
    const claims = await verifySessionToken(token, c.get("appSecret"));
    if (!claims) {
      return c.json(
        { error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." },
        401,
      );
    }

    const user = await c.env.DB.prepare(
      "SELECT * FROM users WHERE id = ? AND active = 1",
    )
      .bind(claims.userId)
      .first<UserRow>();

    if (!user) {
      return c.json(
        { error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." },
        401,
      );
    }
    c.set("user", user);
    return next();
  });

  app.get("/api/auth/me", async (c) => {
    const user = c.get("user");
    const cfg = await getConfigRow(c.env.DB);
    return c.json({ user: await toAuthUser(user, cfg, c.get("appSecret")) });
  });

  // ==================== AUTHENTICATED MEMBER & ADMIN WORKSPACE ROUTES ====================

  app.get("/api/config/public", async (c) => {
    const user = c.get("user");
    const cfg = await getConfigRow(c.env.DB);
    const userApiKey = await resolveApiKeyForUser(user, cfg, c.get("appSecret"));
    const payload: PublicConfig = {
      provider: cfg.provider,
      model: cfg.model,
      variantCount: cfg.variant_count,
      dailyLimit: cfg.daily_limit ?? null,
      aiReady: Boolean(userApiKey && cfg.model.trim()),
    };
    return c.json(payload);
  });

  app.get("/api/campaigns", async (c) => {
    const ws = c.get("user").id;
    let { results: rows } = await c.env.DB.prepare(
      `SELECT id, workspace_id, title, hook, body, cta, updated_at
       FROM campaigns
       WHERE workspace_id = ?
       ORDER BY updated_at DESC`,
    )
      .bind(ws)
      .all<Record<string, unknown>>();

    if (rows.length === 0) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await c.env.DB.prepare(
        `INSERT INTO campaigns (id, workspace_id, title, hook, body, cta, updated_at)
         VALUES (?, ?, ?, '', '', '', ?)`,
      )
        .bind(id, ws, "Chiến dịch tuyển dụng", now)
        .run();
      rows = [
        {
          id,
          workspace_id: ws,
          title: "Chiến dịch tuyển dụng",
          hook: "",
          body: "",
          cta: "",
          updated_at: now,
        },
      ];
    }

    const campaigns: Campaign[] = rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      title: String(r.title),
      hook: String(r.hook),
      body: String(r.body),
      cta: String(r.cta),
      updatedAt: String(r.updated_at),
    }));
    return c.json(campaigns);
  });

  app.post("/api/campaigns", async (c) => {
    const ws = c.get("user").id;
    const body = await readJsonBody(c);
    const title =
      typeof body.title === "string" && body.title.trim()
        ? body.title.trim()
        : "Chiến dịch mới";
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await c.env.DB.prepare(
      `INSERT INTO campaigns (id, workspace_id, title, hook, body, cta, updated_at)
       VALUES (?, ?, ?, '', '', '', ?)`,
    )
      .bind(id, ws, title, now)
      .run();

    const created: Campaign = {
      id,
      workspaceId: ws,
      title,
      hook: "",
      body: "",
      cta: "",
      updatedAt: now,
    };
    return c.json(created, 201);
  });

  app.put("/api/campaigns/:id", async (c) => {
    const ws = c.get("user").id;
    const id = c.req.param("id");
    const schema = z.object({
      title: z.string().trim().min(1),
      hook: z.string(),
      body: z.string(),
      cta: z.string(),
    });
    const parsed = schema.safeParse(await readJsonBody(c));
    if (!parsed.success) {
      return c.json({ error: "Dữ liệu chiến dịch không hợp lệ." }, 400);
    }

    const cleanHook = sanitizeEditorHtml(parsed.data.hook);
    const cleanBody = sanitizeEditorHtml(parsed.data.body);
    const cleanCta = sanitizeEditorHtml(parsed.data.cta);
    const now = new Date().toISOString();

    const res = await c.env.DB.prepare(
      `UPDATE campaigns
       SET title = ?, hook = ?, body = ?, cta = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ?`,
    )
      .bind(parsed.data.title, cleanHook, cleanBody, cleanCta, now, id, ws)
      .run();

    if ((res.meta?.changes ?? 0) === 0) {
      return c.json({ error: "Không tìm thấy chiến dịch." }, 404);
    }

    const updated: Campaign = {
      id,
      workspaceId: ws,
      title: parsed.data.title,
      hook: cleanHook,
      body: cleanBody,
      cta: cleanCta,
      updatedAt: now,
    };
    return c.json(updated);
  });

  app.get("/api/campaigns/:id/variants", async (c) => {
    const ws = c.get("user").id;
    const id = c.req.param("id");
    const owns = await c.env.DB.prepare(
      "SELECT id FROM campaigns WHERE id = ? AND workspace_id = ?",
    )
      .bind(id, ws)
      .first();
    if (!owns) {
      return c.json({ error: "Không tìm thấy chiến dịch." }, 404);
    }
    return c.json(await listVariantsForCampaign(c.env.DB, id));
  });

  app.put("/api/variants/:id", async (c) => {
    const ws = c.get("user").id;
    const variantId = c.req.param("id");
    const body = await readJsonBody(c);
    const existing = await c.env.DB.prepare(
      `SELECT v.*
       FROM variants v
       JOIN campaigns c ON c.id = v.campaign_id
       WHERE v.id = ? AND c.workspace_id = ?`,
    )
      .bind(variantId, ws)
      .first<Record<string, unknown>>();

    if (!existing) {
      return c.json({ error: "Không tìm thấy biến thể." }, 404);
    }

    const campaignId = String(existing.campaign_id);
    const part = String(existing.part) as VariantPart;

    if (typeof body.approved === "boolean") {
      await c.env.DB.prepare("UPDATE variants SET approved = ? WHERE id = ?")
        .bind(body.approved ? 1 : 0, variantId)
        .run();
    }

    if (typeof body.text === "string") {
      const clean = sanitizeEditorHtml(body.text);
      await c.env.DB.prepare("UPDATE variants SET text = ? WHERE id = ?")
        .bind(clean, variantId)
        .run();

      const campaignRow = await c.env.DB.prepare(
        "SELECT hook, body, cta FROM campaigns WHERE id = ?",
      )
        .bind(campaignId)
        .first<Record<string, unknown>>();
      if (campaignRow) {
        const sourceHtml = String(campaignRow[part] ?? "");
        await recheckPartWarnings(c.env.DB, ws, campaignId, part, sourceHtml);
      }
    }

    return c.json(await listVariantsForCampaign(c.env.DB, campaignId));
  });

  // Per-user API Key AI Generation Proxy
  app.post("/api/ai/generate", async (c) => {
    const user = c.get("user");
    const ws = user.id;
    const schema = z.object({
      campaignId: z.string().min(1),
      parts: z.array(variantPartSchema).min(1),
      count: z.number().int().min(1).max(5).optional(),
      level: creativityLevelSchema.default("medium"),
      emojiParts: z.array(variantPartSchema).optional(),
      regenerateVariantId: z.string().optional(),
    });

    const parsed = schema.safeParse(await readJsonBody(c));
    if (!parsed.success) {
      return c.json({ error: "Tham số tạo biến thể không hợp lệ." }, 400);
    }

    const campaignRow = await c.env.DB.prepare(
      "SELECT id, hook, body, cta FROM campaigns WHERE id = ? AND workspace_id = ?",
    )
      .bind(parsed.data.campaignId, ws)
      .first<Record<string, unknown>>();

    if (!campaignRow) {
      return c.json({ error: "Không tìm thấy chiến dịch." }, 404);
    }

    const cfg = await getConfigRow(c.env.DB);
    const apiKey = await resolveApiKeyForUser(user, cfg, c.get("appSecret"));
    if (!apiKey) {
      return c.json(
        {
          error:
            user.role === "admin"
              ? "Admin chưa lưu khóa API trong mục Cài đặt."
              : "Tài khoản của bạn chưa được Admin gán khóa API riêng. Vui lòng liên hệ Admin.",
        },
        400,
      );
    }
    if (!cfg.model.trim()) {
      return c.json(
        {
          error:
            "Admin chưa chọn model AI cố định cho hệ thống. Vui lòng báo Admin cấu hình trong mục Cài đặt.",
        },
        400,
      );
    }

    const provider = buildProvider(cfg.provider, apiKey, cfg.model);
    const wordRules = await listEnabledWordRules(c.env.DB, user.id);
    const userPrompt = user.prompt_content.trim() || DEFAULT_PROMPT_CONTENT;
    const emojiPartSet = new Set<VariantPart>(parsed.data.emojiParts ?? []);
    const requestedCount = parsed.data.regenerateVariantId
      ? 1
      : (parsed.data.count ?? cfg.variant_count);

    try {
      if (parsed.data.regenerateVariantId) {
        const part = parsed.data.parts[0]!;
        const sourceHtml = sanitizeEditorHtml(String(campaignRow[part] ?? ""));
        const generated = await provider.generateVariants({
          part,
          text: sourceHtml,
          count: 1,
          level: parsed.data.level,
          prompt: userPrompt,
          includeEmoji: emojiPartSet.has(part),
          wordReplacements: wordRules,
        });
        const first = sanitizeEditorHtml(generated[0] ?? "");
        if (!first) {
          return c.json({ error: "AI không trả về biến thể hợp lệ." }, 502);
        }
        await c.env.DB.prepare("UPDATE variants SET text = ? WHERE id = ?")
          .bind(first, parsed.data.regenerateVariantId)
          .run();
        await recheckPartWarnings(
          c.env.DB,
          user.id,
          parsed.data.campaignId,
          part,
          sourceHtml,
        );
      } else {
        for (const part of parsed.data.parts) {
          const sourceHtml = sanitizeEditorHtml(String(campaignRow[part] ?? ""));
          const generated = await provider.generateVariants({
            part,
            text: sourceHtml,
            count: requestedCount,
            level: parsed.data.level,
            prompt: userPrompt,
            includeEmoji: emojiPartSet.has(part),
            wordReplacements: wordRules,
          });

          const draftItems: Variant[] = [
            {
              id: crypto.randomUUID(),
              campaignId: parsed.data.campaignId,
              part,
              text: sourceHtml,
              isOriginal: true,
              approved: true,
              warnings: [],
            },
            ...generated.map((text) => ({
              id: crypto.randomUUID(),
              campaignId: parsed.data.campaignId,
              part,
              text: sanitizeEditorHtml(text),
              isOriginal: false,
              approved: true,
              warnings: [],
            })),
          ];

          const warningsMap = evaluatePartVariants(
            sourceHtml,
            draftItems,
            wordRules,
          );

          const batchStmts = [
            c.env.DB.prepare(
              "DELETE FROM variants WHERE campaign_id = ? AND part = ?",
            ).bind(parsed.data.campaignId, part),
            ...draftItems.map((item) =>
              c.env.DB.prepare(
                `INSERT INTO variants (id, campaign_id, part, text, is_original, approved, warnings)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
              ).bind(
                item.id,
                item.campaignId,
                item.part,
                item.text,
                item.isOriginal ? 1 : 0,
                item.approved ? 1 : 0,
                JSON.stringify(warningsMap.get(item.id) ?? []),
              ),
            ),
          ];
          await c.env.DB.batch(batchStmts);
        }
      }

      return c.json(
        await listVariantsForCampaign(c.env.DB, parsed.data.campaignId),
      );
    } catch (err) {
      const mapped = translateAiError(err);
      console.error(
        JSON.stringify({
          event: "ai_generate_error",
          userId: user.id,
          provider: cfg.provider,
          status: mapped.status,
          error: mapped.message,
        }),
      );
      return c.json(
        { error: mapped.message },
        mapped.status as 400 | 401 | 429 | 500 | 502 | 504,
      );
    }
  });

  // Simplified Groups API (scoped per logged-in user account)
  app.get("/api/groups", async (c) => {
    const ws = c.get("user").id;
    const { results } = await c.env.DB.prepare(
      `SELECT id, workspace_id, url, slug, created_at
       FROM groups
       WHERE workspace_id = ?
       ORDER BY rowid ASC`,
    )
      .bind(ws)
      .all<Record<string, unknown>>();

    const list: SimpleGroup[] = results.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      url: String(r.url),
      slug: String(r.slug),
      createdAt: String(r.created_at),
    }));
    return c.json(list);
  });

  app.post("/api/groups/import", async (c) => {
    const ws = c.get("user").id;
    const body = await readJsonBody(c);
    const rawText = typeof body.text === "string" ? body.text : "";

    const { results: existingRows } = await c.env.DB.prepare(
      "SELECT url FROM groups WHERE workspace_id = ?",
    )
      .bind(ws)
      .all<Record<string, unknown>>();
    const existingSet = new Set(existingRows.map((r) => String(r.url)));

    const parsed = parseGroupLinks(rawText, existingSet);
    const now = new Date().toISOString();

    let inserted = 0;
    if (parsed.validGroups.length > 0) {
      const stmts = parsed.validGroups.map((item) =>
        c.env.DB.prepare(
          `INSERT OR IGNORE INTO groups (id, workspace_id, url, slug, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).bind(crypto.randomUUID(), ws, item.url, item.slug, now),
      );
      await c.env.DB.batch(stmts);
      inserted = parsed.validGroups.length;
    }

    return c.json({
      inserted,
      duplicates: parsed.duplicateCount,
      invalidCount: parsed.invalidLines.length,
    });
  });

  app.delete("/api/groups/:id", async (c) => {
    const ws = c.get("user").id;
    const id = c.req.param("id");
    await c.env.DB.prepare("DELETE FROM groups WHERE id = ? AND workspace_id = ?")
      .bind(id, ws)
      .run();
    return c.json({ ok: true });
  });

  app.delete("/api/groups", async (c) => {
    const ws = c.get("user").id;
    await c.env.DB.prepare("DELETE FROM groups WHERE workspace_id = ?")
      .bind(ws)
      .run();
    return c.json({ ok: true });
  });

  // ---- Per-Account Personal Prompt & Word Replacement Library (Admin & All Members) ----

  app.get("/api/prompt", (c) => {
    const user = c.get("user");
    return c.json({
      content: user.prompt_content.trim() || DEFAULT_PROMPT_CONTENT,
      defaultContent: DEFAULT_PROMPT_CONTENT,
    });
  });

  app.put("/api/prompt", async (c) => {
    const user = c.get("user");
    const body = await readJsonBody(c);
    const content = typeof body.content === "string" ? body.content.trim() : "";
    const check = validatePromptTemplate(content);
    if (!check.valid) {
      return c.json(
        {
          error: `Không thể lưu vì thiếu biến bắt buộc: ${check.missingPlaceholders.join(", ")}.`,
        },
        400,
      );
    }
    await c.env.DB.prepare("UPDATE users SET prompt_content = ? WHERE id = ?")
      .bind(content, user.id)
      .run();
    return c.json({ content });
  });

  app.post("/api/prompt/reset", async (c) => {
    const user = c.get("user");
    await c.env.DB.prepare("UPDATE users SET prompt_content = ? WHERE id = ?")
      .bind(DEFAULT_PROMPT_CONTENT, user.id)
      .run();
    return c.json({ content: DEFAULT_PROMPT_CONTENT });
  });

  app.get("/api/word-replacements", async (c) => {
    const user = c.get("user");
    const { results } = await c.env.DB.prepare(
      `SELECT id, original_word, replacement_word, enabled, updated_at
       FROM word_replacements
       WHERE user_id = ?
       ORDER BY rowid ASC`,
    )
      .bind(user.id)
      .all<Record<string, unknown>>();
    const items: WordReplacement[] = results.map((r) => ({
      id: String(r.id),
      originalWord: String(r.original_word),
      replacementWord: String(r.replacement_word),
      enabled: Number(r.enabled) === 1,
      updatedAt: String(r.updated_at),
    }));
    return c.json(items);
  });

  app.post("/api/word-replacements", async (c) => {
    const user = c.get("user");
    const schema = z.object({
      originalWord: z.string().trim().min(1),
      replacementWord: z.string().trim().min(1),
    });
    const parsed = schema.safeParse(await readJsonBody(c));
    if (!parsed.success) {
      return c.json(
        { error: "Vui lòng nhập đầy đủ cả Chữ gốc và Chữ thay thế." },
        400,
      );
    }
    const item: WordReplacement = {
      id: crypto.randomUUID(),
      originalWord: parsed.data.originalWord,
      replacementWord: parsed.data.replacementWord,
      enabled: true,
      updatedAt: new Date().toISOString(),
    };
    await c.env.DB.prepare(
      `INSERT INTO word_replacements (id, user_id, original_word, replacement_word, enabled, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
    )
      .bind(
        item.id,
        user.id,
        item.originalWord,
        item.replacementWord,
        item.updatedAt,
      )
      .run();
    return c.json(item, 201);
  });

  app.put("/api/word-replacements/:id", async (c) => {
    const user = c.get("user");
    const id = c.req.param("id");
    const schema = z.object({
      originalWord: z.string().trim().min(1),
      replacementWord: z.string().trim().min(1),
      enabled: z.boolean(),
    });
    const parsed = schema.safeParse(await readJsonBody(c));
    if (!parsed.success) {
      return c.json(
        { error: "Vui lòng nhập đầy đủ cả Chữ gốc và Chữ thay thế." },
        400,
      );
    }
    const updatedAt = new Date().toISOString();
    const res = await c.env.DB.prepare(
      `UPDATE word_replacements
       SET original_word = ?, replacement_word = ?, enabled = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
      .bind(
        parsed.data.originalWord,
        parsed.data.replacementWord,
        parsed.data.enabled ? 1 : 0,
        updatedAt,
        id,
        user.id,
      )
      .run();
    if ((res.meta?.changes ?? 0) === 0) {
      return c.json({ error: "Không tìm thấy từ thay thế." }, 404);
    }
    return c.json({
      id,
      ...parsed.data,
      updatedAt,
    });
  });

  app.delete("/api/word-replacements/:id", async (c) => {
    const user = c.get("user");
    const id = c.req.param("id");
    await c.env.DB.prepare(
      "DELETE FROM word_replacements WHERE id = ? AND user_id = ?",
    )
      .bind(id, user.id)
      .run();
    return c.json({ ok: true });
  });

  // ==================== ADMIN-ONLY ROUTES ====================

  app.use("/api/admin/*", async (c, next) => {
    const user = c.get("user");
    if (user.role !== "admin") {
      return c.json({ error: "Chỉ tài khoản Admin mới có quyền truy cập." }, 403);
    }
    return next();
  });

  async function toMemberSummary(
    row: UserRow,
    appSecret: string,
  ): Promise<MemberAccountSummary> {
    const plainKey = await decryptSecret(row.encrypted_api_key, appSecret);
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      active: row.active === 1,
      hasApiKey: Boolean(plainKey),
      apiKeyPreview: maskApiKey(plainKey),
      createdAt: row.created_at,
    };
  }

  app.get("/api/admin/members", async (c) => {
    const { results } = await c.env.DB.prepare(
      "SELECT * FROM users WHERE role = 'member' ORDER BY created_at DESC",
    ).all<UserRow>();
    const appSecret = c.get("appSecret");
    const summaries = await Promise.all(
      results.map((r) => toMemberSummary(r, appSecret)),
    );
    return c.json(summaries);
  });

  app.post("/api/admin/members", async (c) => {
    const schema = z.object({
      username: z
        .string()
        .trim()
        .min(2)
        .max(40)
        .regex(/^[a-zA-Z0-9._-]+$/),
      displayName: z.string().trim().min(1).max(80),
      password: z.string().min(4),
      apiKey: z.string().trim().optional(),
    });
    const parsed = schema.safeParse(await readJsonBody(c));
    if (!parsed.success) {
      return c.json(
        {
          error:
            "Thông tin không hợp lệ (tên đăng nhập chỉ dùng chữ không dấu/số, mật khẩu tối thiểu 4 ký tự).",
        },
        400,
      );
    }

    const exists = await c.env.DB.prepare(
      "SELECT id FROM users WHERE username = ? COLLATE NOCASE",
    )
      .bind(parsed.data.username)
      .first();
    if (exists) {
      return c.json({ error: "Tên đăng nhập này đã tồn tại." }, 409);
    }

    const rawKey = parsed.data.apiKey ?? "";
    if (rawKey) {
      const cfg = await getConfigRow(c.env.DB);
      try {
        const provider = buildProvider(cfg.provider, rawKey, "");
        await provider.testConnection();
      } catch (err) {
        const mapped = translateAiError(err);
        return c.json(
          { error: `Khóa API của thành viên không hợp lệ: ${mapped.message}` },
          400,
        );
      }
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const appSecret = c.get("appSecret");
    const [pwHash, encryptedKey] = await Promise.all([
      hashPassword(parsed.data.password),
      rawKey ? encryptSecret(rawKey, appSecret) : Promise.resolve(""),
    ]);

    await c.env.DB.prepare(
      `INSERT INTO users (
         id, username, display_name, password_hash, role, encrypted_api_key,
         prompt_content, word_library_seeded, word_library_v2_seeded, active, created_at
       )
       VALUES (?, ?, ?, ?, 'member', ?, ?, 0, 0, 1, ?)`,
    )
      .bind(
        id,
        parsed.data.username,
        parsed.data.displayName,
        pwHash,
        encryptedKey,
        DEFAULT_PROMPT_CONTENT,
        now,
      )
      .run();

    await seedDefaultWordReplacementsForUser(c.env.DB, id);

    const created = await c.env.DB.prepare("SELECT * FROM users WHERE id = ?")
      .bind(id)
      .first<UserRow>();
    return c.json(await toMemberSummary(created!, appSecret), 201);
  });

  app.put("/api/admin/members/:id", async (c) => {
    const id = c.req.param("id");
    const existing = await c.env.DB.prepare(
      "SELECT * FROM users WHERE id = ? AND role = 'member'",
    )
      .bind(id)
      .first<UserRow>();
    if (!existing) {
      return c.json({ error: "Không tìm thấy tài khoản thành viên." }, 404);
    }

    const schema = z.object({
      displayName: z.string().trim().min(1).max(80).optional(),
      newPassword: z.string().trim().optional(),
      apiKey: z.string().trim().optional(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(await readJsonBody(c));
    if (!parsed.success) {
      return c.json({ error: "Thông tin cập nhật không hợp lệ." }, 400);
    }

    const appSecret = c.get("appSecret");
    let nextEncryptedKey = existing.encrypted_api_key;
    if (parsed.data.apiKey !== undefined && parsed.data.apiKey.length > 0) {
      const cfg = await getConfigRow(c.env.DB);
      try {
        const provider = buildProvider(cfg.provider, parsed.data.apiKey, "");
        await provider.testConnection();
      } catch (err) {
        const mapped = translateAiError(err);
        return c.json(
          { error: `Khóa API không kết nối được: ${mapped.message}` },
          400,
        );
      }
      nextEncryptedKey = await encryptSecret(parsed.data.apiKey, appSecret);
    }

    const nextDisplayName = parsed.data.displayName ?? existing.display_name;
    const nextActive =
      parsed.data.active !== undefined
        ? parsed.data.active
          ? 1
          : 0
        : existing.active;
    const nextPwHash =
      parsed.data.newPassword && parsed.data.newPassword.length >= 4
        ? await hashPassword(parsed.data.newPassword)
        : existing.password_hash;

    await c.env.DB.prepare(
      `UPDATE users
       SET display_name = ?, password_hash = ?, encrypted_api_key = ?, active = ?
       WHERE id = ?`,
    )
      .bind(nextDisplayName, nextPwHash, nextEncryptedKey, nextActive, id)
      .run();

    const updated = await c.env.DB.prepare("SELECT * FROM users WHERE id = ?")
      .bind(id)
      .first<UserRow>();
    return c.json(await toMemberSummary(updated!, appSecret));
  });

  app.delete("/api/admin/members/:id", async (c) => {
    const id = c.req.param("id");
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM campaigns WHERE workspace_id = ?").bind(id),
      c.env.DB.prepare("DELETE FROM groups WHERE workspace_id = ?").bind(id),
      c.env.DB.prepare("DELETE FROM word_replacements WHERE user_id = ?").bind(
        id,
      ),
      c.env.DB.prepare(
        "DELETE FROM users WHERE id = ? AND role = 'member'",
      ).bind(id),
    ]);
    return c.json({ ok: true });
  });

  // ---- Admin System AI Settings (Masked API Key — NEVER returns raw secret) ----

  app.get("/api/admin/settings", async (c) => {
    const cfg = await getConfigRow(c.env.DB);
    const providerQuery = c.req.query("provider");
    const activeProvider: AiProviderKind =
      providerQuery === "openrouter" || providerQuery === "gemini"
        ? providerQuery
        : cfg.provider;
    const plainKey = await getAdminProviderKey(
      cfg,
      activeProvider,
      c.get("appSecret"),
    );
    const payload: AdminSettings = {
      provider: activeProvider,
      model: cfg.model,
      variantCount: cfg.variant_count,
      dailyLimit: cfg.daily_limit ?? null,
      hasApiKey: Boolean(plainKey),
      apiKeyPreview: maskApiKey(plainKey),
    };
    return c.json(payload);
  });

  app.post("/api/admin/api-key", async (c) => {
    const schema = z.object({
      provider: providerSchema,
      apiKey: z.string().trim().min(1),
    });
    const parsed = schema.safeParse(await readJsonBody(c));
    if (!parsed.success) {
      return c.json({ error: "Vui lòng nhập khóa API trước khi lưu." }, 400);
    }

    const encrypted = await encryptSecret(
      parsed.data.apiKey,
      c.get("appSecret"),
    );
    if (parsed.data.provider === "openrouter") {
      await c.env.DB.prepare(
        "UPDATE system_config SET provider = 'openrouter', encrypted_key_openrouter = ? WHERE id = 1",
      )
        .bind(encrypted)
        .run();
    } else {
      await c.env.DB.prepare(
        "UPDATE system_config SET provider = 'gemini', encrypted_key_gemini = ? WHERE id = 1",
      )
        .bind(encrypted)
        .run();
    }

    try {
      const provider = buildProvider(
        parsed.data.provider,
        parsed.data.apiKey,
        "",
      );
      await provider.testConnection();
      const models = await provider.listModels();
      return c.json({
        connected: true,
        models,
        apiKeyPreview: maskApiKey(parsed.data.apiKey),
      });
    } catch (err) {
      const mapped = translateAiError(err);
      return c.json(
        { error: mapped.message },
        mapped.status as 400 | 401 | 429 | 500 | 502 | 504,
      );
    }
  });

  app.get("/api/admin/models", async (c) => {
    const cfg = await getConfigRow(c.env.DB);
    const qProvider = c.req.query("provider");
    const targetProvider: AiProviderKind =
      qProvider === "openrouter" || qProvider === "gemini"
        ? qProvider
        : cfg.provider;
    const key = await getAdminProviderKey(
      cfg,
      targetProvider,
      c.get("appSecret"),
    );
    if (!key) {
      return c.json({ models: [] });
    }
    try {
      const provider = buildProvider(targetProvider, key, "");
      const models = await provider.listModels();
      return c.json({ models });
    } catch (err) {
      const mapped = translateAiError(err);
      return c.json(
        { error: mapped.message },
        mapped.status as 400 | 401 | 429 | 500 | 502 | 504,
      );
    }
  });

  app.put("/api/admin/settings", async (c) => {
    const adminUser = c.get("user");
    const schema = z.object({
      provider: providerSchema,
      model: z.string().trim(),
      variantCount: z.number().int().min(1).max(5),
      dailyLimit: z.number().int().min(1).nullable(),
      newAdminPassword: z.string().trim().optional(),
    });
    const parsed = schema.safeParse(await readJsonBody(c));
    if (!parsed.success) {
      return c.json({ error: "Thông tin cài đặt không hợp lệ." }, 400);
    }

    await c.env.DB.prepare(
      `UPDATE system_config
       SET provider = ?, model = ?, variant_count = ?, daily_limit = ?
       WHERE id = 1`,
    )
      .bind(
        parsed.data.provider,
        parsed.data.model,
        parsed.data.variantCount,
        parsed.data.dailyLimit,
      )
      .run();

    if (
      parsed.data.newAdminPassword &&
      parsed.data.newAdminPassword.length >= 8
    ) {
      const nextHash = await hashPassword(parsed.data.newAdminPassword);
      await c.env.DB.batch([
        c.env.DB.prepare(
          "UPDATE system_config SET admin_password_hash = ? WHERE id = 1",
        ).bind(nextHash),
        c.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(
          nextHash,
          adminUser.id,
        ),
      ]);
    } else if (
      parsed.data.newAdminPassword &&
      parsed.data.newAdminPassword.length > 0
    ) {
      return c.json(
        { error: "Mật khẩu Admin mới phải có tối thiểu 8 ký tự." },
        400,
      );
    }

    return c.json({ ok: true });
  });

  // Return JSON 404 for any unknown /api/* route instead of falling through to SPA index.html
  app.all("/api/*", (c) =>
    c.json({ error: "API endpoint không tồn tại." }, 404),
  );

  // Fallback for non-API routes: delegate to Cloudflare Workers Static Assets
  app.all("*", async (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.notFound();
  });

  return app;
}
