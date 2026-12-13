Some projects teach you a language. This one taught me how to ship.

I built **Rebound** — a book and notes exchange for students at Shiv Nadar University
Chennai. It is not a prototype or a demo. It is fully deployed and fully working: a live
website, a running backend, a database and a signed Android app. It is one of the biggest
projects I have built so far.

The problem is small and real. Every semester, textbooks, lab manuals and notes change
hands. Most of it happens in WhatsApp groups, where a message scrolls away in an hour.

**How Rebound is different from the marketplaces you have seen:**

→ **Campus only.** You sign in with a college email address. Strangers stay out. It runs
for SNU Chennai today, and other campuses can be added with their real domains.

→ **No money in the app.** Students agree on a price and pay in person. No fees, no payment
gateway, no middleman. The app records the deal, not the cash.

→ **Small deals, real handoffs.** A QR code closes the deal. Scan it, or type the six
character code if the camera will not focus.

→ **Lending is a first class feature.** Due dates, deposit notes, reminders and late return
marks are built in, not added later.

→ **Alerts, not endless scrolling.** Save a search, and get a message when a matching book
appears.

**How it is built:** React Native with Expo, so one codebase serves Android, iOS and the
web. A backend on Cloudflare Workers with Hono and a D1 database. Photos on Cloudflare KV.
Login codes by email, so there is no password to leak. Rate limits on every action, and a
small admin dashboard to keep the campus safe.

**What I learned:** an app is 20 percent features and 80 percent edge cases — an expired
code, a photo that is too large, a book that comes back late. Shipping early and testing
with real people found more problems than any plan did.

I am still building. Next on the list: campus handoff spots, semester book bundles and a
fair price guide.

If you build for students, work on campus products, or just like talking about shipping
side projects, I would love to connect.

Try Rebound: https://rebound-8pf.pages.dev

#BuildInPublic #ReactNative #Cloudflare #StudentDeveloper #ShivNadarUniversity #EdTech
