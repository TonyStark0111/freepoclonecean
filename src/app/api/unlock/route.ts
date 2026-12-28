// POST /api/unlock — checks the typed security key on the server and,
// when correct, sets the signed HttpOnly unlock cookie.
//
// Wrong attempts are slowed down and rate-limited per IP. The counter
// lives in this server instance's memory, so it is a brake, not a
// global wall — the real protection is the 8-character key space
// (36^8 ≈ 2.8 trillion combinations) plus the key never leaving the
// host's secret settings.

import { NextRequest, NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  createAccessToken,
  isAccessConfigured,
  isCorrectKey,
  safeNextPath,
} from "@/lib/access";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const FAILURE_DELAY_MS = 700;

interface AttemptRecord {
  failures: number;
  windowStart: number;
}

// Survives across requests inside one warm server instance.
const attempts = new Map<string, AttemptRecord>();

function clientIp(request: NextRequest): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-nf-client-connection-ip") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown"
  );
}

function isRateLimited(ip: string): number {
  const record = attempts.get(ip);
  if (!record) return 0;
  const elapsed = Date.now() - record.windowStart;
  if (elapsed > WINDOW_MS) {
    attempts.delete(ip);
    return 0;
  }
  if (record.failures < MAX_FAILURES) return 0;
  return Math.ceil((WINDOW_MS - elapsed) / 1000);
}

function recordFailure(ip: string) {
  const now = Date.now();
  const record = attempts.get(ip);
  if (!record || now - record.windowStart > WINDOW_MS) {
    attempts.set(ip, { failures: 1, windowStart: now });
  } else {
    record.failures += 1;
  }
  // Keep the map from growing without bound on a busy instance.
  if (attempts.size > 5000) {
    attempts.forEach((value, key) => {
      if (now - value.windowStart > WINDOW_MS) attempts.delete(key);
    });
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function redirectTo(request: NextRequest, path: string, params?: Record<string, string>) {
  const url = request.nextUrl.clone();
  url.pathname = path;
  url.search = "";
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      url.searchParams.set(name, value);
    }
  }
  const response = NextResponse.redirect(url, { status: 303 });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export async function POST(request: NextRequest) {
  // Same-site check: a form on another website must not submit here.
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== request.nextUrl.host) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    } catch {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  let typedKey = "";
  let next = "/";
  try {
    const form = await request.formData();
    typedKey = String(form.get("key") || "");
    next = safeNextPath(String(form.get("next") || "/"));
  } catch {
    return redirectTo(request, "/unlock", { error: "1" });
  }

  if (!isAccessConfigured()) {
    return redirectTo(request, "/unlock", { error: "config", next });
  }

  const ip = clientIp(request);
  const retryAfter = isRateLimited(ip);
  if (retryAfter > 0) {
    return redirectTo(request, "/unlock", {
      error: "locked",
      wait: String(Math.ceil(retryAfter / 60)),
      next,
    });
  }

  if (!isCorrectKey(typedKey)) {
    recordFailure(ip);
    await sleep(FAILURE_DELAY_MS);
    return redirectTo(request, "/unlock", { error: "1", next });
  }

  attempts.delete(ip);

  const token = await createAccessToken();
  if (!token) {
    return redirectTo(request, "/unlock", { error: "config", next });
  }

  const response = redirectTo(request, next);
  response.cookies.set(ACCESS_COOKIE, token.value, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: token.maxAgeSeconds,
  });
  return response;
}
