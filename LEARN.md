# Rebound — Learn How It Is Built

This guide explains the app from zero. Read it in order. Each part builds on the
part before it.

Last updated: 12 December 2026.

---

## 1. The big picture

Rebound has two halves.

| Half | Folder | What it does | Where it runs |
|---|---|---|---|
| App (the screen) | `app/` | Shows screens, takes taps, shows photos | Phone, or a browser |
| API (the brain) | `api/` | Saves data, checks rules, sends codes | A server (Cloudflare) |
| Database | `api/migrations/` | Keeps the rows (users, books, requests) | Cloudflare D1 |
| Photo store | Cloudflare KV | Keeps the image files | Cloudflare KV |

The app cannot keep data. The API cannot draw a screen. They talk over the
internet with small text messages called HTTP requests.

```
Phone app  ──HTTP──►  API (Worker)  ──SQL──►  D1 database
    │                      │
    │                      └──put/get──►  KV photo store
    └──shows photo from /photos/<id>.jpg
```

Open the app on two phones. Phone A sends a request to the API. The API writes a
row in D1. Phone B asks the API for that row. Phone B now sees the book.

---

## 2. Which framework did we use?

Not one framework. Two, for two different jobs. Both are built on **React**.

### The app half

| Tool | Version | What it is |
|---|---|---|
| **React** | 19.3 | The library that builds screens from small pieces called components |
| **React Native** | 0.88 | React, but the parts draw real phone buttons and text, not web HTML |
| **Expo** | SDK 58 | A box of tools around React Native: build, run, camera, photos, secure storage |
| **Expo Router** | 58 | Uses the file names in `app/src/app/` as the screen routes |
| **TypeScript** | 6.0 | JavaScript with types. Types catch mistakes before the app runs |
| **react-native-web** | 0.21 | Lets the same code run in a browser |
| **Reanimated** | 4.7 | Smooth movement: fades, slides, press scale |

So: **React + React Native + Expo**. The app is one code base. It runs on
Android, iOS and the web.

Expo Router uses the folder like this:

| File | Becomes the screen at |
|---|---|
| `app/src/app/index.tsx` | `/` — the feed |
| `app/src/app/sign-in.tsx` | `/sign-in` |
| `app/src/app/listing/[id].tsx` | `/listing/abc123` — one book |
| `app/src/app/exchange/[id].tsx` | `/exchange/xyz` — one request |

The `[id]` in the name means "this part of the address is a variable". The screen
reads it with `useLocalSearchParams()`.

### The server half

The server does **not** use React. React draws. The server only answers.

| Tool | Version | What it is |
|---|---|---|
| **Cloudflare Workers** | — | Runs our code on Cloudflare's network, close to the user |
| **Hono** | 4.6 | A small web framework. It maps a URL like `/api/listings` to a function |
| **D1** | — | A SQL database (SQLite) inside Cloudflare |
| **KV** | — | A simple key-value store. Holds the book photos. R2 is the S3-like store, but it needs a card, so we use KV |
| **Wrangler** | 4.x | The command tool that runs the API on your laptop and deploys it |
| **Zod** | 3.24 | Checks that the data sent to the API has the right shape |
| **jose** | 5.9 | Makes and checks the login token (JWT) |

Why Cloudflare? The API, database, photo store and cron jobs sit in one account
with a free tier. There is no separate server to keep running.

---

## 3. TypeScript, in one minute

You will see this everywhere:

```ts
type Listing = { id: string; title: string; price: number };
```

This says: a listing has an `id` and a `title` (text) and a `price` (number). If
you write `listing.title = 5`, the checker says no before the app runs.

The checker is `tsc --noEmit`. `--noEmit` means "check only, make no files". We
run it in both folders to prove the code is sound.

---

## 4. The folder map

