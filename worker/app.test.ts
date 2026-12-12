import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createWorkerApp } from "./app";
import type { D1LikeDatabase, WorkerBindings } from "./d1Types";
import { initLocalSqliteForD1 } from "./nodeSqliteAdapter";

describe("Cloudflare Workers + D1 app & 5 security hardenings", () => {
  let sqlite: DatabaseSync;
  let db: D1LikeDatabase;
  let env: WorkerBindings;

  beforeEach(() => {
    sqlite = new DatabaseSync(":memory:");
    db = initLocalSqliteForD1(sqlite);
    env = {
      DB: db,
      APP_SECRET: "super-strong-app-secret-for-testing-32bytes!",
      ADMIN_PASSWORD: "StrongAdminPassword!2026",
    };
  });

  afterEach(() => {
    sqlite.close();
  });

  it("blocks requests when APP_SECRET or ADMIN_PASSWORD secret is missing", async () => {
    const app = createWorkerApp();

    const noAppSecret = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "admin", password: "x" }),
      },
      { DB: db, APP_SECRET: "", ADMIN_PASSWORD: "StrongAdminPassword!2026" },
    );
    expect(noAppSecret.status).toBe(500);

    const weakAdminPw = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "admin", password: "admin123" }),
      },
      { DB: db, APP_SECRET: env.APP_SECRET, ADMIN_PASSWORD: "" },
    );
    expect(weakAdminPw.status).toBe(500);
  });

  it("rate-limits brute-force login attempts via D1 (HTTP 429 on 5th failure)", async () => {
    const app = createWorkerApp();

    for (let i = 1; i <= 4; i += 1) {
      const res = await app.request(
        "/api/auth/login",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "cf-connecting-ip": "203.0.113.10",
          },
          body: JSON.stringify({ username: "admin", password: "wrong-password" }),
        },
        env,
      );
      expect(res.status).toBe(401);
      const errBody = (await res.json()) as { error: string };
      expect(errBody.error).toContain(
        "Liên hệ với admin Hiếu MKT Zalo sđt 0868 580 988 để cấp lại mật khẩu",
      );
    }

    const fifth = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.10",
        },
        body: JSON.stringify({ username: "admin", password: "wrong-password" }),
      },
      env,
    );
    expect(fifth.status).toBe(429);

    // Subsequent attempt even with correct password is still locked during cooldown
    const blockedGood = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.10",
        },
        body: JSON.stringify({
          username: "admin",
          password: "StrongAdminPassword!2026",
        }),
      },
      env,
    );
    expect(blockedGood.status).toBe(429);
  });

  it("masks Admin API key, removes /api/media, isolates per-member keys & runs post-AI replacements", async () => {
    const usedKeys: string[] = [];
    const mockFetch = async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const key = headers["x-goog-api-key"] ?? "";

      if (!url.includes(":generateContent")) {
        return new Response(
          JSON.stringify({
            models: [
              {
                name: "models/gemini-2.5-flash",
                supportedGenerationMethods: ["generateContent"],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      usedKeys.push(key);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      variants: [
                        "<ul><li>Thu nhập <strong>15tr</strong>, thưởng nóng nhất khu vực, hỗ trợ hồ sơ.</li></ul>",
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const app = createWorkerApp({ fetchFn: mockFetch });

    // 1. Admin logs in with strong secret password
    const adminLogin = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "admin",
          password: "StrongAdminPassword!2026",
        }),
      },
      env,
    );
    expect(adminLogin.status).toBe(200);
    const { token: adminToken } = (await adminLogin.json()) as { token: string };
    const adminHeaders = {
      Authorization: `Bearer ${adminToken}`,
      "Content-Type": "application/json",
    };

    // 2. Old /api/media endpoints are completely removed (404)
    const oldMedia = await app.request(
      "/api/campaigns/test/media",
      { headers: adminHeaders },
      env,
    );
    expect(oldMedia.status).toBe(404);

    // 3. Admin saves key -> GET /api/admin/settings returns ONLY masked preview, never raw key!
    const saveKeyRes = await app.request(
      "/api/admin/api-key",
      {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({ provider: "gemini", apiKey: "ADMIN-SECRET-KEY-9999" }),
      },
      env,
    );
    expect(saveKeyRes.status).toBe(200);

    const settingsRes = await app.request(
      "/api/admin/settings",
      { headers: adminHeaders },
      env,
    );
    const settingsBody = (await settingsRes.json()) as Record<string, unknown>;
    expect(settingsBody.hasApiKey).toBe(true);
    expect(settingsBody.apiKeyPreview).toBe("ADMIN••••9999");
    expect(settingsBody.apiKey).toBeUndefined();

    await app.request(
      "/api/admin/settings",
      {
        method: "PUT",
        headers: adminHeaders,
        body: JSON.stringify({
          provider: "gemini",
          model: "gemini-2.5-flash",
          variantCount: 2,
          dailyLimit: null,
        }),
      },
      env,
    );

    // 4. Create member Lan with her own API key
    const createLan = await app.request(
      "/api/admin/members",
      {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          username: "lan",
          displayName: "Nguyễn Lan",
          password: "lanpassword",
          apiKey: "LAN-SECRET-KEY-1111",
        }),
      },
      env,
    );
    expect(createLan.status).toBe(201);

    // 5. Lan logs in & generates variants -> uses LAN-SECRET-KEY-1111 & applies 7 default words
    const lanLogin = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "lan", password: "lanpassword" }),
      },
      env,
    );
    const { token: lanToken } = (await lanLogin.json()) as { token: string };
    const lanHeaders = {
      Authorization: `Bearer ${lanToken}`,
      "Content-Type": "application/json",
    };

    const lanCampaigns = (await (
      await app.request("/api/campaigns", { headers: lanHeaders }, env)
    ).json()) as Array<{ id: string }>;
    const cid = lanCampaigns[0]!.id;

    await app.request(
      `/api/campaigns/${cid}`,
      {
        method: "PUT",
        headers: lanHeaders,
        body: JSON.stringify({
          title: "Test Worker",
          hook: "<p>Tuyển gấp</p>",
          body: "<p>Thu nhập 15tr, thưởng nóng nhất</p>",
          cta: "<p>0868 580 988</p>",
        }),
      },
      env,
    );

    const genRes = await app.request(
      "/api/ai/generate",
      {
        method: "POST",
        headers: lanHeaders,
        body: JSON.stringify({
          campaignId: cid,
          parts: ["body"],
          count: 1,
          level: "medium",
        }),
      },
      env,
    );
    expect(genRes.status).toBe(200);
    expect(usedKeys).toEqual(["LAN-SECRET-KEY-1111"]);

    const variants = (await genRes.json()) as Array<{
      id: string;
      isOriginal: boolean;
      text: string;
    }>;
    const aiVariant = variants.find((v) => !v.isOriginal)!;
    expect(aiVariant.text).toContain("T.h.u n.h.ậ.p");
    expect(aiVariant.text).toContain("t.h.ư.ở.n.g");
    expect(aiVariant.text).toContain("n.ó.n.g");
    expect(aiVariant.text).toContain("n.h.ấ.t");
    expect(aiVariant.text).toContain("h.ồ s.ơ");

    // 6. Member Lan changes her own password -> Admin can see the updated password (stored AES-256-GCM encrypted in D1!)
    const changePwRes = await app.request(
      "/api/auth/password",
      {
        method: "PUT",
        headers: lanHeaders,
        body: JSON.stringify({
          currentPassword: "lanpassword",
          newPassword: "LanNewPass#2026",
        }),
      },
      env,
    );
    expect(changePwRes.status).toBe(200);

    // Verify new password works on login
    const relogin = await app.request(
      "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "lan", password: "LanNewPass#2026" }),
      },
      env,
    );
    expect(relogin.status).toBe(200);

    // Verify Admin sees Lan's newly changed password via /api/admin/members
    const membersRes = await app.request(
      "/api/admin/members",
      { headers: adminHeaders },
      env,
    );
    const members = (await membersRes.json()) as Array<{
      username: string;
      password: string;
    }>;
    const lanMember = members.find((m) => m.username === "lan");
    expect(lanMember?.password).toBe("LanNewPass#2026");

    // Verify D1 stores ciphertext, NEVER plaintext
    const rawRow = await db
      .prepare("SELECT encrypted_password FROM users WHERE username = 'lan'")
      .first<{ encrypted_password: string }>();
    expect(rawRow?.encrypted_password).toMatch(/^v1:/);
    expect(rawRow?.encrypted_password).not.toContain("LanNewPass#2026");

    // 7. Duplicate case-insensitive word rule is blocked cleanly (HTTP 409)
    const dupWordRes = await app.request(
      "/api/word-replacements",
      {
        method: "POST",
        headers: lanHeaders,
        body: JSON.stringify({
          originalWord: "thưởng",
          replacementWord: "t.h.ư.ở.n.g",
        }),
      },
      env,
    );
    expect(dupWordRes.status).toBe(409);

    // 8. Manual edit on a variant automatically applies word replacements & returns report
    const editRes = await app.request(
      `/api/variants/${aiVariant.id}`,
      {
        method: "PUT",
        headers: lanHeaders,
        body: JSON.stringify({
          text: "<p>THƯỞNG cao và lương ổn định</p>",
        }),
      },
      env,
    );
    expect(editRes.status).toBe(200);
    const editData = (await editRes.json()) as {
      variants: Array<{ id: string; text: string }>;
      replacementsApplied: Array<{ from: string; to: string; count: number }>;
    };
    const editedItem = editData.variants.find((v) => v.id === aiVariant.id)!;
    expect(editedItem.text).toBe("<p>T.H.Ư.Ở.N.G cao và l.ư.ơ.n.g ổn định</p>");
    expect(editData.replacementsApplied).toEqual([
      { from: "THƯỞNG", to: "T.H.Ư.Ở.N.G", count: 1 },
      { from: "lương", to: "l.ư.ơ.n.g", count: 1 },
    ]);

    // 9. Explicit campaign save with applyReplacements=true applies replacements & returns report
    const explicitSave = await app.request(
      `/api/campaigns/${cid}`,
      {
        method: "PUT",
        headers: lanHeaders,
        body: JSON.stringify({
          title: "Test Worker",
          hook: "<h1><strong>TUYỂN GẤP THƯỞNG NÓNG</strong></h1>",
          body: "<p>Thu&nbsp;nhập 15tr</p>",
          cta: "<p>Hồ sơ đơn giản</p>",
          applyReplacements: true,
        }),
      },
      env,
    );
    expect(explicitSave.status).toBe(200);
    const savedCampaign = (await explicitSave.json()) as {
      hook: string;
      body: string;
      cta: string;
      replacementsApplied: Array<{ from: string; to: string; count: number }>;
    };
    expect(savedCampaign.hook).toContain("T.H.Ư.Ở.N.G N.Ó.N.G");
    expect(savedCampaign.body).toContain("T.h.u n.h.ậ.p");
    expect(savedCampaign.cta).toContain("H.ồ s.ơ");
    expect(savedCampaign.replacementsApplied.length).toBeGreaterThanOrEqual(4);

    // 10. Persistent posting progress survives reloads via D1
    const saveProgress = await app.request(
      `/api/posting-state/${cid}`,
      {
        method: "PUT",
        headers: lanHeaders,
        body: JSON.stringify({
          currentGroupId: "grp-12",
          currentIndex: 11,
          limitCount: 30,
          stepStatuses: { "grp-1": "done", "grp-2": "skipped" },
        }),
      },
      env,
    );
    expect(saveProgress.status).toBe(200);

    const latestProgress = (await (
      await app.request("/api/posting-state", { headers: lanHeaders }, env)
    ).json()) as {
      state: {
        campaignId: string;
        currentGroupId: string;
        currentIndex: number;
        limitCount: number | null;
        stepStatuses: Record<string, string>;
      };
    };
    expect(latestProgress.state).toMatchObject({
      campaignId: cid,
      currentGroupId: "grp-12",
      currentIndex: 11,
      limitCount: 30,
      stepStatuses: { "grp-1": "done", "grp-2": "skipped" },
    });

    await app.request(
      `/api/posting-state/${cid}`,
      { method: "DELETE", headers: lanHeaders },
      env,
    );
    const clearedProgress = (await (
      await app.request(
        `/api/posting-state/${cid}`,
        { headers: lanHeaders },
        env,
      )
    ).json()) as { state: unknown };
    expect(clearedProgress.state).toBeNull();
  });
});
