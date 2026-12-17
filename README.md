# GadMediaHouse

A cinematic media and professional-identity platform for **Ishimwe Fabrice**: a YouTube-style feed, highlights, videos and documentaries, an image gallery, audio + a persistent music player, live events, a portfolio, a creator studio, and viewer accounts with personalized recommendations and download approvals.

Built with **Next.js 15 + React 19 + TypeScript + CSS + Prisma + Neon PostgreSQL**, deployable on **Vercel**. No PHP. Media binaries never live in PostgreSQL — only metadata and object-storage references.

> **Status:** the schema and seed have been executed against Neon, the production build passes, and owner + viewer sign-in were verified locally. The Vercel deployment itself has **not** been executed here. Cloudflare R2, YouTube embedding and direct-video URL flows were added without removing Vercel Blob; they still need a real deployment/credentials for end-to-end verification. Follow the steps below with your own Vercel project before claiming the site is live.

---

## 1. Project file budget (22 files after the R2/URL upgrade)

This project was originally kept to 20 project files. The storage/URL upgrade adds two server helpers, so the current budget is **22 project files** (source + config + schema + README). Generated or ignored artifacts such as `node_modules/`, `.next/`, `next-env.d.ts`, `tsconfig.tsbuildinfo`, `.env` and `public/uploads/` are not project files.

| # | File | Purpose |
|---|------|---------|
| 1 | `package.json` | scripts and pinned dependencies |
| 2 | `package-lock.json` | exact dependency tree for reproducible installs |
| 3 | `tsconfig.json` | TypeScript configuration |
| 4 | `next.config.ts` | Next.js config, security headers, image hosts |
| 5 | `.gitignore` | ignores secrets, build output, local uploads |
| 6 | `.env.example` | the only committed environment template |
| 7 | `prisma/schema.prisma` | full PostgreSQL data model |
| 8 | `prisma/seed.ts` | idempotent owner/theme/portfolio seed |
| 9 | `src/app/layout.tsx` | root layout and metadata |
| 10 | `src/app/globals.css` | complete design system |
| 11 | `src/app/[[...slug]]/page.tsx` | client-side route switch |
| 12 | `src/app/api/[...path]/route.ts` | single API route (all endpoints) |
| 13 | `src/components/Shell.tsx` | shell, theme, music, trail, marquee |
| 14 | `src/components/Public.tsx` | public pages and players |
| 15 | `src/components/Portfolio.tsx` | portfolio view and owner editor |
| 16 | `src/components/Studio.tsx` | auth, creator studio, admin |
| 17 | `src/lib/db.ts` | Prisma helpers, storage, recommendations |
| 18 | `src/lib/auth.ts` | sessions, tokens, guards, password hashing |
| 19 | `src/lib/client.ts` | shared types and browser upload helpers (Blob/R2/local) |
| 20 | `src/lib/r2.ts` | server-only Cloudflare R2 presigning/multipart helpers |
| 21 | `src/lib/videoUrl.ts` | server-only YouTube/direct URL parsing and SSRF checks |
| 22 | `README.md` | this document |

Because the file cap leaves no room for a `prisma/migrations/` directory (each migration adds at least two files), this project uses **`prisma db push`** to create/synchronize the schema instead of migration files. See step E.

---

## 2. Requirements

- Node.js **20.9+** (tested with Node 24)
- npm 10+
- A free **Neon** account and project
- A **Vercel** account (for deployment)
- Optional but required for production features:
  - Vercel **Blob** store token (large/persistent media uploads) **or** Cloudflare **R2** bucket + API token
  - A livestreaming provider playback URL (Mux, Cloudflare Stream, etc.)

---

## 3. Exact setup steps (A → H)

### A. Create the Neon database

1. Go to <https://neon.tech>, create a project (e.g. `gadmediahouse`) in the region closest to your audience.
2. Open **Dashboard → Connect** (or **Connection Details**).
3. Copy **both** connection strings:
   - **Pooled** — host contains `-pooler`. This becomes `DATABASE_URL`.
   - **Direct / unpooled** — same host without `-pooler`. This becomes `DATABASE_URL_UNPOOLED`.
   - Keep `sslmode=require` in both strings.
4. Do **not** create tables by hand; Prisma will do it.