```
Monetization/
├── PLAN.md                 Build plan and what is done
├── api/                    The server
│   ├── wrangler.toml       Names the Worker, D1 database and R2 bucket
│   ├── migrations/         SQL files that create and change tables
│   │   ├── 0001_init.sql
│   │   └── 0002_exchange_note.sql
│   └── src/
│       ├── index.ts        Entry point. Lists every route
│       ├── auth.ts         Login, OTP, JWT, profile
│       ├── listings.ts     Create, read, edit, delete books
│       ├── photos.ts       Upload a photo to R2
│       ├── exchanges.ts    Request, accept, QR, complete, rate
│       ├── notifications.ts Alerts: list, unread count, mark read
│       ├── wishlist.ts     Saved searches and the match on a new listing
│       ├── notify.ts       Writes one row in the notifications table
│       ├── reminders.ts    The daily due-date job
│       ├── config.ts       Branch list and semesters
│       ├── util.ts         Time, hash, sign token
│       └── env.ts          The names of the settings (Env type)
├── app/                    The phone app
│   ├── app.json            App name, icon, permissions, plugins
│   ├── .env                EXPO_PUBLIC_API_URL — where the API lives
│   └── src/
│       ├── app/            One file per screen (routes)
│       ├── components/     Small reused pieces: button, chip, card, pill...
│       ├── lib/
│       │   ├── api.ts      Every API call in one place
│       │   └── auth.tsx    Who is signed in, and the saved token
│       └── theme.ts        Colours, spacing, sizes in one place
└── LEARN.md                This file
```

### The name and the colours

The app is called **Rebound**: a used book gets a new cover, and a student gets a
new owner for the book. The name lives in `app/app.json` (`name`) and in the
header title in `app/src/app/_layout.tsx`. The backend keeps its old internal
names (`bookbridge-api`, the `bookbridge` database). Students never see them.

The colours are **Oxblood and Cream** (option 3 in the plan). All of them live in
`app/src/theme.ts`. Three matter:

| Name | Value | Used for |
|---|---|---|
| `wine` | `#5A1F2B` | Top bar, dark tiles, active chips, the splash screen |
| `gold` | `#B98A3E` | Main buttons, price tags, stars |
| `cream` | `#F4EDE1` | The paper background behind every screen |

Text on a `gold` button is `colors.text` (dark ink), not `wine`. Wine text on gold
is too weak to read on a small phone.

---

## 5. How a request travels: the feed

Follow one small example. The user opens the app.

1. `app/src/app/_layout.tsx` runs first. It wraps every screen in
   `AuthProvider`. That provider reads the saved token and asks `GET /api/me`
   who this is.
2. `index.tsx` (the feed) runs. It calls `api.listings({ category: 'academic' })`.
3. `app/src/lib/api.ts` builds a real request:

   ```
   GET http://<API_URL>/api/listings?category=academic
   Authorization: Bearer <token>
   ```
4. On the server, `api/src/index.ts` sees the path starts with `/api`. It runs
   `requireAuth` first. That reads the `Bearer` token, checks the signature with
   `jose`, and stores the user id.
5. The path goes to `listingRoutes`. The handler builds SQL:

   ```ts
   SELECT ... FROM listings WHERE status = 'active' AND category = ?
   ```
6. D1 returns rows. `serializeListing()` changes each snake_case row into the
   camelCase shape the app expects. For example `owner_id` becomes `owner.id`.
7. The API answers with JSON: `{ "listings": [ ... ] }`.
8. `api.ts` turns it into a `Listing[]`. `FlatList` draws one `ListingCard` per
   row.

This pattern repeats for every screen. Learn it once, you know all of them.

**Rule to remember:** the app trusts the API. The API trusts nothing.

---

## 6. The database

`api/migrations/0001_init.sql` makes seven tables. A migration is a SQL file that
runs once and changes the database shape.

| Table | Holds |
|---|---|
| `users` | One row per student: email, name, branch, semester, rating |
| `otp_codes` | One-time login codes (stored as a hash, never as plain text) |
| `listings` | Books and notes. Photos and branch lists are JSON text inside a column |
| `exchanges` | One request: who asked, for what, the status, the QR token |
| `ratings` | Stars and a comment. One rating per person per exchange |
| `wishlists` | Saved searches (Phase 4) |
| `notifications` | Messages for a user (Phase 4) |

SQL basics you need to read the code:

```sql
SELECT * FROM users WHERE id = ?          -- read
INSERT INTO users (id, email) VALUES (?, ?) -- add
UPDATE users SET name = ? WHERE id = ?    -- change
```

