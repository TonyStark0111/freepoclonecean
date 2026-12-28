// Server-side security-key gate (one shared 8-character key, key-only).
//
// The real key lives ONLY in the host's environment variables
// (Netlify settings). It is never in this repo, never in frontend
// code, and must never use a NEXT_PUBLIC_ prefix (that would ship it
// to every browser). Subscribers receive the key from the owner
// (for example through Telegram) and paste it on the unlock page.
//
//   SITE_ACCESS_KEY           8 characters, letters + digits,
//                             e.g. XXXX-XXXX (hyphen optional,
//                             case ignored)
//   SITE_ACCESS_SESSION       optional unlocked duration, e.g.
//                             30M, 20H, 2D or 14D (default 14D,
//                             maximum 90D)
//   SITE_ACCESS_SESSION_DAYS  legacy optional days-only setting;
//                             used only when SITE_ACCESS_SESSION
//                             is absent or invalid
//
// There is deliberately no second secret variable. The unlock
// cookie is signed with material derived from the key itself using
// PBKDF2 (50,000 iterations), which makes offline guessing from a
// leaked cookie impractical, and changing SITE_ACCESS_KEY
// invalidates every existing unlock cookie immediately.
//
// Fail closed: if the key is missing or malformed, nobody gets in —
// including the owner — until the host settings are fixed. A typo
// can therefore never silently leave the site public.
//
// This module uses Web Crypto only, so it runs in Next.js middleware
// (edge) on Netlify and Cloudflare Pages.

export const ACCESS_COOKIE = "fpo_access";

const KEY_PATTERN = /^[A-Z0-9]{8}$/;
const DEFAULT_SESSION_SECONDS = 14 * 24 * 60 * 60;
const MAX_SESSION_SECONDS = 90 * 24 * 60 * 60;
const SESSION_UNIT_SECONDS: Record<string, number> = {
  M: 60,
  H: 60 * 60,
  D: 24 * 60 * 60,
};
const PBKDF2_ITERATIONS = 50000;
const PBKDF2_SALT = "freepornocean-access-cookie-v2";

/** Lowercase, hyphens and spaces are ignored; only A-Z/0-9 remain. */
export function normalizeKey(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * A usable configured key: exactly 8 letters/digits, mixed letters
 * and digits, not one repeated character. This rejects weak choices
 * like 12345678, ABCDEFGH or AAAAAAAA at configuration time.
 */
export function isValidKeyFormat(normalized: string): boolean {
  if (!KEY_PATTERN.test(normalized)) return false;
  if (!/[A-Z]/.test(normalized) || !/[0-9]/.test(normalized)) return false;
  if (/^(.)\1{7}$/.test(normalized)) return false;
  return true;
}

interface AccessConfig {
  key: string;
  sessionSeconds: number;
}

/**
 * Parse SITE_ACCESS_SESSION values such as 30M, 20H, 2D or 14D.
 * Spaces and letter case are ignored. A suffix is required so a
 * plain number can never be mistaken for hours instead of days.
 */
export function parseAccessSessionSeconds(
  raw: string | null | undefined,
): number | null {
  if (!raw) return null;

  const match = raw.trim().match(/^(\d+)\s*([MHD])$/i);
  if (!match) return null;

  const amount = Number(match[1]);
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;

  const seconds = amount * SESSION_UNIT_SECONDS[match[2].toUpperCase()];
  return Math.min(seconds, MAX_SESSION_SECONDS);
}

function legacySessionSeconds(): number | null {
  const parsed = Number(process.env.SITE_ACCESS_SESSION_DAYS);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;

  return Math.min(
    Math.max(Math.floor(parsed * 24 * 60 * 60), 60),
    MAX_SESSION_SECONDS,
  );
}

export function getAccessConfig(): AccessConfig | null {
  const key = normalizeKey(process.env.SITE_ACCESS_KEY);
  if (!isValidKeyFormat(key)) return null;

  const sessionSeconds =
    parseAccessSessionSeconds(process.env.SITE_ACCESS_SESSION) ??
    legacySessionSeconds() ??
    DEFAULT_SESSION_SECONDS;

  return { key, sessionSeconds };
}

export function isAccessConfigured(): boolean {
  return getAccessConfig() !== null;
}

/** Constant-time string comparison (lengths are not secret here). */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Derived once per warm server instance, then reused for every
// request that instance handles.
let cachedSigning: { key: string; material: string } | null = null;

/**
 * Cookie-signing material derived from the access key with PBKDF2.
 * A leaked cookie therefore cannot be used to test key guesses at
 * full hash speed: every guess costs 50,000 PBKDF2 iterations.
 */
async function signingMaterial(config: AccessConfig): Promise<string> {
  if (cachedSigning && cachedSigning.key === config.key) {
    return cachedSigning.material;
  }
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(config.key),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: encoder.encode(PBKDF2_SALT),
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    baseKey,
    256,
  );
  const material = base64Url(new Uint8Array(bits));
  cachedSigning = { key: config.key, material };
  return material;
}

async function hmac(material: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(material),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    encoder.encode(message),
  );
  return base64Url(new Uint8Array(signature));
}

/**
 * Fingerprint of the current key, bound into every cookie. Changing
 * SITE_ACCESS_KEY therefore invalidates all existing unlock cookies
 * immediately.
 */
async function keyFingerprint(config: AccessConfig): Promise<string> {
  const material = await signingMaterial(config);
  return (await hmac(material, "key-fingerprint")).slice(0, 22);
}

/** Create the signed cookie value: v2.<expiry-unix-seconds>.<fingerprint>.<signature> */
export async function createAccessToken(): Promise<{
  value: string;
  maxAgeSeconds: number;
} | null> {
  const config = getAccessConfig();
  if (!config) return null;

  const maxAgeSeconds = config.sessionSeconds;
  const expires = Math.floor(Date.now() / 1000) + maxAgeSeconds;
  const payload = `v2.${expires}.${await keyFingerprint(config)}`;
  const signature = await hmac(await signingMaterial(config), payload);
  return { value: `${payload}.${signature}`, maxAgeSeconds };
}

/** Verify a cookie value: signature, current key, and expiry. */
export async function verifyAccessToken(
  token: string | null | undefined,
): Promise<boolean> {
  const config = getAccessConfig();
  if (!config || !token) return false;

  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v2") return false;

  const expires = Number(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(expires) || expires <= now) return false;
  // Enforce the currently configured maximum remaining lifetime.
  // Shortening SITE_ACCESS_SESSION therefore makes older cookies
  // with more time left ask for the key again after redeploy.
  // Lengthening it does not extend cookies that already exist.
  if (expires > now + config.sessionSeconds + 60) return false;

  if (!timingSafeEqual(parts[2], await keyFingerprint(config))) return false;

  const expected = await hmac(
    await signingMaterial(config),
    `v2.${parts[1]}.${parts[2]}`,
  );
  return timingSafeEqual(parts[3], expected);
}

/** Check a user-typed key against the configured key. */
export function isCorrectKey(rawInput: string | null | undefined): boolean {
  const config = getAccessConfig();
  if (!config) return false;
  const candidate = normalizeKey(rawInput);
  if (!KEY_PATTERN.test(candidate)) return false;
  return timingSafeEqual(candidate, config.key);
}

/** Only same-site paths may be used as the post-unlock destination. */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return "/";
  }
  if (!decoded.startsWith("/") || decoded.startsWith("//")) return "/";
  if (decoded.startsWith("/unlock") || decoded.startsWith("/api/")) return "/";
  return decoded;
}
