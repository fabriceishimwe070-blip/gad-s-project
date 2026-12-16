# Project Progress — Animated Portfolio and Long-Form Video Platform

Last updated: 2026-12-16

## Stack
- Next.js (App Router, TypeScript), React client components
- Prisma + Supabase/PostgreSQL, Vercel Blob / local media storage
- Custom cookie-session auth with role-based `OWNER` / `VISITOR` access

## Completed

### Public portfolio landing (`/`)
- `/` renders the full portfolio; `/portfolio` remains as the hub URL.
- The landing route uses a dedicated full-width shell (`.portfolio-landing`, `.portfolio-topbar`, `.portfolio-main`) with **no application sidebar**.
- Top bar: brand, theme toggle, and role-aware actions — `Sign in` for visitors; `Home`, `Library`, `Studio`, `Portfolio Editor`, `Settings`, `Sign out` for the owner.
- Published sections on the public site: hero, skills, education, experience, achievements, certificates, projects, The Visual Experience gallery, services, about, contact.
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

### Owner-controlled portfolio buttons and animations
- Settings → **Site & portfolio** now includes a **Portfolio buttons** panel:
  - owner-editable background, text and border/glow colours;
  - solid, outline or soft-tint style;
  - corner radius from 0–40px;
  - a live preview using the same CSS as the public portfolio.
- The same tab includes a **Portfolio animations** panel:
  - global on/off;
  - fade, slide or zoom reveal;
  - slow/normal/fast speed;
  - up/down/left/right direction;
  - scroll or page-load trigger;
  - separate The Visual Experience image and video reveal toggles;
  - per-section checkboxes (hero, skills, education, experience, achievements, certificates, projects, The Visual Experience, services, about, contact). No section selected means all sections animate.
  - a **Preview animations** action that applies the draft immediately and opens `/portfolio`.
- Button and animation choices are normalized in `src/lib/db.ts`, persisted through `PUT /api/theme`, and applied to both `/` and `/portfolio/<slug>` via CSS variables in `src/components/Shell.tsx`.
- Reveals run once via `IntersectionObserver` (or a short stagger for page-load trigger) and then remove their marker so existing hover behaviour is unchanged.
- `prefers-reduced-motion: reduce` is respected: reveals and image/video animations are disabled for visitors who request reduced motion.
- Current saved style: deep teal buttons (`#0F766E`), white text, mint border/glow (`#5EEAD4`), 18px radius, solid style, slide reveal at normal speed, upward direction, on-scroll trigger, all sections plus images and videos animated.

### Portfolio fonts, contact buttons and media labels
- Settings → **Site & portfolio** now includes a **Portfolio fonts** panel with a Google-Docs-style picker (52 prepared fonts) for:
  - button text;
  - portfolio headings;
  - all other portfolio content.
- The picker accepts any typed Google Fonts family as well; only selected web fonts are loaded, and system fonts use local fallbacks.
- Font choices are normalized in `src/lib/db.ts`, saved with the existing theme row, and applied through `--pf-button-font`, `--pf-heading-font` and `--pf-body-font` to `/`, `/portfolio` and `/portfolio/<slug>`.
- Current saved fonts: buttons `Playfair Display`, headings `Montserrat`, content `Lato`.
- Contact methods (email, phone number, WhatsApp, Instagram) and the contact form submit button use the same styled `.btn` appearance: owner-controlled background, text/border colours, corner radius and font family from Settings → Site & portfolio.
- Facebook remains hidden in the portfolio hero and contact section. The website link remains in the hero only; the contact section and contact editor now use Instagram instead of Website.
- The contact editor has **Instagram (username or link)**; public links resolve usernames to `https://instagram.com/...`. The saved hero handle (`fabr-ice7397`) was copied non-destructively into the contact section's `content` and `draftContent` so the button is visible. No new handle was invented.
- Phone and WhatsApp values are already saved and render on the public contact section.
- Public labels are now `Creative videos`, `Event Highlight`, `Documentary videos` and `The Visual Experience`. Routes and media types remain unchanged for compatibility.
- `Professional portfolio · <year>` was removed from the public hero and fallback hero; no dated portfolio eyebrow is rendered.

### Owner-controlled text colours
- Settings → Appearance now includes **Text colour** and **Secondary text colour**.
- `textColor` overrides `--text`, `--heading`, `--link` and portfolio headings/eyebrows; `mutedTextColor` overrides `--muted` for secondary copy such as intros, captions and metadata.
- The note “Text colours apply across the site, including the whole portfolio” appears under the colour fields.
- Colour values are normalized in `src/lib/db.ts`, persisted with the existing theme row, and applied by `applyThemeVars()` in `src/components/Shell.tsx`; no schema changes were needed.

### Contact message delivery and owner inbox
- `POST /api/contact` saves every valid message, then creates a `CONTACT` owner notification containing the sender, email and a message preview, linking to `/studio/messages`. Notification creation is best-effort so a saved message is never hidden by an alert failure.
- The notification badge refreshes every 15 seconds and immediately when the owner returns to the tab; the Messages inbox refreshes every 20 seconds and also has a manual Refresh button.
- A new owner-only `/studio/messages` page lists All/Unread/Read messages, shows sender email as a `mailto:` link, and supports mark read/unread. It is linked from the owner navigation and the Creator Studio dashboard stat card.
- Delivery is in-app (notification badge plus persistent inbox); no external email/SMS provider is configured or implied.