The `?` marks are filled by `.bind(...)`. This stops SQL injection: a user cannot
type SQL into a text box and run it. Always use `?`, never join strings.

Time is stored as a whole number of **seconds** since 1970 (`now()` in
`util.ts`). It is easy to compare and to add (`t + 600` is ten minutes).

Money is a whole number of rupees. There are no paise in this app.

---

## 7. Login, step by step

We do not use passwords. We send a 6-digit code. This is an **OTP**, a
one-time password.

1. The app sends `POST /auth/request-otp` with the email.
2. The API checks the email ends in `@snuchennai.edu.in` (`ALLOWED_EMAIL_DOMAINS`).
3. The API makes a random code. It saves a **hash** of the code, not the code.
   A hash is a one-way scramble: you can check a code, but you cannot read it
   from the database.
4. In production, the code goes out by email through Resend. In development, the
   API sends the code back in the answer as `devOtp`, and the screen shows it.
   This is why you can test without email.
5. The app sends `POST /auth/verify-otp` with email and code. The API hashes the
   code, looks for a matching row that is not used and not expired, then marks it
   used.
6. The API finds or makes the user row, then signs a **JWT**. A JWT is a signed
   note that says "this is user X". It lasts 30 days.
7. The app saves the token. On the web it uses `localStorage`. On a phone it uses
   `expo-secure-store`, which is encrypted by the phone.
8. Every later call adds `Authorization: Bearer <token>`. The API checks the
   signature. No valid token, no data. The answer is `401 unauthorized`.

Why a hash for the code? If someone reads the database, they still cannot log in
as another student.

Why a JWT? The server keeps no session table. The signature proves the token is
ours. This is cheap and works well on many servers.

---

## 8. Listing a book, with photos

Photos do not go into the database. Files are big. The database gets the URL.

1. The user picks images with `expo-image-picker`.
2. `api.uploadPhoto(uri)` sends each file as form data to `POST /api/photos`.
3. `api/src/photos.ts` checks two things: the type is JPEG, PNG or WebP, and the
   size is 3 MB or less. Then it makes a key like
   `photos/9f3c...-....jpg` and writes the file to R2.
4. It answers `{ url: "http://.../photos/9f3c....jpg" }`.
5. The create screen puts those URLs in the `photos` array. Then it sends
   `POST /api/listings`.
6. `listingRoutes.post('/')` checks the body with Zod (`createSchema`). Bad data
   gets `400 invalid_listing`. Then it keeps the currently signed-in user as the
   owner. A user cannot make a listing for someone else.
7. `photosAreOurs()` then runs. It checks each URL has the shape
   `/photos/<uuid>.<ext>`, and asks R2 `head()` if that file really exists. This
   stops a user from pasting a link to any image on the internet, or a link that
   points at a tracking image.
8. The row is saved. The feed shows it.

Photos are served by `GET /photos/:file` in `index.ts`. That route is public, so
images load fast. The name has a random UUID, so it is hard to guess.

---

## 9. The core flow: request, QR, rate

This is the reason the app exists. Two students meet in person. The app records
the deal and gives a proof of handoff.

```
Requester            Owner
   |                   |
   |-- request  ------>|     status: requested
   |                   |
   |<---- accept ------|     status: accepted, QR token made (10 min)
   |                   |
   |  shows QR code    |
   |                   |
   |<---- scan --------|     owner sends the token to /complete
   |                   |     status: completed
   |<---- rate ------->|     stars both ways
```

Rules, and where they live (`api/src/exchanges.ts`):

- **Own listing:** `POST /` rejects it with `own_listing`.
- **One open request per listing per user:** `already_requested`.
- **Only two people:** every handler uses `loadForAction()`. If you are neither
  the owner nor the requester, you get `403 forbidden`.
- **Who shows the QR:** the requester (`initiator`). The owner scans. The token
  is hidden in `serialize()` unless you are the initiator. So the owner cannot
  copy the code and finish the deal alone.
- **No reuse:** `complete` clears `qr_token`. A second use gets `invalid_code`.
- **No late scan:** after 10 minutes the token is dead. Either side can ask for a
  new one (`accept` again, or `refresh` for the requester).