### B. Create the local `.env`

In `C:\Users\art\Desktop\A.Gad`:

```powershell
Copy-Item .env.example .env
```

Open `.env` and fill it. This is the **only** local secrets file; Next.js and the Prisma CLI both read it.

```dotenv
DATABASE_URL="postgresql://USER:PASSWORD@ep-xxxx-pooler.REGION.aws.neon.tech/neondb?sslmode=require"
DATABASE_URL_UNPOOLED="postgresql://USER:PASSWORD@ep-xxxx.REGION.aws.neon.tech/neondb?sslmode=require"
AUTH_SECRET="<long random hex>"
OWNER_EMAIL="your-real-email@example.com"
OWNER_PASSWORD="choose-a-strong-password"
OWNER_NAME="Ishimwe Fabrice"
NEXT_PUBLIC_SITE_URL="http://localhost:3000"
BLOB_READ_WRITE_TOKEN=""
LIVEKIT_URL="wss://your-project.livekit.cloud"
LIVEKIT_API_KEY=""
LIVEKIT_API_SECRET=""
MAX_UPLOAD_MB="51200"

# Optional: Cloudflare R2 (leave all empty if you only use Vercel Blob)
CLOUDFLARE_ACCOUNT_ID=""
R2_ACCESS_KEY_ID=""
R2_SECRET_ACCESS_KEY=""
R2_BUCKET_NAME=""
R2_ENDPOINT=""
R2_PUBLIC_URL="https://your-public-r2-domain.example.com"
```

Generate `AUTH_SECRET` with:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Rules:

- Never commit `.env`. `.gitignore` already blocks it.
- `OWNER_EMAIL`/`OWNER_PASSWORD` create the **single owner account**. There is no public owner registration.
- Re-running the seed **resets** the owner password to the current `OWNER_PASSWORD`. Treat that value as the source of truth, or change it deliberately and re-seed.

### C. Install dependencies

```powershell
npm install
```

This also runs `prisma generate` via `postinstall`.

If npm reports corrupted tarballs / `ECONNRESET`, run `npm cache verify` and retry; the bundled cache can be incomplete on slow networks.

### D. Validate the schema

```powershell
npx prisma validate
npm run typecheck
```

`prisma validate` needs `DATABASE_URL` and `DATABASE_URL_UNPOOLED` to be present in `.env`. It does not contact the database.

### E. Create the database schema

```powershell
npm run db:push
```

This applies `prisma/schema.prisma` to the Neon database (safe on a new/empty database). It is intentionally used instead of `prisma migrate deploy` because the 20-file limit forbids a migrations folder.

**Important:** `db push` can be destructive if you later remove/rename columns. Prisma will warn and refuse without `--accept-data-loss`. **Never** add `--accept-data-loss` on a database containing real content. When you need a schema change on live data, back up first (Neon branches are ideal) and review the warning.

Then seed the owner, theme, portfolio scaffold and settings:

```powershell
npm run db:seed
```

Expected: a message that the owner account was created/updated. Seeding is idempotent.

### F. Run locally

```powershell
npm run dev
```

Open <http://localhost:3000>.

- Sign in as owner at `/login` using `OWNER_EMAIL` + `OWNER_PASSWORD`.
- Viewers create their own email + password account on the same `/login` page. No verification email is sent.
- Studio: `/studio` — dashboard, `/studio/upload`, `/studio/content`, `/studio/requests`, `/studio/comments`, `/studio/live`, `/studio/portfolio`.
- Admin: `/admin`, settings: `/settings`.
- Public routes: `/`, `/highlights`, `/videos`, `/documentaries`, `/images`, `/audio`, `/live`, `/portfolio`, `/watch/<id>`, `/library`, `/personalize`, `/search`.

Local media uploads without a Blob token go to `public/uploads/` (git-ignored, local machine only, max `MAX_UPLOAD_MB`). Files are sent in 8 MB pieces and assembled on disk, so long films never hit a single-request timeout and are not buffered in memory. With a Blob token, uploads go directly to Vercel Blob in resumable chunks (up to 100 GB per file). With R2 configured, choose **Cloudflare R2** in the upload screen and the browser uploads directly to the bucket using short-lived presigned URLs (single PUT for small files, parallel multipart parts for large files). Existing Blob/local media keeps its stored URL and remains playable; nothing is auto-migrated.