### Playback resilience
- Autoplaying feed previews now use an `IntersectionObserver`, limit concurrent streams to three, prioritise visible videos with `preload="auto"`, pause off-screen videos, and retry briefly after buffering interruptions.
- If a preview media request fails, the thumbnail poster remains visible instead of leaving a broken video frame.
- Highlight/short playback uses the same retry helper, and the watch page buffers the current source ahead with `preload="auto"` plus a non-blocking “Buffering…” status.
- Local uploaded media continues to use HTTP range responses and immutable cache headers, so scrubbing and repeat playback do not re-download the file.

### Brand rename to GadMediaHouse
- All visible `GAD'S PORTFOLIO` / `Gad's Portfolio` text, page metadata, marketing copy, owner-facing labels, code comments and package/docs identifiers now use `GadMediaHouse`.
- Both application shells render a single `GadMediaHouse` wordmark; the `Made by Programmer Ishimwe Fabrice` credit is unchanged.
- The saved site setting name and the seeded introduction production title/slug were updated with non-destructive Prisma updates; no schema changes or migrations were made.

### Latest naming and portfolio contact refresh
- Photos/images naming now uses `The Visual Experience` across public chips, search/home filters, gallery tabs, empty/loading states, API section labels, sidebar/nav, studio previews, portfolio section editor options, type badges, metadata and code comments.
- Highlight/short naming now uses `Event Highlight` in the same places (display label only; `/shorts` and the `HIGHLIGHT` media type are unchanged).
- Earlier in-progress `PictureMemories` wording was fully replaced; no source references remain.
- Portfolio hero and contact editors show **Phone number** and **WhatsApp (number or link)**; the contact editor also shows **Instagram (username or link)** instead of Website, and public rendering uses `tel:`, `wa.me` and `instagram.com` links.
- A non-destructive Prisma label-sync script was run against portfolio sections; it reported no label changes were needed in saved section JSON.
- No schema changes, migrations, DB resets or feature removals were made in this pass.

### Verification performed
- `npx tsc --noEmit` passes.
- `npm run build` passes (Prisma generate + Next production build); dev server restarted afterwards.
- Browser smoke checks on the running dev server:
  - `/` — no sidebar, full-page hero, all sections, contact email, no audio section, no console errors.
  - Sign in as owner → redirected to `/home`, owner nav visible, only long videos in feed.
  - Sign out → `/` shows `Sign in` again.
  - `/home` while anonymous → sign-in form.
  - Settings → Site & portfolio: changed button colours/style/radius and animation style, saved, reloaded, and confirmed the values through `GET /api/theme`.
  - Fresh public portfolio tab: saved button colours and 18px radius reached the page; root carried `data-pf-anim="slide"` and `data-pf-trigger="scroll"`.
  - Scrolled the landing page: reveal markers became visible on entry and were removed after the transition; below-fold items stayed hidden until scrolled into view.
  - Signed-out visitor tab: top bar showed `Sign in` while the saved button styling and slide animation still applied.
  - Settings → Site & portfolio: chose Playfair Display/Montserrat/Lato, saved, reloaded, and confirmed all three values through `GET /api/theme`; 52 font choices were available.
  - Fresh public tab: computed body/heading/button fonts matched the saved choices, and only the selected Google Fonts were requested.
  - `/portfolio/contact`: email, phone, WhatsApp and Instagram buttons plus `Send message` all used the saved background, text/border colours, 16px radius and Playfair Display button font; no Website button appeared.
  - `/home`, `/videos`, `/shorts` and `/documentaries`: sidebar/chips/page headings showed `Creative videos`, `Event Highlight` and `Documentary videos`; no console errors.
  - Autoplay smoke check: the home feed had four preview videos, at most three playing at once, with `preload="auto"` on visible items; off-screen items were paused.
  - No browser console errors on the tested portfolio and video tabs.
  - Latest naming pass: `/`, `/images`, `/shorts`, `/portfolio/contact` and `/settings` showed the new `The Visual Experience` / `Event Highlight` labels; no `PictureMemories`, `Highlights videos`, dated portfolio eyebrow or Facebook text appeared, and `/portfolio/contact` showed Instagram.
  - `/studio/portfolio` showed the `The Visual Experience gallery` section option plus `Phone number` and `WhatsApp (number or link)` editor fields.
  - Settings → Appearance showed both **Text colour** and **Secondary text colour**, with the whole-portfolio note and preview chips using the new labels.
  - Settings → Site & portfolio helper text explicitly named the contact buttons and still exposed background, radius and button font controls.
  - A test contact submission showed the success toast; within the owner tab's polling interval the test message appeared in `/studio/messages`, Unread increased from 3 to 4, and `GET /api/notifications` returned the `New contact message` notification with sender preview and `/studio/messages` link.
  - No console errors on the public contact, settings or owner inbox tabs.
  - `npx tsc --noEmit` and `npm run build` both pass after the final edits; the dev server was restarted after the production build.
- No destructive DB commands; no schema migrations in this pass.

## Remaining / not yet implemented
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
