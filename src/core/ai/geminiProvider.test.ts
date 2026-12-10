import { describe, expect, it, vi } from "vitest";
import { GeminiProvider, type HttpFetchFn } from "./geminiProvider";
import { DEFAULT_PROMPT_CONTENT } from "./promptBuilder";
import { AiProviderError } from "./types";

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("GeminiProvider", () => {
  it("lists generateContent models and strips models/ prefix", async () => {
    const fetchFn: HttpFetchFn = vi.fn(async (url, init) => {
      expect(url).toContain("/v1beta/models");
      expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
      return jsonResponse({
        models: [
          { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
          { name: "models/embedding-001", supportedGenerationMethods: ["embedContent"] },
          { name: "models/gemini-2.5-pro", supportedGenerationMethods: ["generateContent"] },
        ],
      });
    });

    const provider = new GeminiProvider({ apiKey: "test-key", model: "", fetchFn });
    const models = await provider.listModels();
    expect(models).toEqual(["gemini-2.5-flash", "gemini-2.5-pro"]);
  });

  it("generates validated variants and preserves sanitized HTML markup", async () => {
    let capturedBody = "";
    const fetchFn: HttpFetchFn = vi.fn(async (_url, init) => {
      capturedBody = String(init?.body ?? "");
      return jsonResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    variants: [
                      "<p><strong>Tuyển gấp</strong> 10tr<script>bad()</script></p>",
                      "<p><strong>Cần tuyển</strong> 10tr</p>",
                    ],
                  }),
                },
              ],
            },
          },
        ],
      });
    });

    const provider = new GeminiProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
      fetchFn,
    });

    const variants = await provider.generateVariants({
      part: "hook",
      text: "<p><strong>Tuyển nhân viên</strong> lương 10tr</p>",
      count: 2,
      level: "medium",
      prompt: DEFAULT_PROMPT_CONTENT,
    });

    expect(variants).toEqual([
      "<p><strong>Tuyển gấp</strong> 10tr</p>",
      "<p><strong>Cần tuyển</strong> 10tr</p>",
    ]);

    const parsedReq = JSON.parse(capturedBody);
    expect(parsedReq.generationConfig.responseMimeType).toBe("application/json");
    expect(parsedReq.generationConfig.temperature).toBeUndefined();
  });

  it("throws UNAUTHORIZED immediately on HTTP 401", async () => {
    const fetchFn: HttpFetchFn = vi.fn(async () => new Response("Unauthorized", { status: 401 }));
    const provider = new GeminiProvider({
      apiKey: "bad-key",
      model: "gemini-2.5-flash",
      fetchFn,
    });

    await expect(provider.testConnection()).rejects.toMatchObject({
      name: "AiProviderError",
      code: "UNAUTHORIZED",
      status: 401,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("retries HTTP 429 with backoff and succeeds", async () => {
    const sleepFn = vi.fn(async () => {});
    let call = 0;
    const fetchFn: HttpFetchFn = vi.fn(async () => {
      call += 1;
      if (call === 1) {
        return new Response("Too Many Requests", { status: 429 });
      }
      return jsonResponse({ models: [] });
    });

    const provider = new GeminiProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
      fetchFn,
      sleepFn,
    });

    await provider.testConnection();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(sleepFn).toHaveBeenCalledTimes(1);
  });

  it("retries invalid JSON up to 2 times then succeeds or fails cleanly", async () => {
    let call = 0;
    const fetchFn: HttpFetchFn = vi.fn(async () => {
      call += 1;
      const text = call < 3 ? "not valid json {" : JSON.stringify({ variants: ["Biến thể 1"] });
      return jsonResponse({ candidates: [{ content: { parts: [{ text }] } }] });
    });

    const provider = new GeminiProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
      fetchFn,
    });

    const variants = await provider.generateVariants({
      part: "cta",
      text: "Liên hệ 0912345678",
      count: 1,
      level: "light",
      prompt: DEFAULT_PROMPT_CONTENT,
    });
    expect(variants).toEqual(["Biến thể 1"]);
    expect(fetchFn).toHaveBeenCalledTimes(3);

    // Always invalid JSON -> throws INVALID_JSON after 3 total calls (1 initial + 2 retries).
    const alwaysBadFetch: HttpFetchFn = vi.fn(async () =>
      jsonResponse({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }),
    );
    const badProvider = new GeminiProvider({
      apiKey: "test-key",
      model: "gemini-2.5-flash",
      fetchFn: alwaysBadFetch,
    });

    await expect(
      badProvider.generateVariants({
        part: "cta",
        text: "Liên hệ 0912345678",
        count: 1,
        level: "light",
        prompt: DEFAULT_PROMPT_CONTENT,
      }),
    ).rejects.toBeInstanceOf(AiProviderError);
    expect(alwaysBadFetch).toHaveBeenCalledTimes(3);
  });
});
