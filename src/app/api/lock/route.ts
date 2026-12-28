// POST /api/lock — clears the unlock cookie on this device, so a
// shared phone/browser asks for the security key again.

import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE } from "@/lib/access";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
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

  const url = request.nextUrl.clone();
  url.pathname = "/unlock";
  url.search = "";

  const response = NextResponse.redirect(url, { status: 303 });
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(ACCESS_COOKIE, "", {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
