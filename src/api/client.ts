import {
  htmlToClipboardHtml,
  htmlToPlainText,
} from "../core/ai/htmlSanitizer";
import type {
  AdminSettings,
  AiProviderKind,
  AppliedReplacementItem,
  AuthUser,
  Campaign,
  CreativityLevel,
  GroupStepStatus,
  MemberAccountSummary,
  PostingState,
  PublicConfig,
  SimpleGroup,
  Variant,
  VariantPart,
  WordReplacement,
} from "../shared/types";

const SESSION_TOKEN_KEY = "rpa_session_token";

type UnauthorizedListener = () => void;
let onUnauthorizedListener: UnauthorizedListener | null = null;

export function setOnUnauthorized(listener: UnauthorizedListener | null): void {
  onUnauthorizedListener = listener;
}

export function getSessionToken(): string | null {
  return localStorage.getItem(SESSION_TOKEN_KEY);
}

export function setSessionToken(token: string | null): void {
  if (token) {
    localStorage.setItem(SESSION_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(SESSION_TOKEN_KEY);
  }
}

async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const token = getSessionToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(path, { ...init, headers });
  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;

  if (!response.ok) {
    if (response.status === 401 && path !== "/api/auth/login") {
      setSessionToken(null);
      onUnauthorizedListener?.();
    }
    const msg =
      typeof data.error === "string"
        ? data.error
        : `Yêu cầu thất bại (HTTP ${response.status})`;
    throw new Error(msg);
  }

  return data as T;
}

// ==================== AUTH & WORKSPACE API ====================

