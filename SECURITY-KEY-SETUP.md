# Security Key Setup — FreePornOcean

One shared **8-character key** for all users. The check runs on the
server before every page and every stream API. Without a valid key,
visitors, scrapers and aggregator tools only see the unlock page.

## Golden rules

1. **The key is never in the repo.** Not in code, not in a zip, not in
   GitHub history. It lives only in Cloudflare/Netlify secret settings.
2. **Set the secrets BEFORE uploading these files.** If the secrets are
   missing or wrong, the site stays locked for everyone, including you.
   That is deliberate: a typo can never leave the site public by mistake.
3. **Lock both copies.** Cloudflare Pages (`freepornocean.pages.dev`)
   and the Netlify copy must both get the same secrets and the same
   files. One open copy = the whole site is open.
4. Never rename these to `NEXT_PUBLIC_...`. That prefix sends the value
   to every visitor's browser.

## Step 1 — Choose your two secret values (keep them private)

- `SITE_ACCESS_KEY` — your 8-character key, letters + digits mixed,
  random. Format: `XXXX-XXXX`, where each X is a random letter or digit
  (do not literally use X characters). Do not use a word, a year,
  your name, or a sequence. Hyphen and letter case do not matter when
  users type it.
- `SITE_ACCESS_SECRET` — a different, long random secret (32+
  characters) from a password generator. Users never see or type this.
  It only signs the unlock cookie.
- `SITE_ACCESS_SESSION_DAYS` — optional. Days a device stays unlocked
  after entering the key. Default `14`, maximum `90`.

Do not send these values to anyone in chat. Type them directly into
the dashboards below.

## Step 2 — Cloudflare Pages

1. Cloudflare dashboard → **Workers & Pages** → your FreePornOcean
   Pages project.
2. **Settings → Variables and secrets** (wording may vary slightly).
3. Add for **Production** (and Preview too, if you use preview links):
   - `SITE_ACCESS_KEY` = your key — save as **Secret/encrypted** if offered
   - `SITE_ACCESS_SECRET` = your long secret — **Secret/encrypted**
   - `SITE_ACCESS_SESSION_DAYS` = `14` (optional)
4. Save.

## Step 3 — Netlify copy

1. Netlify dashboard → your FreePornOcean site.
2. **Site configuration → Environment variables → Add a variable.**
3. Add the same three names with the **same values**, for all contexts
   (production + deploy previews). Mark the first two as secret if the
   option is shown.
4. Save.

## Step 4 — Upload the files and redeploy both copies

Upload the new/edited files from the delivery zip to the repo, keeping
folder paths exactly:

- `src/middleware.ts` (new)
- `src/lib/access.ts` (new)
- `src/app/unlock/page.tsx` (new)
- `src/app/api/unlock/route.ts` (new)
- `src/app/api/lock/route.ts` (new)
- `.env.example` (edited — names only, no real values)
- `SECURITY-KEY-SETUP.md` (this file, optional in repo)

Then redeploy **both** Cloudflare Pages and Netlify. Environment
variable changes also need a redeploy to take effect.

## Step 5 — Test on your phone (private/incognito tab)

1. Open the site → you must land on the **Security Key** page.
2. Type a wrong key → "Wrong security key", still locked.
3. Type the correct key (lowercase and without hyphen also works) →
   site opens, then the normal 18+ age gate appears.
4. Open a watch page link directly in a fresh private tab → locked
   first; after unlocking you return to that same page.
5. Repeat on the other copy (Netlify if you tested Cloudflare first).
6. Optional: open `/unlock` while unlocked → **Lock this device**
   makes that browser ask for the key again.

## Changing the key later (leak or sharing)

1. Change `SITE_ACCESS_KEY` in **both** dashboards.
2. Redeploy both copies.
3. Done: the old key stops working and every existing unlock cookie
   is invalidated automatically, so all users must enter the new key.
   No code change or GitHub push is needed.

## Honest limits

- Anyone who knows the shared key can share it. If that becomes a
  problem, the next step is separate keys per user (revoke one user
  without changing everyone else's key).
- Wrong attempts are slowed and limited per IP, but that counter is
  per server instance, not a global wall. The main protection is the
  key space: 36^8 ≈ 2.8 trillion combinations.
- Locking the whole site stops public traffic and search indexing;
  ad impressions come only from key users. Ad-network verification
  `.txt` files stay reachable so ownership checks keep working.
- This locks your website only. The original source sites remain
  public, as with any aggregator.
