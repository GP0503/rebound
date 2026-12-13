# Rebound — launch steps (Phase 6)

This file lists every step in order. Each step has the exact command and a check.
If a check fails, stop and fix it before the next step.

Two things only you can do: log in to your accounts. Everything else I can run
after you log in.

---

## Live addresses (13 Dec)

| What | Address |
|---|---|
| Website (students) | https://rebound-8pf.pages.dev |
| API | https://rebound-api.guruprasadvbc.workers.dev |
| Admin page (you only) | https://rebound-api.guruprasadvbc.workers.dev/admin |

The admin page asks for the token you set with
`wrangler secret put ADMIN_TOKEN --env production`. Paste it, then you see the
counts, the email log, the reports and the new students.

The website is a Cloudflare Pages project named `rebound`. To publish a new
build:

```bash
cd app && npx expo export --platform web
cd ../api && ./node_modules/.bin/wrangler pages deploy ../app/dist --project-name rebound --branch main
```

The site may call the API only if its address is in `APP_ORIGINS` in
`api/wrangler.toml`. Add a new address there, then run
`wrangler deploy --env production`.

### Email sender rule

`EMAIL_FROM` must be a verified sender in Brevo. Brevo answers "accepted" and
rejects the message a moment later if the sender is not valid, so the site can
say "Code sent" and no mail arrives. The admin **Email** card shows the reason
for each failure.

---

## What you need first

| Thing | Why | Free? |
|---|---|---|
| Cloudflare account | Runs the API, the database and the photos | Yes |
| Resend account and one sending domain | Sends the login code by email | Yes, 100 mails a day |
| Expo account | Builds the Android APK | Yes |

**About the email domain.** Login codes go out from a domain you control. The
college domain `snuchennai.edu.in` works only if the college lets you change its
DNS records. Without a verified domain Resend sends only to your own email
address, so no student can sign in.

### Resend blocks free names

Resend said: *"We don't allow free public domains. Please use a domain you
own instead."* A name like `rebound.dpdns.org` cannot be used for sending with
Resend.

### Option A — Brevo (chosen, no domain needed)

Brevo gives 300 mails a day free and takes a free sending address.

1. Sign up at `brevo.com`. No card.
2. **Senders** → add your own email address. Brevo sends a code to that address.
   Enter the code. Now the address is a verified sender.
3. **SMTP & API** → **API Keys** → create a key. Copy it. This is
   `BREVO_API_KEY`. Do not paste it in the chat.
4. `EMAIL_FROM` is the verified address, written like
   `Rebound <you@yourmail.com>`.
5. The API sends through Brevo when `BREVO_API_KEY` is set. It uses Resend
   otherwise.

When the sending domain is not authenticated, Brevo changes the domain part of
the sender to `<account>.brevosend.com`. Gmail shows that instead of your
address. This is normal on the free plan and it still reaches the inbox. A real
domain removes it.

Brevo reviews new accounts. Sending may pause until they approve you. Check the
Brevo dashboard if a mail does not arrive.

### Option B — buy a real domain (better long term)

Prices for one year, no markup with Cloudflare:

| Name | Cloudflare | Note |
|---|---|---|
| `.com` | about $11 (₹1,050) | The safest choice |
| `.xyz` | about $13.50 | Cheap, but some filters dislike it |
| `.club` | about $15.20 | Fits the club |

Cloudflare needs a card. Indian sellers like Hostinger and GoDaddy take UPI and
have a cheap first year, but the renewal costs more. Compare the **renewal**
price, not the first-year price.

After you buy it, add it in Resend, put the DNS records at your registrar, and
wait for "verified". Then the free name is no longer needed.

### A free domain, step by step (not usable for email)

1. Go to `dash.domain.digitalplat.org` and make an account. It is free and asks
   for no card.
2. Verify the account with GitHub. The free slot needs this. Click **Verify
   account** in the box that says so.
3. Register a name, for example `rebound.dpdns.org`. Use your one free slot.
4. For **Delegation mode** choose **DigitalPlat DNS**. It makes the zone for you
   and no other account is needed.
5. Open DNS records in the same dashboard. This is where the Resend records go.
6. Add the domain in Resend. It shows one MX record, one SPF TXT record and one
   DKIM record. Add each one exactly as shown. Wait for Resend to say verified.