export const api = {
  login: (username: string, password: string) =>
    apiRequest<{ token: string; user: AuthUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),

  me: () => apiRequest<{ user: AuthUser }>("/api/auth/me"),

  changePassword: (currentPassword: string, newPassword: string) =>
    apiRequest<{ ok: boolean }>("/api/auth/password", {
      method: "PUT",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  getPublicConfig: () => apiRequest<PublicConfig>("/api/config/public"),

  listCampaigns: () => apiRequest<Campaign[]>("/api/campaigns"),

  createCampaign: (title: string) =>
    apiRequest<Campaign>("/api/campaigns", {
      method: "POST",
      body: JSON.stringify({ title }),
    }),

  saveCampaign: (
    id: string,
    payload: {
      title: string;
      hook: string;
      body: string;
      cta: string;
      applyReplacements?: boolean;
    },
  ) =>
    apiRequest<Campaign & { replacementsApplied?: AppliedReplacementItem[] }>(
      `/api/campaigns/${id}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    ),

  listVariants: (campaignId: string) =>
    apiRequest<Variant[]>(`/api/campaigns/${campaignId}/variants`),

  updateVariant: (
    variantId: string,
    payload: { text?: string; approved?: boolean },
  ) =>
    apiRequest<{
      variants: Variant[];
      replacementsApplied: AppliedReplacementItem[];
    }>(`/api/variants/${variantId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  generateVariants: (payload: {
    campaignId: string;
    parts: VariantPart[];
    count?: number;
    level: CreativityLevel;
    emojiParts?: VariantPart[];
    regenerateVariantId?: string;
  }) =>
    apiRequest<Variant[]>("/api/ai/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listGroups: () => apiRequest<SimpleGroup[]>("/api/groups"),

  importGroupLinks: (text: string) =>
    apiRequest<{ inserted: number; duplicates: number; invalidCount: number }>(
      "/api/groups/import",
      {
        method: "POST",
        body: JSON.stringify({ text }),
      },
    ),

  deleteGroup: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/groups/${id}`, { method: "DELETE" }),

  clearAllGroups: () =>
    apiRequest<{ ok: boolean }>("/api/groups", { method: "DELETE" }),

  getLatestPostingState: () =>
    apiRequest<{ state: PostingState | null }>("/api/posting-state"),

  getPostingState: (campaignId: string) =>
    apiRequest<{ state: PostingState | null }>(
      `/api/posting-state/${campaignId}`,
    ),

  savePostingState: (
    campaignId: string,
    payload: {
      currentGroupId: string;
      currentIndex: number;
      limitCount: number | null;
      stepStatuses: Record<string, GroupStepStatus>;
    },
  ) =>
    apiRequest<{ state: PostingState }>(`/api/posting-state/${campaignId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  resetPostingState: (campaignId: string) =>
    apiRequest<{ ok: boolean }>(`/api/posting-state/${campaignId}`, {
      method: "DELETE",
    }),

  // ==================== ADMIN: TEAM MEMBERS & PER-MEMBER API KEYS ====================

  listMembers: () => apiRequest<MemberAccountSummary[]>("/api/admin/members"),

  createMember: (payload: {
    username: string;
    displayName: string;
    password: string;
    apiKey?: string;
  }) =>
    apiRequest<MemberAccountSummary>("/api/admin/members", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateMember: (
    id: string,
    payload: {
      displayName?: string;
      newPassword?: string;
      apiKey?: string;
      active?: boolean;
    },
  ) =>
    apiRequest<MemberAccountSummary>(`/api/admin/members/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteMember: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/members/${id}`, {
      method: "DELETE",
    }),

  // ==================== ADMIN: SYSTEM AI SETTINGS & PROMPTS ====================

  getAdminSettings: (provider?: AiProviderKind) =>
    apiRequest<AdminSettings>(
      `/api/admin/settings${provider ? `?provider=${provider}` : ""}`,
    ),

  saveAdminApiKey: (provider: AiProviderKind, apiKey: string) =>
    apiRequest<{ connected: boolean; models: string[]; apiKeyPreview: string }>(
      "/api/admin/api-key",
      {
        method: "POST",
        body: JSON.stringify({ provider, apiKey }),
      },
    ),

  loadAdminModels: (provider: AiProviderKind) =>
    apiRequest<{ models: string[] }>(`/api/admin/models?provider=${provider}`),

  saveAdminSettings: (payload: {
    provider: AiProviderKind;
    model: string;
    variantCount: number;
    dailyLimit: number | null;
    newAdminPassword?: string;
  }) =>
    apiRequest<{ ok: boolean }>("/api/admin/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  getPrompt: () =>
    apiRequest<{ content: string; defaultContent: string }>("/api/prompt"),

  savePrompt: (content: string) =>
    apiRequest<{ content: string }>("/api/prompt", {
      method: "PUT",
      body: JSON.stringify({ content }),
    }),

  resetPrompt: () =>
    apiRequest<{ content: string }>("/api/prompt/reset", {
      method: "POST",
    }),

  listWordReplacements: () =>
    apiRequest<WordReplacement[]>("/api/word-replacements"),

  createWordReplacement: (originalWord: string, replacementWord: string) =>
    apiRequest<WordReplacement>("/api/word-replacements", {
      method: "POST",
      body: JSON.stringify({ originalWord, replacementWord }),
    }),

  updateWordReplacement: (
    id: string,
    payload: {
      originalWord: string;
      replacementWord: string;
      enabled: boolean;
    },
  ) =>
    apiRequest<WordReplacement>(`/api/word-replacements/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteWordReplacement: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/word-replacements/${id}`, {
      method: "DELETE",
    }),
};

// ==================== BROWSER CLIPBOARD HELPERS ====================

/**
 * Writes BOTH Facebook-friendly Rich HTML (H1, H2, Bold, Italic, Bullets, tight single-line breaks)
 * AND tight plain-text fallback to the browser clipboard so pasting into Facebook Groups
 * preserves formatting without annoying extra blank lines.
 */
export async function copyRichPostToClipboard(html: string): Promise<void> {
  const clipHtml = htmlToClipboardHtml(html);
  const plainText = htmlToPlainText(html);

  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof ClipboardItem !== "undefined"
  ) {
    const item = new ClipboardItem({
      "text/html": new Blob([clipHtml], { type: "text/html" }),
      "text/plain": new Blob([plainText], { type: "text/plain" }),
    });
    await navigator.clipboard.write([item]);
    return;
  }

  await navigator.clipboard.writeText(plainText);
}

/**
 * Fetches an uploaded campaign image, converts it to PNG via Canvas
 * (required by Web Clipboard API), and writes it directly to the clipboard.
 */
export async function copyImageUrlToClipboard(imageUrl: string): Promise<void> {
  const response = await fetch(imageUrl);
  const srcBlob = await response.blob();
  const bitmap = await createImageBitmap(srcBlob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.drawImage(bitmap, 0, 0);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Failed to encode PNG for clipboard"));
      }, "image/png");
    });

    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": pngBlob }),
    ]);
  } finally {
    bitmap.close();
  }
}
