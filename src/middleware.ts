// Security-key gate: runs on the server before every page and every
// API route. Without a valid signed unlock cookie, pages redirect to
// /unlock and API routes return 401 — scrapers and aggregator tools
// receive no site content, no video data and no stream data.
//
// Allowed without the key (matcher below):
//   /unlock, /api/unlock, /api/lock  — the gate itself
//   /_next/static, /_next/image, favicon — build assets, no content,
//     no key (the key is never in frontend code)
//   *.txt — ad-network ownership verification files in public/
//     (they contain only a verification token, no site content)

import { NextRequest, NextResponse } from "next/server";
import { ACCESS_COOKIE, verifyAccessToken } from "@/lib/access";

export async function middleware(request: NextRequest) {
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  if (await verifyAccessToken(token)) {
    return NextResponse.next();
  }

  const { pathname, search } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "Locked. A valid security key is required." },
      {
        status: 401,
        headers: {
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      },
    );
  }

  const unlockUrl = request.nextUrl.clone();
  unlockUrl.pathname = "/unlock";
  unlockUrl.search = "";
  unlockUrl.searchParams.set("next", `${pathname}${search}`);

  const response = NextResponse.redirect(unlockUrl);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

export const config = {
  matcher: [
    "/((?!unlock$|api/unlock$|api/lock$|_next/static|_next/image|favicon.ico$|.*\\.txt$).*)",
  ],
};
