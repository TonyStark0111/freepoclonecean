# Security Key Setup — FreePornOcean (key-only)

One shared **8-character key** for all users. The check runs on the
server before every page and every stream API. Without a valid key,
visitors, scrapers and aggregator tools only see the unlock page.

There is **no second secret variable**. Only one value to set.

## Golden rules

1. **The key value is never in GitHub.** Not in code, not in
   `.env.example`, not in a zip — private repo or public, it does not
   matter. It lives only in Netlify environment variables.
2. If the key is missing or wrong format, the site stays locked for
   everyone, including you. That is deliberate: a typo can never
   leave the site public by mistake.
3. Never rename it to `NEXT_PUBLIC_...`. That prefix sends the value
   to every visitor's browser.

## Step 1 — Choose your key (keep it private)

- `SITE_ACCESS_KEY` — your 8-character key, letters + digits mixed,
  random. Format: `XXXX-XXXX`, where each X is a random letter or
  digit (do not literally use X characters). Do not use a word, a
  year, your name, or a sequence. Hyphen and letter case do not
  matter when users type it.
- `SITE_ACCESS_SESSION` — optional. How long a device stays unlocked
  after entering the key. Use `30M` for 30 minutes, `20H` for
  20 hours, `2D` for 2 days, or `14D` for 14 days. Default `14D`,
  maximum `90D`. The old `SITE_ACCESS_SESSION_DAYS` variable still
  works if `SITE_ACCESS_SESSION` is not set; when both exist,
  `SITE_ACCESS_SESSION` wins.

Do not send the key value in chat. Type it directly into Netlify.

## Step 2 — Netlify settings

1. Netlify dashboard → your FreePornOcean site.
2. **Site configuration → Environment variables.**
3. **Delete `SITE_ACCESS_SECRET`** if it exists there. It is not
   needed anymore, and leaving it can fail the build secret scan.
4. Make sure this variable exists for **Production**:
   - `SITE_ACCESS_KEY` = your 8-character key
   - `SITE_ACCESS_SESSION` = `20H`, `2D`, `14D`, or another
     supported value (optional)
5. You may delete `SITE_ACCESS_SESSION_DAYS` after adding
   `SITE_ACCESS_SESSION`.
6. Save. Environment variable changes need a new deploy.
   Shortening the session makes existing cookies with more time
   left ask for the key again. Lengthening it does not extend
   cookies that already exist; those devices get the longer time
   after entering the key again.

## Step 3 — Deploy

Pushing these files to the connected GitHub repo `main` branch makes
Netlify deploy automatically. Or use **Deploys → Trigger deploy →
Deploy site** in Netlify after changing variables.

## Step 4 — Test on your phone (private/incognito tab)

1. Open the site → you must land on the **Security Key** page.
2. Type a wrong key → "Wrong security key", still locked.
3. Paste the correct key → site opens, then the normal 18+ age gate
   appears.
4. Open a watch page link directly in a fresh private tab → locked
   first; after unlocking you return to that same page.
5. Optional: open `/unlock` while unlocked → **Lock this device**
   makes that browser ask for the key again.

## Sharing with Telegram subscribers

Share only the site link and the 8-character key. Subscribers paste
the key once on the unlock page; their phone stays unlocked for the
session time you set.

Anyone who knows the shared key can forward it. If it leaks:

1. Change `SITE_ACCESS_KEY` in Netlify.
2. Redeploy.
3. Share the new key. The old key and every existing unlock cookie
   stop working automatically. No code change is needed.

## Honest limits

- Key-only is simpler but weaker than a separate server secret: the
  cookie signing is derived from the key (PBKDF2, 50,000 iterations,
  so guessing from a leaked cookie is impractical), but there is no
  second independent secret.
- Wrong attempts are slowed and limited per IP, but that counter is
  per server instance, not a global wall. The main protection is the
  key space: 36^8 ≈ 2.8 trillion combinations.
- Locking the whole site stops public traffic and search indexing;
  ad impressions come only from key users. Ad-network verification
  `.txt` files stay reachable so ownership checks keep working.
- This locks your website only. The original source sites remain
  public, as with any aggregator.
