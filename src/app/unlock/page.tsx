// /unlock — the only page reachable without the security key.
// No header, no ads, no site content: just the key form. Styling is
// inline so this page needs no other file changes, in the site's
// black / red / orange colours.

import type { Metadata } from "next";
import { cookies } from "next/headers";
import {
  ACCESS_COOKIE,
  isAccessConfigured,
  safeNextPath,
  verifyAccessToken,
} from "@/lib/access";
import { SITE_NAME } from "@/lib/types";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Security Key",
  robots: { index: false, follow: false },
};

const pageStyle: React.CSSProperties = {
  minHeight: "100vh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "20px 14px",
  background: "#121212",
};

const boxStyle: React.CSSProperties = {
  width: "100%",
  maxWidth: 400,
  background: "#1d1d1d",
  border: "1px solid #2e2e2e",
  borderRadius: 14,
  padding: "30px 24px 26px",
  textAlign: "center",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  height: 56,
  padding: "0 14px",
  borderRadius: 10,
  border: "1px solid #3a3a3a",
  background: "#121212",
  color: "#fff",
  fontSize: 22,
  fontWeight: 800,
  letterSpacing: 3,
  textAlign: "center",
  textTransform: "uppercase",
  outline: "none",
};

const buttonStyle: React.CSSProperties = {
  width: "100%",
  height: 52,
  marginTop: 14,
  border: 0,
  borderRadius: 10,
  background: "#e63329",
  color: "#fff",
  fontSize: 17,
  fontWeight: 900,
  cursor: "pointer",
};

const errorStyle: React.CSSProperties = {
  margin: "14px 0 0",
  padding: "10px 12px",
  borderRadius: 8,
  background: "rgba(230,51,41,.14)",
  border: "1px solid rgba(230,51,41,.45)",
  color: "#ff8a80",
  fontSize: 14,
  fontWeight: 700,
};

export default async function UnlockPage({
  searchParams,
}: {
  searchParams: { next?: string; error?: string; wait?: string };
}) {
  const next = safeNextPath(searchParams.next);
  const configured = isAccessConfigured();
  const alreadyUnlocked = await verifyAccessToken(
    cookies().get(ACCESS_COOKIE)?.value,
  );

  let errorMessage = "";
  if (searchParams.error === "1") {
    errorMessage = "Wrong security key. Check it and try again.";
  } else if (searchParams.error === "locked") {
    const wait = Number(searchParams.wait) || 15;
    errorMessage = `Too many wrong attempts. Wait about ${wait} minute${wait === 1 ? "" : "s"} and try again.`;
  } else if (searchParams.error === "config" || !configured) {
    errorMessage =
      "Access is not configured on the server yet. The site owner must set SITE_ACCESS_KEY and SITE_ACCESS_SECRET in the host settings.";
  }

  return (
    <main style={pageStyle}>
      <section style={boxStyle} aria-label="Security key">
        <div
          style={{
            display: "inline-block",
            background: "#ffa200",
            color: "#000",
            fontWeight: 900,
            fontSize: 13,
            letterSpacing: 1,
            padding: "4px 10px",
            borderRadius: 4,
          }}
        >
          18+ PRIVATE
        </div>
        <h1 style={{ margin: "16px 0 6px", fontSize: 26, fontWeight: 900 }}>
          {SITE_NAME}
        </h1>
        <p style={{ margin: 0, color: "#bdbdbd", fontSize: 15 }}>
          This website is private. Enter your 8-character security key to
          continue.
        </p>

        {errorMessage ? <p style={errorStyle}>{errorMessage}</p> : null}

        {alreadyUnlocked ? (
          <>
            <p
              style={{
                margin: "18px 0 0",
                color: "#9be29b",
                fontWeight: 800,
                fontSize: 15,
              }}
            >
              This device is already unlocked.
            </p>
            <a
              href={next}
              style={{
                ...buttonStyle,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                textDecoration: "none",
              }}
            >
              Continue to website
            </a>
            <form method="post" action="/api/lock">
              <button
                type="submit"
                style={{
                  ...buttonStyle,
                  background: "#2a2a2a",
                  border: "1px solid #3a3a3a",
                }}
              >
                Lock this device
              </button>
            </form>
          </>
        ) : (
          <form method="post" action="/api/unlock" style={{ marginTop: 20 }}>
            <input type="hidden" name="next" value={next} />
            <label
              htmlFor="security-key"
              style={{
                display: "block",
                marginBottom: 8,
                fontSize: 13,
                fontWeight: 800,
                letterSpacing: 1,
                color: "#bdbdbd",
              }}
            >
              SECURITY KEY
            </label>
            <input
              id="security-key"
              name="key"
              type="text"
              required
              autoFocus
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={11}
              placeholder="XXXX-XXXX"
              aria-label="8-character security key"
              style={inputStyle}
            />
            <button type="submit" style={buttonStyle}>
              Unlock
            </button>
          </form>
        )}

        <p style={{ margin: "18px 0 0", color: "#8a8a8a", fontSize: 13 }}>
          Adults only (18+). If you do not have a security key, you cannot
          access this website.
        </p>
      </section>
    </main>
  );
}
