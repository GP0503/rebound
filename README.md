<div align="center">

<img src="docs/logo.png" alt="Rebound logo" width="140" />

# Rebound

**The campus book and notes exchange for SNU Chennai.**

Trade textbooks, lab manuals and notes with students you already sit next to.
Books come back. Nothing leaves campus.

[Website](https://rebound-8pf.pages.dev) · [Android APK](https://expo.dev/accounts/gp0503/projects/app/builds) · [How to deploy](DEPLOY.md) · [Privacy](PRIVACY.md)

</div>

---

## Why Rebound is different

Most book marketplaces are built for strangers in a city. Rebound is built for
one campus, and that changes everything.

| Other services | Rebound |
| --- | --- |
| Anyone can join with any email | Only a **college email** from a listed campus domain can sign in |
| Shipping, addresses, delivery tracking | **Hand off in person**, in the block or the library, in minutes |
| A cut of every sale | **No money moves in the app.** Students pay each other directly. No fee, no gateway |
| Buy or sell only | **Sell, lend or both.** Loans carry a due date and a deposit note |
| "Mark as sold" and hope | **Two-key handoff:** the seller shows a QR code, the buyer scans it. The deal closes only when both sides agree |
| No idea if a book is coming back | **Return flow:** borrower marks returned, lender confirms, late returns are flagged |
| Post a book, get lost in the feed | **Saved searches** send an alert the moment a matching book appears |
| Can you lend to this person? No idea | **Lending record** shows what came back on time, and what came back late |
| Want a book that nobody lists yet | **Wanted board:** ask for it, and a student who has it answers you |
| Past papers live in a group chat, or nowhere | **Course banks:** one bank per course code. Any student adds a paper, any student opens it |
| It is a shop | It is a **handshake** with a record |

Textbooks change every semester. A book that leaves one shelf has a next owner
two rows away. Rebound is built around that loop, not around a cart and checkout.

## A deal, end to end

```
List  →  Request  →  Accept  →  Meet  →  Scan (or type a code)  →  Rate
                                        ↓
                                   Sale: done  ·  Loan: due date, reminders, return
```

1. **List.** Add photos, course code, branch and semester, condition. Students on
   that branch and semester see it first.
2. **Request.** Choose *buy* or *lend*, add a note. Requests expire in 3 days.
3. **Accept.** The owner accepts. A live handoff code appears, valid for 10
   minutes.
4. **Meet.** The seller shows a QR code. The buyer scans it with the camera, or
   types the 6-character code if the camera will not focus.
5. **Close.** The deal is marked complete. A sale takes the listing out of the
   feed. A loan sets a due date and starts reminders.
6. **Rate.** Each side rates the other once. Late returns show on the profile.

## What is inside

**Students use it to**

- Find books and notes by branch, semester, category, price and search words
- List a book as *sell*, *lend* or both, and relist it after a loan comes back
- Save a search and get an alert when a matching book appears
- Post an ask on the **wanted board**. A student who has the book gets your ask
  and answers it with one tap
- Open a **course bank** for any course and add past papers or notes. A PDF or a
  photo, up to 10 MB. The course code keeps one bank per course, so “cs 201” and
  “CS-201” land in the same place
- Read the **lending record**: loans given and taken, on-time rate, days late,
  and every book that is out right now
- Track requests in and out, with due dates and overdue reminders
- Report a listing or a student, and block a student. A block hides both sides
- Sign out of every device at once
- Delete the account and its data

**Built with care**

- Email one-time code sign-in. No passwords to leak, no password reset flow
- Rate limits on logins, listings, requests, photo uploads and code attempts
- Photo files checked by their real bytes, not by file name, and capped at 3 MB
  each and 50 photos per student
- Photos shrink in the browser before upload, so phone data stays small
- Small admin dashboard for counts, email failures, reports and new students
- Every screen is one theme file, so the app looks the same everywhere

<div align="center">

| Feed | Handoff code | Requests | Alerts |
| --- | --- | --- | --- |
| <img src="docs/screenshots/01-feed.png" width="180" /> | <img src="docs/screenshots/02-handoff-qr.png" width="180" /> | <img src="docs/screenshots/03-requests.png" width="180" /> | <img src="docs/screenshots/04-wishlists.png" width="180" /> |

</div>

## How it is built

```
┌─────────────────────────┐        ┌──────────────────────────────┐
│  app/  (Expo)           │  HTTPS │  api/  (Cloudflare Worker)   │
│  Android · iOS · Web    │ ─────► │  Hono router, TypeScript     │
└─────────────────────────┘        │                              │
                                   │  D1 database (SQLite)        │
                                   │  KV storage (photos)         │
                                   │  Cron: due-date reminders    │
                                   └───────────┬──────────────────┘
                                               │
                                     Brevo (login codes by email)
```

| Layer | Choice | Why |
| --- | --- | --- |
| App | Expo SDK 58, React Native, expo-router, TypeScript | One codebase for Android, iOS and the browser |
| API | Cloudflare Workers + Hono | Runs close to the user, starts fast, free tier is enough for a campus |
| Data | Cloudflare D1 (SQLite) | Simple SQL, no server to patch |
| Photos | Cloudflare KV | No payment card needed, 1 GB free, one file to swap for R2 later |
| Email | Brevo | Login codes without buying a domain |
| Builds | EAS Build | Signed Android APK from the same code |

**Money:** none. Rebound records the agreed price and the deposit. Cash or UPI
moves between students in person. This keeps the product free, simple and clear
of payment rules.

## Project layout

```
rebound/
├── api/                    Cloudflare Worker (the backend)
│   ├── src/
│   │   ├── index.ts        Routes, CORS, static photo serving, cron handler
│   │   ├── auth.ts         Email code login, JWT, session checks
│   │   ├── listings.ts     Create, search, edit, pause, relist, delete
│   │   ├── exchanges.ts    Request, accept, handoff code, complete, rate, return
│   │   ├── photos.ts       Upload, size and type checks, KV writes
│   │   ├── wishlist.ts     Saved searches and matching
│   │   ├── wanted.ts       Wanted board: asks and answers
│   │   ├── banks.ts        Course banks: one bank per course code, PDF uploads
│   │   ├── record.ts       Lending record: loans, returns, on-time rate
│   │   ├── notifications.ts In-app alerts
│   │   ├── safety.ts       Reports, blocks, sign out everywhere
│   │   ├── reminders.ts    Daily due-date job
│   │   ├── admin.ts        Token-gated dashboard
│   │   ├── security.ts     Rate limits, body limits, headers, image sniffing
│   │   └── config.ts       Branches and semesters
│   └── migrations/         SQL, applied in order (0001 → 0011)
├── app/                    Expo app (phone and web)
│   ├── src/app/            Screens, file based routes
│   ├── src/components/     Shared UI
│   ├── src/lib/            API client, storage helpers
│   └── src/theme.ts        Colours, spacing, type scale
├── docs/                   Logo and screenshots
├── DEPLOY.md               Deploy steps, in order, with a check each time
└── PRIVACY.md              What is stored, for how long, and why
```

## Run it on your machine

You need Node 20 or newer, a Cloudflare account, and an Expo account for phone
builds.

**1. Backend**

```bash
cd api
npm install
npm run db:local                       # make the local SQLite tables
echo "JWT_SECRET=local-dev-secret-change-me" > .dev.vars
npm run dev                            # http://127.0.0.1:8787
```

In local mode the login code shows on the screen instead of going by email.
Check it: `curl http://127.0.0.1:8787/health` → `{"ok":true}`.

**2. App**

```bash
cd app
npm install
npx expo start                         # press w for web, a for Android
```

Set `EXPO_PUBLIC_API_URL` to your API address. On a real phone use the LAN
address of your computer, not `localhost`.

**3. Checks**

```bash
cd api && npm run check                # TypeScript
cd app && npx tsc --noEmit             # TypeScript
```

## Deploy

`DEPLOY.md` holds the full list: Cloudflare Worker, D1 database, KV bucket,
secrets, Pages website and the EAS Android build. Each step has a command and a
check. Read the safety notes at the end first.

Nothing secret lives in this repository. `JWT_SECRET`, the mail API key and the
admin token are set as Worker secrets and stay out of git.

## Campus domains

Sign-in is limited to email domains listed in `ALLOWED_EMAIL_DOMAINS`. Today
that is one campus. To add another campus, add its real domain to that list,
deploy, and the app accepts its students. The list is explicit on purpose: a
wide rule such as "any `.edu`" would let strangers in.

## Status

Live in production for SNU Chennai. The website, the API and the signed Android
APK are deployed and working. Development continues: search inside a course
bank, semester book bundles and a price guide are next.

Built by **Guruprasad Baskar**, B.Tech CSE (IoT), Shiv Nadar University Chennai.

Found a bug, or want Rebound on your campus? Open an issue or reach out on
LinkedIn.
