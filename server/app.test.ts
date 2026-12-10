import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openAppDatabase } from "./db";

describe("Team WebApp per-member auth & per-member API key routing", () => {
  let tempDir: string;
  let db: DatabaseSync;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "rpa-webapp-auth-"));
    db = openAppDatabase(tempDir);
  });

  afterEach(() => {
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("blocks unauthenticated API access with HTTP 401", async () => {
    const app = createApp({ db, dataDir: tempDir });
    expect((await app.request("/api/campaigns")).status).toBe(401);
    expect((await app.request("/api/groups")).status).toBe(401);
    expect((await app.request("/api/admin/members")).status).toBe(401);
  });

  it("allows Admin to create team members with individual API keys and routes each member's AI calls strictly through their own key", async () => {
    const usedApiKeysInGenerate: string[] = [];
    const sentPromptsInGenerate: string[] = [];

    const mockFetch = async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const usedKey = headers["x-goog-api-key"] ?? "";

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

      usedApiKeysInGenerate.push(usedKey);
      sentPromptsInGenerate.push(String(init?.body ?? ""));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      variants: [
                        "<ul><li>Thu nhập <strong>12tr</strong> + thưởng nóng, hỗ trợ hồ sơ.</li></ul>",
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

    const app = createApp({ db, dataDir: tempDir, fetchFn: mockFetch });

    // 1. Admin logs in
    const adminLogin = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    expect(adminLogin.status).toBe(200);
    const { token: adminToken } = (await adminLogin.json()) as { token: string };
    const adminHeaders = {
      Authorization: `Bearer ${adminToken}`,
      "Content-Type": "application/json",
    };

    // 2. Admin configures global model + word replacement
    await app.request("/api/admin/api-key", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ provider: "gemini", apiKey: "ADMIN-KEY-000" }),
    });
    await app.request("/api/admin/settings", {
      method: "PUT",
      headers: adminHeaders,
      body: JSON.stringify({
        provider: "gemini",
        model: "gemini-2.5-flash",
        variantCount: 2,
        dailyLimit: null,
      }),
    });

    // Admin has the 7 default word replacements seeded automatically
    const adminWords = (await (
      await app.request("/api/word-replacements", { headers: adminHeaders })
    ).json()) as Array<{ originalWord: string }>;
    expect(adminWords.map((w) => w.originalWord)).toEqual([
      "Thưởng",
      "Lương",
      "Thu Nhập",
      "Hồ Sơ",
      "Tiền",
      "Nóng",
      "Nhất",
    ]);

    // 3. Admin creates Member Lan (with her own key) and Member Minh (without key yet)
    const createLan = await app.request("/api/admin/members", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        username: "lan",
        displayName: "Nguyễn Thị Lan",
        password: "lanpassword",
        apiKey: "LAN-KEY-111",
      }),
    });
    expect(createLan.status).toBe(201);
    const lanSummary = (await createLan.json()) as {
      hasApiKey: boolean;
      apiKeyPreview: string;
    };
    expect(lanSummary.hasApiKey).toBe(true);
    expect(lanSummary.apiKeyPreview).toContain("••••");
    expect(lanSummary.apiKeyPreview).not.toContain("LAN-KEY-111");

    const createMinh = await app.request("/api/admin/members", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        username: "minh",
        displayName: "Trần Văn Minh",
        password: "minhpassword",
      }),
    });
    expect(createMinh.status).toBe(201);

    // 4. Member Lan logs in -> cannot access /api/admin/* -> generates variants using LAN-KEY-111
    const lanLogin = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "lan", password: "lanpassword" }),
    });
    expect(lanLogin.status).toBe(200);
    const { token: lanToken } = (await lanLogin.json()) as { token: string };
    const lanHeaders = {
      Authorization: `Bearer ${lanToken}`,
      "Content-Type": "application/json",
    };

    expect(
      (await app.request("/api/admin/settings", { headers: lanHeaders })).status,
    ).toBe(403);

    // Member Lan has her own Prompt and her own 7 default word replacements
    const lanWords = (await (
      await app.request("/api/word-replacements", { headers: lanHeaders })
    ).json()) as Array<{ originalWord: string }>;
    expect(lanWords).toHaveLength(7);

    const lanSavePrompt = await app.request("/api/prompt", {
      method: "PUT",
      headers: lanHeaders,
      body: JSON.stringify({
        content: "PROMPT_RIENG_CUA_LAN: viết {n} biến thể từ {text}",
      }),
    });
    expect(lanSavePrompt.status).toBe(200);

    const lanCampaigns = (await (
      await app.request("/api/campaigns", { headers: lanHeaders })
    ).json()) as Array<{ id: string }>;
    const lanCampaignId = lanCampaigns[0]!.id;

    await app.request(`/api/campaigns/${lanCampaignId}`, {
      method: "PUT",
      headers: lanHeaders,
      body: JSON.stringify({
        title: "Tuyển dụng của Lan",
        hook: "<p>Tuyển gấp</p>",
        body: "<p>Lương 12tr + thưởng</p>",
        cta: "<p>Liên hệ 0912345678</p>",
      }),
    });

    const lanGen = await app.request("/api/ai/generate", {
      method: "POST",
      headers: lanHeaders,
      body: JSON.stringify({
        campaignId: lanCampaignId,
        parts: ["body"],
        count: 1,
        level: "medium",
        emojiParts: ["body"],
      }),
    });
    expect(lanGen.status).toBe(200);
    const lanVariants = (await lanGen.json()) as Array<{
      isOriginal: boolean;
      text: string;
    }>;
    // Proof 1: Lan's AI call used LAN-KEY-111, NEVER ADMIN-KEY-000!
    expect(usedApiKeysInGenerate).toEqual(["LAN-KEY-111"]);
    // Proof 2: Lan's custom personal prompt + auto-emoji rule for body were used (no word replacements in prompt)
    expect(sentPromptsInGenerate[0]).toContain("PROMPT_RIENG_CUA_LAN");
    expect(sentPromptsInGenerate[0]).toContain("TỰ ĐỘNG THÊM ICON (EMOJI)");
    expect(sentPromptsInGenerate[0]).not.toContain("T.h.ư.ở.n.g");
    // Proof 3: Post-AI deterministic text replacement disguised Thu nhập, thưởng, nóng, hồ sơ!
    const aiVariant = lanVariants.find((v) => !v.isOriginal)!;
    expect(aiVariant.text).toContain("T.h.u n.h.ậ.p");
    expect(aiVariant.text).toContain("t.h.ư.ở.n.g");
    expect(aiVariant.text).toContain("n.ó.n.g");
    expect(aiVariant.text).toContain("h.ồ s.ơ");

    // 5. Member Minh logs in without an assigned key -> blocked cleanly (does NOT touch Admin's key)
    const minhLogin = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "minh", password: "minhpassword" }),
    });
    const { token: minhToken } = (await minhLogin.json()) as { token: string };
    const minhHeaders = {
      Authorization: `Bearer ${minhToken}`,
      "Content-Type": "application/json",
    };

    const minhCampaigns = (await (
      await app.request("/api/campaigns", { headers: minhHeaders })
    ).json()) as Array<{ id: string }>;

    const minhGen = await app.request("/api/ai/generate", {
      method: "POST",
      headers: minhHeaders,
      body: JSON.stringify({
        campaignId: minhCampaigns[0]!.id,
        parts: ["body"],
        count: 1,
        level: "medium",
      }),
    });
    expect(minhGen.status).toBe(400);
    expect(usedApiKeysInGenerate).toEqual(["LAN-KEY-111"]);
  });
});
