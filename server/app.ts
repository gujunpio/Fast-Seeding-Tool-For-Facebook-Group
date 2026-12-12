import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { extname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  AiProviderError,
  DEFAULT_PROMPT_CONTENT,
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
  type AiProviderKind,
  type AuthUser,
  type Campaign,
  type MediaAsset,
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
  loadOrCreateMasterKey,
  maskApiKey,
  verifyPassword,
  verifySessionToken,
} from "./cryptoVault";
import { seedDefaultWordReplacementsForUser } from "./db";

interface SystemConfigRow {
  provider: AiProviderKind;
  encrypted_key_gemini: string;
  encrypted_key_openrouter: string;
  model: string;
  variant_count: number;
  daily_limit: number | null;
  prompt_content: string;
  admin_password_hash: string;
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  encrypted_password: string;
  role: UserRole;
  encrypted_api_key: string;
  prompt_content: string;
  word_library_seeded: number;
  active: number;
  created_at: string;
}

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

export interface CreateAppOptions {
  db: DatabaseSync;
  dataDir: string;
  distDir?: string;
  fetchFn?: HttpFetchFn;
}

export function createApp(options: CreateAppOptions) {
  const { db, dataDir, distDir, fetchFn } = options;
  const masterKey = loadOrCreateMasterKey(dataDir);
  const uploadsDir = join(dataDir, "uploads");
  mkdirSync(uploadsDir, { recursive: true });

  const app = new Hono<{ Variables: { user: UserRow } }>();

  function getConfigRow(): SystemConfigRow {
    return db
      .prepare("SELECT * FROM system_config WHERE id = 1")
      .get() as unknown as SystemConfigRow;
  }

  function getAdminProviderKey(
    cfg: SystemConfigRow,
    provider: AiProviderKind,
  ): string {
    const raw =
      provider === "openrouter"
        ? cfg.encrypted_key_openrouter
        : cfg.encrypted_key_gemini;
    return decryptSecret(raw, masterKey);
  }

  /**
   * Resolves the exact API key for a logged-in user:
   * - Admin uses the Admin provider key configured in Settings.
   * - Member STRICTLY uses their own Admin-assigned per-member API key
   *   (never falls back to Admin's key, ensuring 100% per-member cost isolation).
   */
  function resolveApiKeyForUser(user: UserRow, cfg: SystemConfigRow): string {
    if (user.role === "admin") {
      return getAdminProviderKey(cfg, cfg.provider);
    }
    return decryptSecret(user.encrypted_api_key, masterKey);
  }

  function toAuthUser(user: UserRow, cfg: SystemConfigRow): AuthUser {
    return {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      role: user.role,
      hasApiKey: Boolean(resolveApiKeyForUser(user, cfg)),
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

  function authenticateRequest(c: Context): UserRow | null {
    const auth = c.req.header("authorization") ?? "";
    if (!auth.toLowerCase().startsWith("bearer ")) return null;
    const token = auth.slice(7).trim();
    const claims = verifySessionToken(token, masterKey);
    if (!claims) return null;

    const user = db
      .prepare("SELECT * FROM users WHERE id = ? AND active = 1")
      .get(claims.userId) as unknown as UserRow | undefined;

    return user ?? null;
  }

  function listEnabledWordRules(userId: string): WordReplacement[] {
    const rows = db
      .prepare(
        `SELECT id, original_word, replacement_word, enabled, updated_at
         FROM word_replacements
         WHERE user_id = ? AND enabled = 1
         ORDER BY rowid ASC`,
      )
      .all(userId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      originalWord: String(r.original_word),
      replacementWord: String(r.replacement_word),
      enabled: Number(r.enabled) === 1,
      updatedAt: String(r.updated_at),
    }));
  }

  function listVariantsForCampaign(campaignId: string): Variant[] {
    const rows = db
      .prepare(
        `SELECT id, campaign_id, part, text, is_original, approved, warnings
         FROM variants
         WHERE campaign_id = ?
         ORDER BY is_original DESC, rowid ASC`,
      )
      .all(campaignId) as Array<Record<string, unknown>>;

    return rows.map((r) => {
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

  function recheckPartWarnings(
    userId: string,
    campaignId: string,
    part: VariantPart,
    sourceHtml: string,
  ): void {
    const rules = listEnabledWordRules(userId);
    const partVariants = listVariantsForCampaign(campaignId).filter(
      (v) => v.part === part,
    );
    const warningsMap = evaluatePartVariants(sourceHtml, partVariants, rules);
    const updateStmt = db.prepare(
      "UPDATE variants SET warnings = ? WHERE id = ?",
    );
    for (const v of partVariants) {
      updateStmt.run(JSON.stringify(warningsMap.get(v.id) ?? []), v.id);
    }
  }

  // ==================== UNIFIED AUTH ROUTES ====================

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

    const user = db
      .prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE")
      .get(username) as unknown as UserRow | undefined;

    if (!user || !verifyPassword(password, user.password_hash)) {
      return c.json(
        {
          error:
            "Tên đăng nhập hoặc mật khẩu không đúng. Liên hệ với admin Hiếu MKT Zalo sđt 0868 580 988 để cấp lại mật khẩu.",
        },
        401,
      );
    }

    if (user.active !== 1) {
      return c.json(
        { error: "Tài khoản này đang bị tạm khóa. Vui lòng liên hệ Admin." },
        403,
      );
    }

    const cfg = getConfigRow();
    const token = createSessionToken(user.id, user.role, masterKey);
    return c.json({
      token,
      user: toAuthUser(user, cfg),
    });
  });

  // Public image file serving for <img> tags (UUID-unguessable)
  app.get("/api/media/:id/file", (c) => {
    const id = c.req.param("id");
    const row = db
      .prepare("SELECT mime_type, stored_name FROM media_files WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return c.notFound();
    const filePath = join(uploadsDir, String(row.stored_name));
    if (!existsSync(filePath)) return c.notFound();
    const buf = readFileSync(filePath);
    return new Response(buf, {
      headers: {
        "Content-Type": String(row.mime_type),
        "Cache-Control": "private, max-age=86400",
      },
    });
  });

  // Require authenticated user for all remaining /api/* endpoints
  app.use("/api/*", async (c, next) => {
    if (
      c.req.path === "/api/auth/login" ||
      /^\/api\/media\/[^/]+\/file$/.test(c.req.path)
    ) {
      return next();
    }
    const user = authenticateRequest(c);
    if (!user) {
      return c.json(
        { error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." },
        401,
      );
    }
    c.set("user", user);
    return next();
  });

  app.get("/api/auth/me", (c) => {
    const user = c.get("user");
    const cfg = getConfigRow();
    return c.json({ user: toAuthUser(user, cfg) });
  });

  // ==================== AUTHENTICATED MEMBER & ADMIN WORKSPACE ROUTES ====================

  app.get("/api/config/public", (c) => {
    const user = c.get("user");
    const cfg = getConfigRow();
    const userApiKey = resolveApiKeyForUser(user, cfg);
    const payload: PublicConfig = {
      provider: cfg.provider,
      model: cfg.model,
      variantCount: cfg.variant_count,
      dailyLimit: cfg.daily_limit ?? null,
      aiReady: Boolean(userApiKey && cfg.model.trim()),
    };
    return c.json(payload);
  });

  app.get("/api/campaigns", (c) => {
    const ws = c.get("user").id;
    let rows = db
      .prepare(
        `SELECT id, workspace_id, title, hook, body, cta, updated_at
         FROM campaigns
         WHERE workspace_id = ?
         ORDER BY updated_at DESC`,
      )
      .all(ws) as Array<Record<string, unknown>>;

    if (rows.length === 0) {
      const id = randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO campaigns (id, workspace_id, title, hook, body, cta, updated_at)
         VALUES (?, ?, ?, '', '', '', ?)`,
      ).run(id, ws, "Chiến dịch tuyển dụng", now);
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
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO campaigns (id, workspace_id, title, hook, body, cta, updated_at)
       VALUES (?, ?, ?, '', '', '', ?)`,
    ).run(id, ws, title, now);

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

    const res = db
      .prepare(
        `UPDATE campaigns
         SET title = ?, hook = ?, body = ?, cta = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      )
      .run(parsed.data.title, cleanHook, cleanBody, cleanCta, now, id, ws);

    if (res.changes === 0) {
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

  app.get("/api/campaigns/:id/variants", (c) => {
    const ws = c.get("user").id;
    const id = c.req.param("id");
    const owns = db
      .prepare("SELECT id FROM campaigns WHERE id = ? AND workspace_id = ?")
      .get(id, ws);
    if (!owns) {
      return c.json({ error: "Không tìm thấy chiến dịch." }, 404);
    }
    return c.json(listVariantsForCampaign(id));
  });

  app.put("/api/variants/:id", async (c) => {
    const ws = c.get("user").id;
    const variantId = c.req.param("id");
    const body = await readJsonBody(c);
    const existing = db
      .prepare(
        `SELECT v.*
         FROM variants v
         JOIN campaigns c ON c.id = v.campaign_id
         WHERE v.id = ? AND c.workspace_id = ?`,
      )
      .get(variantId, ws) as Record<string, unknown> | undefined;

    if (!existing) {
      return c.json({ error: "Không tìm thấy biến thể." }, 404);
    }

    const campaignId = String(existing.campaign_id);
    const part = String(existing.part) as VariantPart;

    if (typeof body.approved === "boolean") {
      db.prepare("UPDATE variants SET approved = ? WHERE id = ?").run(
        body.approved ? 1 : 0,
        variantId,
      );
    }

    if (typeof body.text === "string") {
      const clean = sanitizeEditorHtml(body.text);
      db.prepare("UPDATE variants SET text = ? WHERE id = ?").run(
        clean,
        variantId,
      );

      const campaignRow = db
        .prepare("SELECT hook, body, cta FROM campaigns WHERE id = ?")
        .get(campaignId) as Record<string, unknown> | undefined;
      if (campaignRow) {
        const sourceHtml = String(campaignRow[part] ?? "");
        recheckPartWarnings(ws, campaignId, part, sourceHtml);
      }
    }

    return c.json(listVariantsForCampaign(campaignId));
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

    const campaignRow = db
      .prepare(
        "SELECT id, hook, body, cta FROM campaigns WHERE id = ? AND workspace_id = ?",
      )
      .get(parsed.data.campaignId, ws) as Record<string, unknown> | undefined;

    if (!campaignRow) {
      return c.json({ error: "Không tìm thấy chiến dịch." }, 404);
    }

    const cfg = getConfigRow();
    const apiKey = resolveApiKeyForUser(user, cfg);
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
    const wordRules = listEnabledWordRules(user.id);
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
        db.prepare("UPDATE variants SET text = ? WHERE id = ?").run(
          first,
          parsed.data.regenerateVariantId,
        );
        recheckPartWarnings(user.id, parsed.data.campaignId, part, sourceHtml);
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

          db.prepare(
            "DELETE FROM variants WHERE campaign_id = ? AND part = ?",
          ).run(parsed.data.campaignId, part);

          const draftItems: Variant[] = [
            {
              id: randomUUID(),
              campaignId: parsed.data.campaignId,
              part,
              text: sourceHtml,
              isOriginal: true,
              approved: true,
              warnings: [],
            },
            ...generated.map((text) => ({
              id: randomUUID(),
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
          const insertStmt = db.prepare(
            `INSERT INTO variants (id, campaign_id, part, text, is_original, approved, warnings)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          );
          for (const item of draftItems) {
            const warnings = warningsMap.get(item.id) ?? [];
            insertStmt.run(
              item.id,
              item.campaignId,
              item.part,
              item.text,
              item.isOriginal ? 1 : 0,
              item.approved ? 1 : 0,
              JSON.stringify(warnings),
            );
          }
        }
      }

      return c.json(listVariantsForCampaign(parsed.data.campaignId));
    } catch (err) {
      const mapped = translateAiError(err);
      return c.json(
        { error: mapped.message },
        mapped.status as 400 | 401 | 429 | 500 | 502 | 504,
      );
    }
  });

  // Simplified Groups API (scoped per logged-in user account)
  app.get("/api/groups", (c) => {
    const ws = c.get("user").id;
    const rows = db
      .prepare(
        `SELECT id, workspace_id, url, slug, created_at
         FROM groups
         WHERE workspace_id = ?
         ORDER BY rowid ASC`,
      )
      .all(ws) as Array<Record<string, unknown>>;

    const list: SimpleGroup[] = rows.map((r) => ({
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

    const existingRows = db
      .prepare("SELECT url FROM groups WHERE workspace_id = ?")
      .all(ws) as Array<Record<string, unknown>>;
    const existingSet = new Set(existingRows.map((r) => String(r.url)));

    const parsed = parseGroupLinks(rawText, existingSet);
    const insertStmt = db.prepare(
      `INSERT OR IGNORE INTO groups (id, workspace_id, url, slug, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const now = new Date().toISOString();
    let inserted = 0;

    for (const item of parsed.validGroups) {
      const res = insertStmt.run(randomUUID(), ws, item.url, item.slug, now);
      if (res.changes > 0) inserted += 1;
    }

    return c.json({
      inserted,
      duplicates: parsed.duplicateCount,
      invalidCount: parsed.invalidLines.length,
    });
  });

  app.delete("/api/groups/:id", (c) => {
    const ws = c.get("user").id;
    const id = c.req.param("id");
    db.prepare("DELETE FROM groups WHERE id = ? AND workspace_id = ?").run(
      id,
      ws,
    );
    return c.json({ ok: true });
  });

  app.delete("/api/groups", (c) => {
    const ws = c.get("user").id;
    db.prepare("DELETE FROM groups WHERE workspace_id = ?").run(ws);
    return c.json({ ok: true });
  });

  // Campaign Media API
  app.get("/api/campaigns/:id/media", (c) => {
    const campaignId = c.req.param("id");
    const rows = db
      .prepare(
        `SELECT id, campaign_id, file_name, mime_type, use_count
         FROM media_files
         WHERE campaign_id = ?
         ORDER BY use_count ASC, rowid ASC`,
      )
      .all(campaignId) as Array<Record<string, unknown>>;

    const items: MediaAsset[] = rows.map((r) => ({
      id: String(r.id),
      campaignId: String(r.campaign_id),
      fileName: String(r.file_name),
      mimeType: String(r.mime_type),
      useCount: Number(r.use_count),
      url: `/api/media/${String(r.id)}/file`,
    }));
    return c.json(items);
  });

  app.post("/api/campaigns/:id/media", async (c) => {
    const campaignId = c.req.param("id");
    const formData = await c.req.formData();
    const files = formData.getAll("files");
    const now = new Date().toISOString();
    let added = 0;

    for (const entry of files) {
      if (!(entry instanceof File)) continue;
      if (!entry.type.startsWith("image/")) continue;
      const id = randomUUID();
      const safeName =
        entry.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "image.png";
      const storedName = `${id}-${safeName}`;
      const bytes = Buffer.from(await entry.arrayBuffer());
      writeFileSync(join(uploadsDir, storedName), bytes);

      db.prepare(
        `INSERT INTO media_files (id, campaign_id, file_name, mime_type, stored_name, use_count, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
      ).run(id, campaignId, entry.name, entry.type, storedName, now);
      added += 1;
    }

    return c.json({ added });
  });

  app.post("/api/media/:id/use", (c) => {
    const id = c.req.param("id");
    db.prepare(
      "UPDATE media_files SET use_count = use_count + 1 WHERE id = ?",
    ).run(id);
    return c.json({ ok: true });
  });

  app.delete("/api/media/:id", (c) => {
    const id = c.req.param("id");
    const row = db
      .prepare("SELECT stored_name FROM media_files WHERE id = ?")
      .get(id) as Record<string, unknown> | undefined;
    if (row) {
      const filePath = join(uploadsDir, String(row.stored_name));
      if (existsSync(filePath)) {
        try {
          unlinkSync(filePath);
        } catch {
          // ignore
        }
      }
      db.prepare("DELETE FROM media_files WHERE id = ?").run(id);
    }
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
    db.prepare("UPDATE users SET prompt_content = ? WHERE id = ?").run(
      content,
      user.id,
    );
    return c.json({ content });
  });

  app.post("/api/prompt/reset", (c) => {
    const user = c.get("user");
    db.prepare("UPDATE users SET prompt_content = ? WHERE id = ?").run(
      DEFAULT_PROMPT_CONTENT,
      user.id,
    );
    return c.json({ content: DEFAULT_PROMPT_CONTENT });
  });

  app.get("/api/word-replacements", (c) => {
    const user = c.get("user");
    const rows = db
      .prepare(
        `SELECT id, original_word, replacement_word, enabled, updated_at
         FROM word_replacements
         WHERE user_id = ?
         ORDER BY rowid ASC`,
      )
      .all(user.id) as Array<Record<string, unknown>>;
    const items: WordReplacement[] = rows.map((r) => ({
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
      id: randomUUID(),
      originalWord: parsed.data.originalWord,
      replacementWord: parsed.data.replacementWord,
      enabled: true,
      updatedAt: new Date().toISOString(),
    };
    db.prepare(
      `INSERT INTO word_replacements (id, user_id, original_word, replacement_word, enabled, updated_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
    ).run(
      item.id,
      user.id,
      item.originalWord,
      item.replacementWord,
      item.updatedAt,
    );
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
    const res = db
      .prepare(
        `UPDATE word_replacements
         SET original_word = ?, replacement_word = ?, enabled = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        parsed.data.originalWord,
        parsed.data.replacementWord,
        parsed.data.enabled ? 1 : 0,
        updatedAt,
        id,
        user.id,
      );
    if (res.changes === 0) {
      return c.json({ error: "Không tìm thấy từ thay thế." }, 404);
    }
    return c.json({
      id,
      ...parsed.data,
      updatedAt,
    });
  });

  app.delete("/api/word-replacements/:id", (c) => {
    const user = c.get("user");
    const id = c.req.param("id");
    db.prepare("DELETE FROM word_replacements WHERE id = ? AND user_id = ?").run(
      id,
      user.id,
    );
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

  // ---- Member Account & Per-Member API Key Management ----

  function toMemberSummary(row: UserRow): MemberAccountSummary {
    const plainKey = decryptSecret(row.encrypted_api_key, masterKey);
    const plainPassword = decryptSecret(row.encrypted_password ?? "", masterKey);
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      active: row.active === 1,
      hasApiKey: Boolean(plainKey),
      apiKeyPreview: maskApiKey(plainKey),
      password: plainPassword,
      createdAt: row.created_at,
    };
  }

  app.get("/api/admin/members", (c) => {
    const rows = db
      .prepare(
        "SELECT * FROM users WHERE role = 'member' ORDER BY created_at DESC",
      )
      .all() as unknown as UserRow[];
    return c.json(rows.map(toMemberSummary));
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

    const exists = db
      .prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE")
      .get(parsed.data.username);
    if (exists) {
      return c.json({ error: "Tên đăng nhập này đã tồn tại." }, 409);
    }

    const rawKey = parsed.data.apiKey ?? "";
    if (rawKey) {
      const cfg = getConfigRow();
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

    const id = randomUUID();
    const now = new Date().toISOString();
    const encryptedKey = rawKey ? encryptSecret(rawKey, masterKey) : "";
    const encryptedPw = encryptSecret(parsed.data.password, masterKey);

    db.prepare(
      `INSERT INTO users (id, username, display_name, password_hash, encrypted_password, role, encrypted_api_key, prompt_content, word_library_seeded, active, created_at)
       VALUES (?, ?, ?, ?, ?, 'member', ?, ?, 0, 1, ?)`,
    ).run(
      id,
      parsed.data.username,
      parsed.data.displayName,
      hashPassword(parsed.data.password),
      encryptedPw,
      encryptedKey,
      DEFAULT_PROMPT_CONTENT,
      now,
    );
    seedDefaultWordReplacementsForUser(db, id);

    const created = db
      .prepare("SELECT * FROM users WHERE id = ?")
      .get(id) as unknown as UserRow;
    return c.json(toMemberSummary(created), 201);
  });

  app.put("/api/admin/members/:id", async (c) => {
    const id = c.req.param("id");
    const existing = db
      .prepare("SELECT * FROM users WHERE id = ? AND role = 'member'")
      .get(id) as unknown as UserRow | undefined;
    if (!existing) {
      return c.json({ error: "Không tìm thấy tài khoản thành viên." }, 404);
    }

    const schema = z.object({
      displayName: z.string().trim().min(1).max(80).optional(),
      newPassword: z.string().trim().optional(),
      apiKey: z.string().trim().optional(), // undefined = keep current; non-empty = verify & replace
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(await readJsonBody(c));
    if (!parsed.success) {
      return c.json({ error: "Thông tin cập nhật không hợp lệ." }, 400);
    }

    let nextEncryptedKey = existing.encrypted_api_key;
    if (parsed.data.apiKey !== undefined && parsed.data.apiKey.length > 0) {
      const cfg = getConfigRow();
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
      nextEncryptedKey = encryptSecret(parsed.data.apiKey, masterKey);
    }

    const nextDisplayName = parsed.data.displayName ?? existing.display_name;
    const nextActive =
      parsed.data.active !== undefined
        ? parsed.data.active
          ? 1
          : 0
        : existing.active;
    const hasNewPw =
      Boolean(parsed.data.newPassword) && parsed.data.newPassword!.length >= 4;
    const nextPwHash = hasNewPw
      ? hashPassword(parsed.data.newPassword!)
      : existing.password_hash;
    const nextEncryptedPw = hasNewPw
      ? encryptSecret(parsed.data.newPassword!, masterKey)
      : (existing.encrypted_password ?? "");

    db.prepare(
      `UPDATE users
       SET display_name = ?, password_hash = ?, encrypted_password = ?, encrypted_api_key = ?, active = ?
       WHERE id = ?`,
    ).run(
      nextDisplayName,
      nextPwHash,
      nextEncryptedPw,
      nextEncryptedKey,
      nextActive,
      id,
    );

    const updated = db
      .prepare("SELECT * FROM users WHERE id = ?")
      .get(id) as unknown as UserRow;
    return c.json(toMemberSummary(updated));
  });

  app.delete("/api/admin/members/:id", (c) => {
    const id = c.req.param("id");
    db.prepare("DELETE FROM campaigns WHERE workspace_id = ?").run(id);
    db.prepare("DELETE FROM groups WHERE workspace_id = ?").run(id);
    db.prepare("DELETE FROM word_replacements WHERE user_id = ?").run(id);
    db.prepare("DELETE FROM users WHERE id = ? AND role = 'member'").run(id);
    return c.json({ ok: true });
  });

  // ---- Admin System AI Settings ----

  app.get("/api/admin/settings", (c) => {
    const cfg = getConfigRow();
    const providerQuery = c.req.query("provider");
    const activeProvider: AiProviderKind =
      providerQuery === "openrouter" || providerQuery === "gemini"
        ? providerQuery
        : cfg.provider;
    const plainKey = getAdminProviderKey(cfg, activeProvider);
    return c.json({
      provider: activeProvider,
      model: cfg.model,
      variantCount: cfg.variant_count,
      dailyLimit: cfg.daily_limit ?? null,
      hasApiKey: Boolean(plainKey),
      apiKeyPreview: maskApiKey(plainKey),
    });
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

    const encrypted = encryptSecret(parsed.data.apiKey, masterKey);
    if (parsed.data.provider === "openrouter") {
      db.prepare(
        "UPDATE system_config SET provider = 'openrouter', encrypted_key_openrouter = ? WHERE id = 1",
      ).run(encrypted);
    } else {
      db.prepare(
        "UPDATE system_config SET provider = 'gemini', encrypted_key_gemini = ? WHERE id = 1",
      ).run(encrypted);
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
    const cfg = getConfigRow();
    const qProvider = c.req.query("provider");
    const targetProvider: AiProviderKind =
      qProvider === "openrouter" || qProvider === "gemini"
        ? qProvider
        : cfg.provider;
    const key = getAdminProviderKey(cfg, targetProvider);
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

    db.prepare(
      `UPDATE system_config
       SET provider = ?, model = ?, variant_count = ?, daily_limit = ?
       WHERE id = 1`,
    ).run(
      parsed.data.provider,
      parsed.data.model,
      parsed.data.variantCount,
      parsed.data.dailyLimit,
    );

    if (parsed.data.newAdminPassword && parsed.data.newAdminPassword.length >= 4) {
      const nextHash = hashPassword(parsed.data.newAdminPassword);
      db.prepare(
        "UPDATE system_config SET admin_password_hash = ? WHERE id = 1",
      ).run(nextHash);
      db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
        nextHash,
        adminUser.id,
      );
    }

    return c.json({ ok: true });
  });

  // ==================== STATIC SPA SERVING (PRODUCTION) ====================
  if (distDir && existsSync(distDir)) {
    app.get("*", (c) => {
      const reqPath = c.req.path === "/" ? "/index.html" : c.req.path;
      const safeRel = reqPath.replace(/^\/+/, "").replace(/\.\./g, "");
      let candidate = join(distDir, safeRel);
      if (!existsSync(candidate) || safeRel === "") {
        candidate = join(distDir, "index.html");
      }
      if (!existsSync(candidate)) {
        return c.notFound();
      }
      const ext = extname(candidate).toLowerCase();
      const mime = MIME_BY_EXT[ext] ?? "application/octet-stream";
      return new Response(readFileSync(candidate), {
        headers: { "Content-Type": mime },
      });
    });
  }

  return app;
}