### G. Configure production services

**Vercel Blob (required on Vercel for uploads):**

1. Vercel dashboard → your project → **Storage** → **Create Database** → **Blob**.
2. Create a read/write token and copy it.
3. Set `BLOB_READ_WRITE_TOKEN` in Vercel env vars (and in `.env` if you want Blob locally).
4. Without this token, production uploads above the 4 MB serverless limit cannot work; Vercel's filesystem is not persistent.

**Cloudflare R2 (alternative/additional object storage):**

1. In Cloudflare, create an R2 bucket and enable a **public domain** (r2.dev or your own custom domain). The app stores the public URL in Neon, so a public read URL is required.
2. Create an R2 API token with **Object Read & Write** for that bucket. Copy the **Access Key ID** and **Secret Access Key**; they are used only on the server.
3. Set these variables locally (`.env`) and in Vercel (Production + Preview):

   | Name | Value |
   |------|-------|
   | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID (used to derive the S3 endpoint if `R2_ENDPOINT` is blank) |
   | `R2_ACCESS_KEY_ID` | R2 API token Access Key ID |
   | `R2_SECRET_ACCESS_KEY` | R2 API token Secret Access Key |
   | `R2_BUCKET_NAME` | Exact R2 bucket name |
   | `R2_ENDPOINT` | Optional: `https://<account-id>.r2.cloudflarestorage.com` (set explicitly if you use a different endpoint) |
   | `R2_PUBLIC_URL` | Public read base URL, e.g. `https://pub-<hash>.r2.dev` or `https://media.yourdomain.com` (no trailing slash) |

4. Configure bucket **CORS** so the browser can PUT directly. Example (replace the origin with your real site URL):

   ```json
   [
     {
       "AllowedOrigins": ["https://your-project.vercel.app", "http://localhost:3000"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

   `ExposeHeaders: ["ETag"]` is **required** for multipart uploads: the browser reads each part's ETag to complete the upload. Without it, large uploads fail with a clear message.

5. In **Studio → Upload** or **Studio → Content**, select **Cloudflare R2** (or leave **Auto** when Blob is not configured). Large files use 10 MB parts (scaled automatically to stay within the 10,000-part limit) and uploads can be cancelled/retried. The provider is stored per production (`sourceType`), and existing Blob media is never rewritten.
6. If any R2 variable is missing, the R2 option is disabled and the API returns a precise `503` instead of failing the page. Vercel Blob remains a separate, working provider; a suspended Blob store shows an actionable error and leaves existing Blob media untouched.

**YouTube / direct video URL publishing:**

- In **Studio → Upload**, use **Import from YouTube / Video URL**. Paste a `youtube.com/watch?v=…`, `youtu.be/…`, `/shorts/…`, `/embed/…`, `/live/…` URL, or a direct `.mp4`/`.webm`/`.ogv`/`.mov` URL.
- The server validates the URL before saving. YouTube URLs are checked for a valid video ID and shown with the official thumbnail/embed; the video is **never downloaded** to Blob/R2/local storage. Direct URLs are checked with an SSRF-safe DNS/host check and a HEAD/content-type check where the host allows it.
- Playback uses the official YouTube iframe for YouTube sources and HTML5 `<video>` for direct URLs and uploaded files. If a direct URL is blocked, unsupported, or unavailable, the player reports it gracefully instead of assuming the URL is playable.
- Downloads are disabled for YouTube embeds in both the UI and the API. Site view events are only recorded for HTML5 playback; YouTube analytics stay with YouTube.

**Email (not required):**

- The site sends **no email** and has no verification codes. Viewer accounts use an email + password that you create directly in the app.
- The owner password is reset by editing `OWNER_PASSWORD` in `.env` and running `npm run db:seed`.

**Livestreaming (LiveKit Cloud):**

Live video uses [LiveKit](https://livekit.io). The owner goes live from **Studio → Live studio** with the in-app camera/microphone; viewers watch on **/live**. No OBS or RTMP bridge is required.

1. Create a project at <https://cloud.livekit.io> and open **Settings → Keys**.
2. Copy the **WebSocket URL** (`wss://<project>.livekit.cloud`), the **API key** and the **API secret**.
3. Add them locally and in Vercel (Production + Preview):

   ```dotenv
   LIVEKIT_URL="wss://<project>.livekit.cloud"
   LIVEKIT_API_KEY="<api key>"
   LIVEKIT_API_SECRET="<api secret>"
   ```