- **Effect on the listing:** a sale sets it to `completed`. A loan sets it to
  `paused`, because the book must come back. The return puts it back to `active`.
- **Ratings:** one rating per side per exchange (`UNIQUE (exchange_id, rater_id)`).
  After a rating, the API recomputes `users.rating_avg` and `rating_count` from
  the `ratings` table. We recompute instead of adding, so the number can never
  drift.

On the app side, `app/src/app/exchange/[id].tsx` shows a different set of buttons
for each `status` and each `role`. The QR is drawn with `react-native-qrcode-svg`.
The scan screen uses `expo-camera` on a phone. On the web it shows a manual
"type the code" box, because a browser has no reliable camera scan.

### Lending: how a book comes back

A loan has one more step than a sale. `accept` also saves two numbers:
`due_at` (now plus the listing's `lend_days`) and `deposit_amount`. The deposit
is only recorded. The money still moves in person.

```
accept ------> completed ----> returned ----> listing active
            due_at set    borrower marks   lender taps
                          lender confirms  "List it again"
```

- `POST /api/exchanges/:id/return-mark` — borrower only. It stamps
  `return_marked_at` and tells the owner. It cannot run twice.
- `POST /api/exchanges/:id/return` — lender only. It sets the exchange to
  `returned` and keeps the listing `paused`. The lender then chooses what
  happens next. If the book came back more than 7 days after `due_at`, the
  borrower's `users.late_returns` goes up by one.
- `POST /api/exchanges/:id/relist` — lender only, and only when the exchange is
  `returned`. It sets the listing back to `active`. It returns `403` for the
  borrower, `409 book_not_back` before the return, and `409 listing_busy` when
  another request is already open on the listing. `PATCH /api/listings/:id`
  uses the same `listing_busy` check, so no route can put a book that is out on
  loan back in the feed. The app shows the button only to the lender.
- `serialize()` computes `lateReturn` from `returned_at > due_at`. The rating
  card says "This book came back N days late". We do not store the flag, because
  two dates already tell the story.

**The reminder job.** `api/src/reminders.ts` has one function,
`sendDueReminders()`. It looks for three groups: due in under 2 days, due today,
and past due. For each row it writes a row in `notifications` and stamps
`reminded_soon_at`, `reminded_today_at` or `reminded_overdue_at`. The stamp is
why the same reminder never goes out twice.

`api/src/index.ts` now exports an object with `fetch` and `scheduled`. Cloudflare
runs `scheduled` when the cron in `wrangler.toml` fires (`0 9 * * *`, once a day).
Locally, cron does not fire by itself, so start the API with `--test-scheduled`
and call it by hand:

```bash
curl 'http://127.0.0.1:8787/__scheduled?cron=0+9+*+*+*'
```

---

## 10. Alerts and saved searches (Phase 4)

Two features, one idea: the app tells you when something you care about happens.

**Alerts.** Every event already writes a row in `notifications`
(`api/src/notify.ts`). Phase 4 adds the routes that read them, in
`api/src/notifications.ts`:

| Route | What it does |
|---|---|
| `GET /api/notifications` | My last 100 messages, newest first, plus the unread number |
| `GET /api/notifications/unread` | Only the unread number. The badge calls this |
| `POST /api/notifications/:id/read` | Mark one read. Only the owner can |
| `POST /api/notifications/read-all` | Mark all of mine read |

The feed shows a small "Alerts" pill with the unread number
(`app/src/app/index.tsx`). It reads the number each time the feed comes back on
screen. The list is `app/src/app/notifications.tsx`. A tap marks the message
read and opens the exchange or the listing named in `data`.

**Saved searches.** A student can save a search and get a message when a book
that fits is listed. The `wishlists` table already existed. `api/src/wishlist.ts`
adds the routes and one function, `matchWishlists()`.

1. The student searches the feed. Nothing matches. The empty state shows
   "Ping me when this appears".
2. The app sends `POST /api/wishlists` with the words, the price cap, the branch
   and the semester.
3. A student lists a book. `POST /api/listings` saves the row, then calls
   `matchWishlists()`.
4. That function reads the saved searches of other students and checks four
   things: the words appear in the title, author or course code; the price is
   under the cap; the branch matches; the semester matches.
5. Each match writes one message. A person with two matching searches still gets
   one message, because a `Set` keeps the user ids.

A failed message must never lose a listing, so the call sits in a `try` block
and the error is ignored on purpose.

**Why no push yet.** Push needs `expo-notifications` and a token from the phone.
Expo Go cannot receive remote push messages from SDK 53 on. The message would
never arrive in the app you test with. In-app alerts work today. Push belongs to
Phase 6, with a real build.

---

## 11. How the two halves stay in step

The app knows the API's shape in one place: `app/src/lib/api.ts`. It has:

- `BASE` — the API address, from `EXPO_PUBLIC_API_URL`.
- `req()` — one helper that adds headers, sends JSON and turns a bad answer into
  an `ApiError` with a code like `bad_code`.
- Types: `Listing`, `Exchange`, `SessionUser`.
- `errorText()` — turns a code into words a student can read.

When the API changes a field, you change this file first. TypeScript then shows
you every screen that must change too. That is the main value of types.

---

## 12. Running it on your laptop

Use two terminals. Start the API first.

```bash
# Terminal 1 — the API on port 8787
cd api
npx wrangler dev --port 8787 --ip 0.0.0.0

# Terminal 2 — the app on port 8081
cd app
npx expo start --port 8081 --web
```

Then open `http://127.0.0.1:8081`. To use a phone, open Expo Go and scan the QR
in terminal 2. The phone must reach your laptop, so `app/.env` holds your
computer's LAN address, not `localhost`:

```
EXPO_PUBLIC_API_URL=http://192.168.x.x:8787
```

Checks before you call a change done:

```bash
cd api && npx tsc --noEmit     # server types
cd app && npx tsc --noEmit     # app types
curl http://127.0.0.1:8787/health
```

`.env` values that start with `EXPO_PUBLIC_` are baked into the app. They are not
secret. Never put a secret key in the app folder.

---

## 13. Where the code is not finished

`PLAN.md` has the full list. Short version:

- **Push messages** — in-app alerts work. Remote push needs a real build, not
  Expo Go. It moves to Phase 6.
- **Senior demand alerts** — needs a record of which courses each student took.
  The app does not keep that yet.
- **Snap to list** — photo to form fill with a vision model. Skipped for now.
- **Phase 6** — deploy to Cloudflare, build an APK, real OTP email, push.

---

## 14. Read the code in this order

1. `api/migrations/0001_init.sql` — the data.
2. `api/src/index.ts` — 40 lines. Shows every route.
3. `api/src/auth.ts` — login.
4. `app/src/lib/api.ts` — how the app talks.
5. `app/src/app/index.tsx` — a full screen: load, filter, draw, handle error.
6. `api/src/listings.ts` — checks and SQL.
7. `api/src/exchanges.ts` — state changes and rules.
8. `app/src/app/exchange/[id].tsx` — a screen with many states.

---

## 15. Words you will meet

| Word | Simple meaning |
|---|---|
| Component | A function that returns part of a screen |
| Props | Values you pass into a component |
| State (`useState`) | Data a screen remembers and can change |
| Hook | A function starting with `use` that adds a feature to a component |
| Route | A URL path that maps to a screen or a handler |
| Endpoint | One API path, for example `POST /api/exchanges` |
| JSON | Text format for data: `{ "id": "abc", "stars": 4 }` |
| Response code | `200` ok, `201` made, `400` bad input, `401` not signed in, `403` not allowed, `404` missing, `429` too many tries |
| Migration | A SQL file that changes the database |
| Binding | A name in `wrangler.toml` that gives code access to D1 or R2 (`DB`, `PHOTOS`) |
| Secret | A setting kept outside the code, like `JWT_SECRET` |
| Debounce | Wait a moment before acting, so typing does not fire a call per key |
| Soft delete | Mark a row `deleted` instead of removing it |

---

## 16. Security: what protects the app

Security is not one feature. It is a set of small rules, each in one place. All
of them are in the API, because the app can be copied but the API cannot.

| Rule | Where | What it stops |
|---|---|---|
| Every `/api` call needs a valid token | `requireAuth` in `auth.ts` | Strangers reading or changing data |
| Token is signed and checked with `HS256` only | `util.ts` | A forged token with `alg: none` |
| No `JWT_SECRET` in production = the API stops | `secret()` in `util.ts` | Tokens that anyone could sign |
| A code allows 5 wrong tries, then locks | `verify-otp` in `auth.ts` | Guessing a 6-digit code |
| 5 codes per email and 20 per IP per hour | `request-otp` in `auth.ts` | Mail floods and spam accounts |
| The code is shown on screen only on your own machine | `isLocalHost()` in `auth.ts` | A deployed app leaking login codes |
| The code is stored as a hash that uses the server secret | `otpHash()` in `auth.ts` | Reading codes from a leaked table |
| Photo type is read from the bytes, not the file name | `sniffImageType()` in `security.ts` | HTML or scripts uploaded as a photo |
| Photos are served with `nosniff` and a type from the name | `index.ts` | The browser running a file as a page |
| JSON body over 64 KB is refused | `jsonLimit()` in `security.ts` | Memory and CPU waste |
| Counted actions: uploads, listings, requests | `rateLimit()` in `security.ts` | One person spamming the app |
| CORS allows only the app's own web origin | `index.ts` | Another site calling the API for you |
| No stack trace leaves the API | `app.onError` in `index.ts` | Learning the inside of the server |
| Photo URLs must point at our own storage | `photosAreOurs()` in `listings.ts` | Linking an outside or tracking image |
| Only the owner can change a listing | `PATCH /api/listings/:id` | Editing someone else's book |
| Only the two people in a deal can read it | `GET /api/exchanges/:id` | Reading other students' deals |
| The QR code is random and dies in 10 minutes | `accept` in `exchanges.ts` | Reusing an old handoff code |

`/tmp/bb-security-test.mjs` runs 27 checks against these rules. Run it after any
change to the API:

```
node /tmp/bb-security-test.mjs
```

It prints one line per check and a final count.

### What is not done yet

- No email verification beyond the college domain.
- Photos are public to anyone who has the URL. The link is random, but it is not
  a secret.
- No audit log of who changed what. Reports wait in a table; there is no admin
  screen yet.

---

## 17. Safety: reports, blocks, sign out everywhere

Three small features keep the app safe for students. Each one is a route plus a
button.

| Feature | Route | What happens |
|---|---|---|
| Report a listing or a student | `POST /api/reports` | One row per reporter and target. A second report gets `409 already_reported`. |
| Block a student | `POST /api/blocks/:userId` | A row in `blocks`. Listings and requests between you two stop showing, in both directions. |
| Sign out everywhere | `POST /api/me/logout-all` | `users.token_version` goes up by one. Every old token fails with `session_ended`. |

A block is checked in three places: the feed (`listings.ts`), one listing
(`GET /api/listings/:id` answers `404`), and a new request (`exchanges.ts`
answers `404`). The blocked student is not told.

The token now carries a version number (`tv`). `requireAuth` compares it with
the row in `users`. When the two differ, the token is dead. That is the whole
idea behind "sign out everywhere".

`api/migrations/0005_safety.sql` adds the two tables and the two columns. Views
are counted in `listing_views`, one row per student per listing, so a refresh
does not count again.

`/tmp/bb-safety-test.mjs` runs 23 checks against these routes.

---

## 18. Small exercises

Do these to learn faster. Each one is small.

1. Change `colors.gold` in `app/src/theme.ts`. Watch every screen change. This
   shows why one theme file matters.
2. Add `sort=price_asc` to the feed call in `api.ts` and see the order change.
   Then find where `sort` is read in `listings.ts`.
3. Add a `console.log` in `serializeListing()` and watch it print in terminal 1
   when the feed loads. That is the server side of one call.
4. Stop the API. Pull to refresh in the app. Read the error. Now find the line in
   `index.tsx` that sets it.
5. Read `POST /api/exchanges/:id/complete`. Write on paper the four checks it
   does before it marks the deal done.
6. Open `api/src/safety.ts`. Find the two places that stop a block from working
   on the block owner. Then find the line in `listings.ts` that hides a blocked
   student from the feed.
7. Sign in, then open `app/src/app/safety.tsx`. Block a student from a listing
   page. Watch the list change. Unblock. Watch it empty.
