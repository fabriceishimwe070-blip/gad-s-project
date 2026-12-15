# Project Progress — Animated Portfolio and Long-Form Video Platform

Last updated: 2026-12-15

## Stack
- Next.js (App Router, TypeScript), React client components
- Prisma + Supabase/PostgreSQL, Vercel Blob / local media storage
- Custom cookie-session auth with role-based `OWNER` / `VISITOR` access

## Completed

### Public portfolio landing (`/`)
- `/` renders the full portfolio; `/portfolio` remains as the hub URL.
- The landing route uses a dedicated full-width shell (`.portfolio-landing`, `.portfolio-topbar`, `.portfolio-main`) with **no application sidebar**.
- Top bar: brand, theme toggle, and role-aware actions — `Sign in` for visitors; `Home`, `Library`, `Studio`, `Portfolio Editor`, `Settings`, `Sign out` for the owner.
- Published sections on the public site: hero, skills, education, experience, achievements, certificates, projects, photography gallery, services, about, contact.
- Owner identity `Shingiro Gad` is reflected in the hero, site setting, and owner user record.
- Contact email `fabriceishimwe070@gmail.com` is published in both `content` and `draftContent` (the public site reads `draftContent` first).
- Footer credit `Made by Programmer Ishimwe Fabrice` preserved.
- Audio showcase section is hidden from the public site (data preserved); the soundtrack player is not rendered on the landing page.

### Authentication and private home (`/home`)
- Visitors can browse the public portfolio without signing in.
- `/home` is gated: anonymous visitors are shown the sign-in form; signed-in users are taken to the long-form video home.
- `/home` uses the existing `HomePage` component (`type=VIDEO,DOCUMENTARY&docLength=LONG`) — no shorts, clips, or image posts in the feed.
- Sign-in with the owner account redirects to `/home`; the full app shell/sidebar and owner navigation appear there.
- Owner credentials: `fabriceishimwe070@gmail.com` / `fabrice2007`.
- Owner can change email/password in Settings → Account (current password required).

### Studio / owner controls
- Creator Studio, Portfolio Editor, settings, admin, comments, download requests, uploads, and media management are intact.
- Live streaming UI/API disabled (routes return 404/410); DB models and records preserved.
- Follow functionality and audio routes/UI removed; DB records preserved.

### Verification performed
- `npx tsc --noEmit` passes.
- `npm run build` passes (Prisma generate + Next production build); dev server restarted afterwards.
- Browser smoke checks on the running dev server:
  - `/` — no sidebar, full-page hero, all sections, contact email, no audio section, no console errors.
  - Sign in as owner → redirected to `/home`, owner nav visible, only long videos in feed.
  - Sign out → `/` shows `Sign in` again.
  - `/home` while anonymous → sign-in form.
- No destructive DB commands; no schema migrations in this pass.

## Remaining / not yet implemented
- **Owner-controlled animation settings** (per-section enable/disable, style, speed, direction, trigger, preview) are not yet wired into a settings panel or persisted. The portfolio currently uses existing CSS transitions only.
- **Watch history / continue watching / progress tracking** needs an additive Prisma model, API, and player UI.
- **Reset password** exists in the existing auth flow but was not re-tested in this pass.

## Required environment
Copy `.env.example` to `.env` and supply:
- `DATABASE_URL` (Supabase/PostgreSQL connection string)
- `DIRECT_URL` (if required by the pooler)
- `BLOB_READ_WRITE_TOKEN` (Vercel Blob) or configure local storage
- Auth/session secret used by the existing custom auth helpers

## Resume notes
- Work from the current working tree; do not rebuild from scratch.
- Keep `draftContent` and `content` in sync when editing portfolio data via scripts — `contentOf()` reads `draftContent` first.
- Four reference PNGs in the workspace root are intentionally untracked.