4. Redeploy. Open **Settings → Account & system** (or the Admin overview) and confirm **Live video (LiveKit)** shows *Configured*.

Notes:

- The `wss://` URL is only handed to the LiveKit SDK. Opening it directly in a browser tab will show a "temporarily unavailable" page — that is expected and not the app flow.
- The secret never reaches the browser. `POST /api/live/token` signs a short-lived (2 hour) token: the owner gets publish rights, viewers get subscribe-only.
- If the variables are missing the API returns a precise `503` naming the missing key, and the UI shows the same message instead of a broken player.
- If your project still uses the older `STREAMING_PLAYBACK_URL` / `STREAMING_SERVICE_KEY` names, they are read as `LIVEKIT_URL` and `LIVEKIT_API_SECRET` fallbacks. The explicit `LIVEKIT_*` variables always win, and `LIVEKIT_API_KEY` is always required.

### H. Deploy with GitHub + Vercel

1. Create an empty GitHub repository (private is fine).
2. In `C:\Users\art\Desktop\A.Gad`:

   ```powershell
   git init
   git add .
   git commit -m "GadMediaHouse initial commit"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<repo>.git
   git push -u origin main
   ```

3. Verify `.env` is **not** in the commit: `git status` should not list it.
4. In Vercel: **Add New → Project → Import** the repository.
5. Framework preset: **Next.js**. Root directory: repository root. Build command: `npm run build`. Install command: `npm install`.
6. Add these Environment Variables (Production, Preview, and Development as appropriate):

   | Name | Value |
   |------|-------|
   | `DATABASE_URL` | Neon **pooled** string |
   | `DATABASE_URL_UNPOOLED` | Neon **direct** string |
   | `AUTH_SECRET` | same long random hex |
   | `OWNER_EMAIL` | owner email |
   | `OWNER_PASSWORD` | owner password |
   | `OWNER_NAME` | `Ishimwe Fabrice` |
   | `NEXT_PUBLIC_SITE_URL` | `https://<your-project>.vercel.app` (update after first deploy if needed) |
   | `BLOB_READ_WRITE_TOKEN` | Vercel Blob token |
   | `LIVEKIT_URL` | `wss://<project>.livekit.cloud` |
   | `LIVEKIT_API_KEY` | LiveKit API key |
   | `LIVEKIT_API_SECRET` | LiveKit API secret |
   | `MAX_UPLOAD_MB` | `51200` (local disk only; Blob/R2 uploads are not limited by this) |
   | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID (or set `R2_ENDPOINT`) |
   | `R2_ACCESS_KEY_ID` | R2 API token Access Key ID |
   | `R2_SECRET_ACCESS_KEY` | R2 API token Secret Access Key |
   | `R2_BUCKET_NAME` | R2 bucket name |
   | `R2_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` (optional if account ID is set) |
   | `R2_PUBLIC_URL` | Public read base URL for the bucket (required) |

7. Deploy. Add the production domain to Neon if you restrict connections (Neon allows TLS by default).
8. Run the schema push **once** from your machine against production Neon (Vercel build does not push schema):

   ```powershell
   npm run db:push
   npm run db:seed
   ```

   Use the production values in `.env` for this step, or pass a temporary env. After creation you can restore local values.
9. Redeploy after changing `NEXT_PUBLIC_SITE_URL`, because `NEXT_PUBLIC_*` values are baked at build time.
10. Test on the deployed URL: owner login, viewer registration, upload a small image, publish, comment/like with the viewer account, request a download, approve it, open the download link from the Library.
11. If R2 is configured, upload one small and one large file with **Cloudflare R2** selected, publish, then play them on `/watch/<id>` and in Shorts. Import one YouTube URL and one direct `.mp4` URL, confirm the correct player/source badge, and confirm YouTube download is unavailable. Reopen an older Blob production to confirm its URL still plays.

> **Honest limitation:** `BLOB_READ_WRITE_TOKEN`, `DATABASE_URL` and the Vercel project must be provided by you. No deployment is claimed as working until these steps are executed and tested.