If DigitalPlat DNS refuses a record, do this instead: add the name to Cloudflare
as a site (`dpdns.org` is on the Public Suffix List, so Cloudflare accepts
`rebound.dpdns.org`), copy Cloudflare's two nameservers into DigitalPlat, and
put the Resend records in Cloudflare.

Renew the free name once a year. It has no uptime promise. If the club grows,
buy a real domain: `rebound.club` costs about ₹800 a year and removes this risk.

---

## Step 1 — Log in to Cloudflare

```bash
cd api
npx wrangler login
```

**Check:** `npx wrangler whoami` shows your email. It says "not authenticated"
today.

---

## Step 2 — Make the database and the photo bucket (one time)

```bash
cd api
npx wrangler d1 create rebound
npx wrangler kv namespace create PHOTOS
npx wrangler kv namespace create PHOTOS --preview
```

The first command prints a `database_id`. Copy it into `api/wrangler.toml`, in
the `[env.production]` block, in place of `FILL_AFTER_D1_CREATE`. The other two
print a namespace `id` and a `preview_id`. Copy both into the `[[kv_namespaces]]`
blocks.

Photos live in KV, not R2. R2 asks for a card to switch on. KV is free, needs no
card, and holds 1 GB — about 5,000 photos at 200 KB. If the club outgrows it,
move the photos to R2 later; the code touches the bucket in one file.

**Check:** `npx wrangler d1 list` shows `rebound`.

---

## Step 3 — Make the tables in the online database

```bash
cd api
npx wrangler d1 migrations apply rebound --remote --env production
```

**Check:** the command lists 0001 to 0005 and ends with `Migrations applied`.

---

## Step 4 — Add the secrets

Three values, kept out of every file.

```bash
cd api
openssl rand -base64 48
```

Copy the long line it prints. That is your `JWT_SECRET`.

```bash
npx wrangler secret put JWT_SECRET --env production
npx wrangler secret put BREVO_API_KEY --env production
npx wrangler secret put EMAIL_FROM --env production
```

- `BREVO_API_KEY` comes from Brevo, under SMTP & API → API Keys.

No terminal? Same result in the browser: open the Cloudflare dashboard →
**Workers & Pages** → `rebound-api` → **Settings** → **Variables and Secrets** →
**Add** → type **Secret** → put the name and the value → **Save**. Do this once
per secret. A secret stays after the next deploy.
- `EMAIL_FROM` looks like `Rebound <you@yourmail.com>`, with the address you
  verified in Brevo.
- If you use Resend instead, put `RESEND_API_KEY` in place of `BREVO_API_KEY`.

**Check:** `npx wrangler secret list --env production` shows the three names.

---

## Step 5 — Deploy the API

```bash
cd api
npx wrangler deploy --env production
```

The command prints the address. This launch uses
`https://rebound-api.guruprasadvbc.workers.dev`.

**Check:**

```bash
curl https://rebound-api.guruprasadvbc.workers.dev/health
```

It must answer `{"ok":true}`. Then ask for a login code with a real college
email and confirm the email arrives.

---

## Step 6 — Point the app at the new API

`app/eas.json` and `app/.env` already hold
`https://rebound-api.guruprasadvbc.workers.dev`. If the worker address ever
changes, put the new one in both files: two copies in `eas.json`, one in `.env`.

If you ship the web version, put its address in `APP_ORIGINS` in
`api/wrangler.toml` and deploy again. The phone app needs nothing here.

**Check:** restart Expo. Sign in on the web. The code arrives by email, not on
the screen. That is correct in production.

---

## Step 7 — Build the Android APK

```bash
cd app
npm install -g eas-cli
eas login
eas init
eas build -p android --profile preview
```

`preview` makes an APK you can send to testers. `production` makes the Play
Store file.

**Check:** the build page gives a download link. Install the APK on a phone and
sign in with a college email.

---

## Step 8 — Seed and hand over

1. Ask 5–10 students to list one book each. Twenty listings make the feed look
   alive on day one.
2. Send the APK to the first testers with the college WhatsApp group.
3. Watch the first week: how many students list, how many requests get an
   answer, how many handoffs finish.

---

## Safety notes

- **Do not** run `wrangler deploy` without `--env production`. That would push
  the development settings to the live API.
- The dev code on screen stays off in production. `auth.ts` checks both the
  environment name and the host.
- Photos are public to anyone with the link. The link is random, but it is not a
  secret.
- Before real users: decide who reads `/api/reports`. The rows exist. There is
  no admin screen yet.
