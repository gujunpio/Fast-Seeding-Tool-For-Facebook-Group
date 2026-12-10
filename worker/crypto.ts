/**
 * Pure Web Crypto API vault (100% compatible with Cloudflare Workers & Node 22+).
 * - AES-256-GCM for per-member and Admin API keys
 * - PBKDF2-SHA256 (100,000 iterations) for password hashing
 * - HMAC-SHA256 signed tokens with constant-time verification
 */

import type { UserRole } from "../src/shared/types";

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface SessionClaims {
  userId: string;
  role: UserRole;
  expiresAt: number;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlToBytes(b64url: string): Uint8Array | null {
  try {
    const padded =
      b64url.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - (b64url.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Constant-time comparison of two equal-length byte arrays.
 * Uses SHA-256 digest normalization when comparing arbitrary lengths to prevent timing leaks.
 */
async function timingSafeBytesEqual(
  a: Uint8Array,
  b: Uint8Array,
): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", toArrayBuffer(a)),
    crypto.subtle.digest("SHA-256", toArrayBuffer(b)),
  ]);
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  let diff = a.length ^ b.length;
  for (let i = 0; i < viewA.length; i += 1) {
    diff |= viewA[i]! ^ viewB[i]!;
  }
  return diff === 0;
}

async function importAesKey(appSecret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(appSecret),
  );
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

async function importHmacKey(appSecret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`hmac:${appSecret}`),
  );
  return crypto.subtle.importKey(
    "raw",
    digest,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function encryptSecret(
  plaintext: string,
  appSecret: string,
): Promise<string> {
  if (!plaintext) return "";
  const key = await importAesKey(appSecret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encryptedBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(plaintext),
  );
  return `v1:${bytesToHex(iv)}:${bytesToHex(new Uint8Array(encryptedBuf))}`;
}

export async function decryptSecret(
  payload: string,
  appSecret: string,
): Promise<string> {
  if (!payload) return "";
  const parts = payload.split(":");
  if (parts.length !== 3 || parts[0] !== "v1") return "";
  const iv = hexToBytes(parts[1]!);
  const cipherBytes = hexToBytes(parts[2]!);
  if (!iv || !cipherBytes) return "";

  try {
    const key = await importAesKey(appSecret);
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(cipherBytes),
    );
    return decoder.decode(plainBuf);
  } catch {
    return "";
  }
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 5)}••••${trimmed.slice(-4)}`;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const baseKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    baseKey,
    256,
  );
  return `pbkdf2:${PBKDF2_ITERATIONS}:${bytesToHex(salt)}:${bytesToHex(new Uint8Array(derived))}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number.parseInt(parts[1]!, 10);
  const salt = hexToBytes(parts[2]!);
  const expected = hexToBytes(parts[3]!);
  if (!salt || !expected || !Number.isFinite(iterations) || iterations < 1000) {
    return false;
  }

  const baseKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(salt),
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    expected.length * 8,
  );

  return timingSafeBytesEqual(new Uint8Array(derived), expected);
}

export async function createSessionToken(
  userId: string,
  role: UserRole,
  appSecret: string,
): Promise<string> {
  const claims: SessionClaims = {
    userId,
    role,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  };
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(claims)));
  const hmacKey = await importHmacKey(appSecret);
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    hmacKey,
    encoder.encode(payloadB64),
  );
  return `${payloadB64}.${bytesToBase64Url(new Uint8Array(sigBuf))}`;
}

export async function verifySessionToken(
  token: string,
  appSecret: string,
): Promise<SessionClaims | null> {
  try {
    const [payloadB64, sigB64] = token.split(".");
    if (!payloadB64 || !sigB64) return null;

    const actualSig = base64UrlToBytes(sigB64);
    if (!actualSig) return null;

    const hmacKey = await importHmacKey(appSecret);
    const expectedSigBuf = await crypto.subtle.sign(
      "HMAC",
      hmacKey,
      encoder.encode(payloadB64),
    );
    const matches = await timingSafeBytesEqual(
      actualSig,
      new Uint8Array(expectedSigBuf),
    );
    if (!matches) return null;

    const payloadBytes = base64UrlToBytes(payloadB64);
    if (!payloadBytes) return null;
    const parsed = JSON.parse(decoder.decode(payloadBytes)) as SessionClaims;

    if (
      !parsed.userId ||
      (parsed.role !== "admin" && parsed.role !== "member") ||
      !Number.isFinite(parsed.expiresAt) ||
      Date.now() > parsed.expiresAt
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}