---

## 4. Features

- **Feed / highlights / videos / documentaries / images / audio** with search, sorting, categories, featured rows and a persistent music player.
- **Watch page** with parts/episodes, chapters, captions URL, likes, comments (with owner moderation), view tracking and recommendations.
- **Portfolio** with published/draft content, image masks (circle, square, rounded, portrait, heart, arch), audio section and owner-only editor.
- **Creator studio**: uploads, content manager (draft/published/scheduled/archived), reordering, parts, chapters, live events, comments, download requests.
- **Download approval workflow**: signed-in viewer requests → owner approves → signed 24-hour token → link appears in the viewer's Library → redirect to object storage.
- **Personalization**: signed-in viewers choose interests; recommendations are DB-backed and never invent productions; opt-out and history clearing supported.
- **Theming**: colors, fonts, glow, mouse trail, marquee, sidebar/music settings stored in the database.
- **Notifications / activity log / admin** for the owner.
- **Security**: bcrypt passwords for owner and viewers, HMAC-signed sessions and download tokens, `SameSite=Lax` cookies, server-side owner guards on every owner action, origin checks, rate limits, security headers.
- **Scheduled publishing**: due scheduled productions are released when the API is used.
- **Multiple storage providers**: Vercel Blob, Cloudflare R2 (presigned multipart/large files) and local dev disk, selectable per upload without migrating existing media.
- **URL publishing**: import YouTube links as official embeds (never downloaded) or direct video URLs with server-side validation and HTML5 playback.

---

## 5. Data and storage model

- PostgreSQL stores users, productions, parts, chapters, comments, likes, download requests, live events, portfolio, theme, settings, notifications, activity, interests and view events.
- Media binaries are **not** stored in PostgreSQL. `mediaUrl` / `thumbnailUrl` / `storageKey` point to Vercel Blob, Cloudflare R2, or `public/uploads` (local dev).
- `Production.sourceType` records the origin (`upload`, `vercel_blob`, `cloudflare_r2`, `youtube_embed`, `direct_url`); `sourceUrl` keeps the original YouTube/direct URL and `externalId` keeps the YouTube video ID. These columns are additive; existing rows default to `upload`.
- `DATABASE_URL` (pooled) is used at runtime; `DATABASE_URL_UNPOOLED` is used by Prisma CLI commands such as `db:push`.

---

## 6. Useful commands

```powershell
npm run dev         # local development
npm run typecheck   # TypeScript check (passes)
npm run build       # prisma generate + next build (passes locally)
npm run start       # run the production build
npm run db:validate # validate prisma/schema.prisma
npm run db:push     # create/sync schema on Neon
npm run db:migrate  # alias of db:push (kept for convenience)
npm run db:seed     # seed owner/theme/portfolio/settings
npm run db:studio   # Prisma Studio
```

### Neon connection notes

- Prisma uses the PostgreSQL URI (`postgresql://...`). The Neon **Data API** URL (`https://...apirest.../rest/v1`) is a separate HTTP API and is **not** a `DATABASE_URL`.
- If the pooled host is unreachable from your machine, use the **direct** host for `DATABASE_URL` while developing locally. Use the pooled host on Vercel.
- Add `connect_timeout=30` to the URL if Neon is waking from idle.
- Neon keeps database rows permanently. Media **files** need Vercel Blob in production; only their metadata and URLs live in Neon.

---

## 7. Known limitations (by design, stated honestly)

- **No migrations folder** because of the 20-file cap; schema changes use `db push`. Back up Neon before changing a live schema.
- **No built-in transcoding/HLS packaging.** Uploaded files are served as-is. For adaptive streaming, upload an HLS/DASH URL from an external provider.
- **No RTMP ingest.** Live playback requires a provider URL; browser capture is preview-only.
- **No email is sent.** There are no verification or reset codes. Viewers register with email + password; the owner password is reset through `.env` + `npm run db:seed`.
- **Vercel filesystem is not persistent.** Production uploads require Vercel Blob or Cloudflare R2.
- **R2 needs a public read URL.** `R2_PUBLIC_URL` is required; private R2 buckets are not served by this app. Multipart uploads require CORS to expose `ETag`.
- **YouTube is embed-only.** No video download, DRM/access bypass, or offline copy is attempted. Availability, region locks and analytics are controlled by YouTube. Site view events are not counted for YouTube embeds.
- **Direct URLs depend on the source host.** Hotlink protection, CORS, expired links or unsupported codecs can prevent HTML5 playback even after validation; the player shows an error instead of assuming the URL is playable.
- **No automatic migration.** Existing Blob/local records keep their old URLs and source type until an owner deliberately replaces the file.
- **No automated test suite** in this file budget; verification is typecheck + production build + manual flows.

