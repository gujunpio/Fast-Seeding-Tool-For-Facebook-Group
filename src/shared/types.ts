import { z } from "zod";

export const providerSchema = z.enum(["gemini", "openrouter"]);
export type AiProviderKind = z.infer<typeof providerSchema>;

export const userRoleSchema = z.enum(["admin", "member"]);
export type UserRole = z.infer<typeof userRoleSchema>;

export const variantPartSchema = z.enum(["hook", "body", "cta"]);
export type VariantPart = z.infer<typeof variantPartSchema>;

export const creativityLevelSchema = z.enum(["light", "medium", "high"]);
export type CreativityLevel = z.infer<typeof creativityLevelSchema>;

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  hasApiKey: boolean;
}

export interface MemberAccountSummary {
  id: string;
  username: string;
  displayName: string;
  active: boolean;
  hasApiKey: boolean;
  apiKeyPreview: string; // Masked preview like "sk-or-...9a2f" for Admin verification
  password: string; // Decrypted for Admin inspection only (stored AES-256-GCM encrypted in D1)
  createdAt: string;
}

export interface PublicConfig {
  provider: AiProviderKind;
  model: string;
  variantCount: number;
  dailyLimit: number | null; // null = Unlimited (default)
  aiReady: boolean; // True when global model is set AND this logged-in user has an assigned API key
}

export interface AdminSettings {
  provider: AiProviderKind;
  model: string;
  variantCount: number;
  dailyLimit: number | null;
  hasApiKey: boolean;
  apiKeyPreview: string;
}

export interface Campaign {
  id: string;
  workspaceId: string;
  title: string;
  hook: string;
  body: string;
  cta: string;
  updatedAt: string;
}

export interface Variant {
  id: string;
  campaignId: string;
  part: VariantPart;
  text: string;
  isOriginal: boolean;
  approved: boolean;
  warnings: string[];
}

export interface SimpleGroup {
  id: string;
  workspaceId: string;
  url: string;
  slug: string;
  createdAt: string;
}

export interface WordReplacement {
  id: string;
  originalWord: string;
  replacementWord: string;
  enabled: boolean;
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  campaignId: string;
  fileName: string;
  mimeType: string;
  useCount: number;
  url: string;
}

export interface AppliedReplacementItem {
  from: string;
  to: string;
  count: number;
}

export type GroupStepStatus = "waiting" | "done" | "skipped";

export interface PostingState {
  campaignId: string;
  currentGroupId: string;
  currentIndex: number;
  limitCount: number | null;
  stepStatuses: Record<string, GroupStepStatus>;
  updatedAt: string;
}
