# Rebound — Build Plan

Campus book and notes exchange for SNU Chennai. Students list books and notes,
then exchange them in person.

Last updated: 12 December 2026

Name: **Rebound** (was BookBridge). Theme: **Oxblood and Cream** — wine `#5A1F2B`,
gold `#B98A3E`, cream `#F4EDE1`. Tokens live in `app/src/theme.ts`.

---

## Where we are now

**Backend** (`api/`) — Cloudflare Worker + Hono + D1, runs locally with Wrangler.

| Done | Detail |
|---|---|
| Auth | College-email OTP, JWT 30 days, dev code shown on screen |
| Profile | Name, branch, semester, phone, hostel block |
| Listings | Create, list with filters, get one, patch, soft delete |
| Config | Branch list and semesters |

**App** (`app/`) — Expo SDK 58 (matches the user's Expo Go), expo-router, TypeScript.

| Done | Detail |
|---|---|
| Sign-in | Email → OTP → token in secure store |
| Setup | Name, branch, semester |
| Feed | Category chips, free-only toggle, listing cards, pull to refresh |

**Database** (`api/migrations/0001_init.sql`) — tables already made:
`users`, `otp_codes`, `listings`, `exchanges`, `ratings`, `wishlists`,
`notifications`. The tables for steps 4–6 exist. Their routes do not exist yet.

**Not done yet:** push messages, snap to list, deploy.

---

## Phase 0 — UI polish (user's first ask) — DONE 9 Dec

Small, visible changes. No database work.

Done: `theme.ts`, `components/` (pressable, button, chip, badge, field,
 skeleton, error banner, empty state, listing card), skeleton feed, sticky
 search and filters, debounced search, card fade-in, header transition,
 haptics, header hidden on sign-in and setup, splash colour.
Checked on web at 390x844 and with a full sign-in flow. Android bundle compiles.

The items below were the scope.

1. **Shared design layer**
   - `app/src/theme.ts` — colours, spacing, radius, type sizes in one place.
     Today every screen has its own hard-coded numbers.
   - `app/src/components/` — `Chip`, `Button`, `Card`, `Badge`, `Screen`,
     `EmptyState`, `ErrorBanner`, `Skeleton`.
2. **Loading and empty states**
   - Use skeletons in the feed instead of a blank screen.
   - Keep the old list on screen while a new filter loads. Do not flash empty.
3. **Motion**
   - Fade and slide-in for screen transitions.
   - Chips and cards get a press scale (small spring).
   - List items fade in with a small stagger on first load.
   - Use `react-native-reanimated` — already installed.
4. **Feed ergonomics**
   - Sticky filter row.
   - Search box at the top (wire it to `?q=` — the API already supports it).
   - Tap a card → detail screen (built in Phase 1; before that, a placeholder).
5. **Keyboard and safe areas**
   - Keyboard avoiding on all forms, correct bottom inset on every screen.
6. **Haptics**
   - Light haptic on chip select, success haptic on save and verify.

**Done when:** the app feels smooth, no blank flashes, and one theme file drives
all colours.

---

## Phase 1 — Listings: create, see, find — DONE 9 Dec

Goal: a student can put a book up and another student can find it.

Done: photo upload to R2 (`POST /api/photos`, served at `/photos/<key>`),
3-step create screen (`app/listing/new.tsx`), detail screen
(`app/listing/[id].tsx`), my listings with pause, relist and delete
(`app/my-listings.tsx`), profile and edit profile (`app/profile.tsx`),
sort and price filters on the list API, avatar entry and list button on the feed.
Checked in the browser: create, detail, pause, profile edit, sign-in. Photo
upload checked with curl. Android bundle compiles.

**Backend**
- `POST /api/uploads` — signed upload for photos (see "Photo storage" below).
- Add an index for search: `CREATE INDEX idx_listings_search ON listings(title)`.
- Keep `GET /api/listings?q=` as is. Add `sort` (`new`, `price_asc`, `price_desc`).
- `GET /api/me/listings` — my active, paused, sold listings.

**App**
- **Create listing flow** (`app/src/app/list/new.tsx`), 3 steps with a progress bar:
  1. What: kind (book/notes), category, title, author/edition, course code.
  2. For whom: branches and semesters (chips, multi-select), condition,
     highlight density, description.
  3. Deal: mode (sell/lend/both), price, deposit, lend days, photos (max 5,
     compress before upload).
  - Draft is saved locally so a back-press does not lose work.
  - "Snap to list" entry point stays a stub until Phase 5.
- **Listing detail** (`app/src/app/listing/[id].tsx`): photo gallery, all fields,
  seller card (name, branch, semester, rating), "Request" button,
  "Save for later" (wishlist), "Report".
- **Search screen**: text, category, branch, semester, price range, free toggle,
  sort. Results use the same card component.
- **My listings**: tabs Active / Paused / Sold. Actions: pause, reactivate,
  mark sold, edit price, delete.
- **Profile screen**: my details, edit profile, rating history, sign out.

**Photos:** Cloudflare R2 through a Worker binding, with a signed upload URL.
R2 sits in the same platform as the Worker and has a free tier. Confirm this
choice before we build it, because it adds an R2 bucket to the account.

**Done when:** a listing made on one phone shows in the feed on a second phone
with its photos.

---

## Phase 2 — The core loop (the reason the app exists) — DONE 9 Dec

Request → accept → meet → QR handoff → done → rate.

Done: `api/src/exchanges.ts` with request, list, get, accept, decline, cancel,
refresh, complete and rate. Requests expire after 3 days. Only the two people
in an exchange can read or change it. The QR token is shown only to the
requester, lasts 10 minutes and cannot be used twice. A sale sets its listing to
`completed`; a loan sets it to `paused` (Phase 3 will restore it). Ratings
recompute `rating_avg` and `rating_count`. New column `exchanges.note`
(`api/migrations/0002_exchange_note.sql`).

Photos: a listing now accepts only photo links from our own R2 bucket.
`PHOTO_PATH` and `photosAreOurs()` in `api/src/listings.ts` check the URL shape
and ask R2 for the object on create and on photo edits. Other links get
`400 invalid_photos`.

App: `app/requests.tsx` (incoming and outgoing), `app/exchange/[id].tsx`
(accept, decline, cancel, QR with countdown, new code, stars and comment),
`app/exchange/scan.tsx` (`expo-camera` scan, manual code entry on web),
request sheet on the listing screen, Requests link on the profile.
Checked: backend end-to-end script passed 25 checks (request, accept, wrong
code, complete, code reuse, rating average, stranger blocked, foreign photo
rejected). TypeScript passes in `api` and `app`. Android bundle builds. Browser
checked the feed, requests list, accept, the QR screen and the expired-code
button. Also the owner scan with a typed code, the done banner, and a 4-star
rating that saved. Not checked on a phone: the camera scan.

Scope below.

**Backend** — new `api/src/exchanges.ts`
- `POST /api/exchanges` — request a listing. `type` is `buy` or `lend`.
  Rules: no request on your own listing, one open request per listing per user.
- `GET /api/exchanges` — mine, split as incoming and outgoing.
- `POST /api/exchanges/:id/accept` — owner only. Makes a QR token
  (`qr_token`, `qr_expires_at`, 10 minutes), sets status `accepted`.
- `POST /api/exchanges/:id/decline` and `/cancel`.
- `POST /api/exchanges/:id/complete` — the other side scans the QR token.
  Checks the token, marks `completed`, sets the listing to `completed` for a
  sale, writes a notification for both users.
- `POST /api/exchanges/:id/rate` — stars 1–5 plus a comment. One rating per side.
  Recomputes `users.rating_avg` and `rating_count` in one transaction.
- Guards: only the two people in the exchange can read or change it. No QR
  reuse. Requests expire after 3 days.

**App**
- **Requests screen** (tab): Incoming / Outgoing, with status pills.
- **Listing detail**: "Request" opens a sheet — pick buy or lend, add a note,
  see the price and deposit. Then the request is sent.
- **Owner view**: accept or decline from a notification or the requests tab.
  On accept, show the meetup details (drop point or chat-free handoff).
- **My QR screen**: full-screen QR, bright screen, 10-minute countdown.
- **Scan screen**: `expo-camera` QR scanner. Success animation, then "Rate
  [name]" prompt.

**New packages:** `expo-camera`, `expo-haptics`.

**Done when:** two accounts complete a sale end to end, and each gets a rating.

---

## Phase 3 — Lending — DONE 11 Dec

Done: `api/src/reminders.ts` and the `scheduled` handler, migration
`0003_lending.sql` (`return_marked_at`, three reminder stamps,
`users.late_returns`). Routes `POST /api/exchanges/:id/return-mark` (borrower)
and `POST /api/exchanges/:id/return` (lender; closes the loan, keeps the listing
`paused`, adds a late mark after 7 days). `POST /api/exchanges/:id/relist`
(lender only, after the return, no open request) puts the listing back to
`active`. Rating now works on `returned` too. App: due date and returned date on
the exchange screen, return buttons for both sides, "List it again" for the
lender, deposit note, late hint in the rating card, due line on request cards,
late count on the profile.
Checked: 20 backend checks pass (handoff, mark, confirm, late flag, rating after
return, stranger blocked, overdue reminder, no repeat), plus 18 checks for
relist (borrower 403, relist before return 409, `listing_busy` 409, listing back
in the feed). TypeScript passes in `api` and `app`.
Fixed 11 Dec: the keyboard hid the description field; the back button showed a
stale "scan the code" screen after a handoff; the lender had no way to relist a
returned book.

Builds on Phase 2.

**Backend**
- Lend accept sets `due_at = now + lendDays` and `deposit_amount`.
- `POST /api/exchanges/:id/return` — lender confirms the book came back.
  Status `returned`, listing goes back to `active`.
- Reminder job: a Cloudflare cron trigger (`*/60 * * * * *` for dev, daily in
  prod) that makes notifications for due-soon (2 days), due today, and overdue.
- Overdue after 7 days: flag the borrower's profile; show "late return" in the
  rating prompt.

**App**
- Due date in the exchange card and in "My lends".
- Return flow: borrower marks "I returned it", lender confirms.
- Deposit note: money moves in person, the app only records the amount.

**Done when:** a book is lent, the reminder shows, and the return closes the
exchange.

Run the reminder job by hand in dev:
`curl 'http://127.0.0.1:8787/__scheduled?cron=0+9+*+*+*'`
(the dev server must start with `--test-scheduled`).

---

## Phase 4 — Pings: notifications and wishlists — DONE 12 Dec

Done: `api/src/notifications.ts` (list, unread count, mark one read, mark all
read) and `api/src/wishlist.ts` (list, save, delete, and `matchWishlists()`).
`POST /api/listings` now calls `matchWishlists()` after it saves the row, so a
new book tells the students whose saved search fits. App: `notifications.tsx`
(list, unread dot, mark all read, tap opens the exchange or the listing),
`wishlists.tsx` (saved searches with remove), an "Alerts" pill with the unread
number on the feed, "Ping me when this appears" on empty search results, and two
new links on the profile.
Checked: 21 backend checks pass (empty save refused, no double save, match on
words, no message to the owner, 403 on another student's message, mark one and
mark all, no message after the search is removed, free-only price cap).
TypeScript passes in `api` and `app`. Browser: saved a search from the empty
feed, listed a matching book, saw the badge go to 1, opened the alert, landed on
the listing, badge cleared.

**Push is not built.** Expo Go cannot receive remote push messages from SDK 53
on, so a push would never arrive in the app we test with. In-app alerts work
today. Push moves to Phase 6, with a real build.

**Senior demand alerts are not built.** The app does not record which courses a
student took, so "notify students who took that course last semester" has no
data to work from. It needs a course history table first.

**Backend**
- `api/src/notifications.ts` — list, mark read, unread count.
- Push through Expo Push API. Store `expo_push_token` on `users`.
- `api/src/wishlist.ts` — save a search (query, max price, branches, semesters).
  On new listing, match against wishlists and push "a book you wanted is up".
- Senior demand alerts: for a course code, count wishlist matches; when 3+
  students want it, notify students who took that course last semester.

**App**
- Notifications screen with unread badge.
- "Ping me when this appears" button on empty search results.
- Wishlist manager in profile.

**New packages:** `expo-notifications`, `expo-device`.

---

## Phase 4.5 — Security pass — DONE 12 Dec

**What changed**
- `api/migrations/0004_security.sql`: OTP `attempts` column and a `rate_events`
  table (one row per counted action, a limit is a COUNT over a time window).
- `api/src/security.ts`: `rateLimit()`, `clientIp()`, `harden` headers,
  `jsonLimit()`, `sniffImageType()`, `safeEqual()`, `cleanRateEvents()`.
- Login: 5 codes per email and 20 per IP per hour; 5 wrong tries lock the newest
  code; only HS256 tokens; a missing or short `JWT_SECRET` stops production; the
  login code shows on screen only in dev **and** only on a local host; the code
  hash now includes the server secret.
- Uploads: the file type is read from the bytes, uploads are capped at 60 per
  hour per student, and the body is size-checked before reading.
- Photos are served with the type from the file name and `nosniff`.
- `PATCH /api/listings/:id` now validates every field with zod.
- CORS: only the app's own web origins. Unknown `/api` paths answer 401 or 404,
  never a stack trace. JSON bodies over 64 KB are refused.
- Rate limits: 20 listings per hour, 30 requests per hour, 60 uploads per hour.

**Checks:** `node /tmp/bb-security-test.mjs` → 27 passed, 0 failed.

**Still open before launch:** an admin screen for reports, and an audit log.
Logout-everywhere, report and block are done in Phase 5.

---

## Phase 5 — Safety and small extras — DONE 12 Dec

Snap to list (the AI form fill) is parked. This phase builds the rest.

**What changed**
- `api/migrations/0005_safety.sql`: `users.token_version`,
  `listings.view_count`, `listing_views`, `reports`, `blocks`.
- `api/src/safety.ts`: report a listing or a student (one per reporter and
  target, 10 an hour), block and unblock, and `isBlocked()`.
- Block hides the other student both ways: in the feed, on one listing (`404`)
  and on a new request (`404`).
- `POST /api/me/logout-all` bumps `token_version`. Every older token now fails
  with `session_ended`. The token carries a `tv` claim and `requireAuth` checks
  it. This closes the first open gap from Phase 4.5.
- A listing counts one view per student (`listing_views`), not per page load.

**App**
- `app/src/app/safety.tsx` — blocked students, with unblock. Linked from the
  profile.
- Listing page: view count, Share, Report listing, Report student, Block this
  student (two taps, with undo).
- `app/src/components/report-sheet.tsx` — one sheet for both kinds of report.
- Profile: “Sign out on all devices”, with a hint about a friend's phone.

**Checks:** `/tmp/bb-safety-test.mjs` → 23 passed, 0 failed. TypeScript passes in
`api` and `app`. Browser: signed in, saw views, sent a report, blocked and
unblocked the seller, rotated the token and stayed signed in. Not checked on a
phone: the native Share sheet.

**Still open:** an admin screen to read the reports, and an audit log.

---

## Phase 5b — Snap to list (AI) — parked

**Backend**
- `POST /api/ai/prefill` — accepts one photo, sends it to a vision model with a
  fixed prompt, returns title, author, edition, course code, condition guess.
- Rate limit per user. Cache by image hash.

**App**
- Camera button on step 1 of create-listing. Photo → prefilled fields → student
  checks and edits. Never auto-publishes.

**Done when:** a photo of a textbook fills the form with a correct title and
author most of the time.

---

## Phase 6 — Launch — DEPLOYED 12 Dec, waiting on the Brevo key

Done so far: `api/wrangler.toml` has an `[env.production]` block (`rebound-api`,
D1 `rebound`, R2 `rebound-photos`, production vars, daily cron) that local dev
never touches. `wrangler deploy --dry-run --env production` passes. `app.json`
has the Android package and iOS bundle id `in.edu.snuchennai.rebound`. New
`app/eas.json` with a `preview` profile (APK) and a `production` profile. The
web export builds (`npx expo export --platform web`). `DEPLOY.md` has the exact
commands and a check after each one.

Blocked on: an email provider key, an Expo account.

Done 12 Dec: Cloudflare login. D1 `rebound` (APAC) made, tables 0001–0006
applied. KV namespace `PHOTOS` made. R2 asked for a card, so **photos now live
in KV**, not R2: 1 GB free, no card. `photos.ts` writes the bytes to KV and the
key to the new `photo_keys` table, so the listing check is one cheap SQL read.
`JWT_SECRET` set. API deployed: `https://rebound-api.guruprasadvbc.workers.dev`,
`/health` answers `{"ok":true}`. `app/eas.json` and `app/.env` point at it.
Still needed: `BREVO_API_KEY` and `EMAIL_FROM` (sender
`guruprasadb0503@gmail.com`) as secrets, then one real login mail.

Resend refused the free name `rebound.dpdns.org` ("free public domain"). The
user chose Brevo instead: 300 mails a day, and a free sending address is enough.
`api/src/auth.ts` now sends through Brevo when `BREVO_API_KEY` is set, and
through Resend otherwise. `api/src/env.ts` has the new key. Typecheck passes.
Local dev is unchanged: it still shows the code on screen.

1. **Deploy backend** to Cloudflare: `wrangler deploy`, D1 remote database,
   `JWT_SECRET` secret, `ENVIRONMENT=production`, Resend key and verified
   sending domain so real OTP emails go out.
2. **App config**: point `EXPO_PUBLIC_API_URL` at the deployed Worker URL.
   This ends the changing-IP problem.
3. **Build** with EAS: Android APK for testers, then Play Store internal track.
   iOS: PWA first (Expo web export), native later if wanted.
4. **Seed data**: 20–30 real listings from the first users, plus branch list
   check.
5. **Trust and safety**: reports and blocks work (Phase 5). Still needed: a
   small admin page to read the reports and mark them handled.
6. **Measure**: first-listing funnel, request accept rate, completed exchanges.

---

## Order and rough size

| Phase | Scope | Size |
|---|---|---|
| 0 | UI polish | ~1 session |
| 1 | Listings, detail, search, my listings | 2–3 sessions |
| 2 | Exchange loop + ratings | 2–3 sessions |
| 3 | Lending | 1–2 sessions |
| 4 | Notifications, wishlists | 1–2 sessions |
| 5 | Safety: reports, blocks, sign out everywhere | 1 session |
| 5b | Snap to list (parked) | 1 session |
| 6 | Launch | 1–2 sessions |

Phase 0 and 1 are needed before any real user can test the app. Phase 2 is the
core product. Phases 3–5 add depth. Phase 6 makes it real.

## Decisions to confirm

1. **Photo storage**: Cloudflare R2 (recommended, same account as the Worker) or
   keep photos as small base64 strings in D1 (no new service, but slow).
2. **Handoff**: QR only, or QR plus a fixed campus drop point list.
3. **Payments**: the app records the price. Money moves in person. No payment
   gateway in this plan. Say now if that should change.