---

## 8. Final checklist

- [ ] Neon project created; pooled + direct strings copied.
- [ ] `.env` created from `.env.example`; all required values filled.
- [ ] `AUTH_SECRET` is long, random, and not committed.
- [ ] `npm install` succeeded.
- [ ] `npx prisma validate` passes.
- [ ] `npm run db:push` created the tables.
- [ ] `npm run db:seed` created the owner and default theme.
- [ ] `npm run typecheck` and `npm run build` pass.
- [ ] Owner can sign in at `/login`.
- [ ] Owner can upload and publish a production.
- [ ] Visitor flow works: viewer sign-up/sign-in, like/comment, personalized recommendations.
- [ ] Download request → approval → 24-hour link in the Library → stored file works.
- [ ] Vercel project imported; all environment variables set.
- [ ] `NEXT_PUBLIC_SITE_URL` matches the production domain.
- [ ] `BLOB_READ_WRITE_TOKEN` configured for production uploads (or R2 variables below).
- [ ] R2 bucket public URL + CORS expose `ETag`; all six R2 variables set if using R2.
- [ ] Production schema pushed and seeded once (adds `sourceType`, `sourceUrl`, `externalId` without deleting rows).
- [ ] No secrets in GitHub (`git status` clean of `.env`).
- [ ] Uploaded a small and a large file through the selected provider and played both.
- [ ] YouTube URL import shows the official embed and blocks downloads; direct URL import plays in HTML5.
- [ ] An existing Blob production still plays after the upgrade.
- [ ] Deployed site tested end-to-end.

---

## 9. Upgrade verification (R2 + URL publishing)

Run these locally before deploying:

```powershell
npx prisma validate
npm run typecheck
npx next build        # use this directly if a running `npm run dev` process holds the Prisma engine DLL
npm run db:push       # only after backing up a database that already has real data
```

Results in the workspace where this upgrade was prepared:

- `npx prisma validate` — **passed**.
- `npm run typecheck` — **passed**.
- `npx next build` — **passed** (compiled, types checked, static pages generated). It also passed with an isolated temporary `distDir` while dev servers were running; in the shared `.next` directory those dev servers can race the build and produce a stale `nft.json` error.
- `npm run build` — the `prisma generate` step hit a Windows `EPERM` rename because two `next dev` processes were holding `node_modules/.prisma/client/query_engine-windows.dll.node`. The client had already been generated with the new fields. Stop local dev servers and rerun `npm run build` in a clean shell before deployment.

Manual checks to perform in the browser:

1. Owner sign-in → **Studio → Upload**: provider selector shows Vercel Blob/Cloudflare R2 as configured or disabled correctly.
2. Upload a small image and a large video with each configured provider; progress advances, cancel works, and the saved production opens from `/watch/<id>` and Shorts.
3. **Import from YouTube / Video URL**: validate a `youtube.com/watch?v=…`, `youtu.be/…` and `/shorts/…` URL; thumbnail preview appears, save/publish shows the official iframe, and no Download button is present.
4. Validate a direct `.mp4` URL; it plays in HTML5 with the **External URL** badge. Try a non-video or private/local URL and confirm the server rejects it.
5. Open an older Blob production and confirm its original URL still plays; switch providers on a replacement file and confirm only the new file's `sourceType` changes.

Not verifiable in this workspace (no real external credentials/deployment): real R2 multipart completion against a live bucket, R2 CORS/`ETag` exposure, suspended/missing Blob-store behavior on Vercel, YouTube embed playback under the deployed CSP/domain, live direct-URL availability, Neon persistence of the new columns, and LiveKit. Treat those as untested until steps G/H/9 are executed with your own services.

---

Made by **Programmer Ishimwe Fabrice**.
