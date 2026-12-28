# Kakrat — how the site is run (operations notes)

Living record of the services, accounts and decisions around kakrat.com that
aren't obvious from the code. **Read this before changing anything to do with
subscribers, comments, notifications, Google, Cloudflare or publishing.**
Update it whenever one of these changes.

Last updated: 23 Dec 2026.

## Accounts

Everything for the site lives under **kakratkosh@gmail.com** (Google account,
Cloudflare account, Search Console, Apps Script, Google Sheet), except:

- GitHub repo: `kakrat-bio/Website` (public). Merging to `main` deploys.
- Brevo (sends all of kakrat.com's email): signed up with the kakratkosh Google
  account. Buttondown (username `kakrat`) was the newsletter service until Dec
  2026 and is no longer used.

In the Claude browser several Google accounts are signed in; kakratkosh is
usually `/u/2/` (e.g. `script.google.com/u/2/…`, `mail.google.com/mail/u/2/`).
saleskoshkey@gmail.com is a different (KoshKey) account; don't use it for Kakrat.

## Owner's working rules

- "Go ahead" from the owner means: make the change **live** (push, open PR,
  merge), not stop at a preview. Merging still needs his explicit go-ahead in
  the chat.
- Write in his voice; avoid text that "sounds like Claude".
- Don't say on the site that Kakrat is a Gujarati word; readers find that in
  the Kakrat essay itself.

## Hosting and deploys

- Cloudflare Pages project **`kakrat`** (account kakratkosh). Build
  `npm run build`, output `out`, production branch `main`.
- Secrets in Pages → Settings → Variables and secrets (values never in git):
  `GITHUB_TOKEN`, `PUBLISH_SECRET` (publish tool), `COMMENTS_WEBHOOK_TOKEN`
  (comment alerts, see below). The Brevo key isn't here (see Newsletter). D1 binding `COMMENTS_DB` → `kakrat-comments`.
- Cloudflare Web Analytics is on (cookie-free).

## Newsletter

Our own system since Dec 2026, because Buttondown's free plan stops at 100
subscribers. **D1 is the list, Brevo is the postman.** Code:
`functions/api/newsletter`, page `kakrat.com/admin/newsletter`.

**Who it comes from.** Newsletters, tests and confirmations: Kakrat
<hello@news.kakrat.com>; replies go to mail@kakrat.com, because news.kakrat.com
can't receive mail. The branch keeps spam reports away from mail@kakrat.com (the
owner's choice, Dec 2026). In Brevo both the domain news.kakrat.com and the
sender hello@news.kakrat.com must be listed as verified (Settings → Senders,
domains, IPs): campaigns from an unlisted sender are refused with "Sender is
invalid / inactive", though single test emails still go. In Cloudflare DNS it
needs three records, none of them proxied: TXT `news` (the Brevo code) and the
CNAMEs `brevo1._domainkey.news` and `brevo2._domainkey.news`. kakrat.com's own
DMARC record (policy `quarantine`) covers it. Never delete these.

**Why Brevo.** Kakrat already had the account, and it already sends the editors'
mail from mail@kakrat.com, signed as kakrat.com.
Newsletters must go out as Brevo *campaigns*; its rules keep the transactional
API for things like confirmations. Free plan (Dec 2026): 300 emails a day for
**everything**, including replies from mail@kakrat.com, with a small "Sent with
Brevo" mark. Paid Starter from $9 a month removes the daily limit (5,000 emails
a month, 500 contacts; about $17 for 10,000 and 1,500). Buying it is the owner's
decision; after that raise `NEWSLETTER_DAILY_MAX` in Cloudflare.

**Joining.** Sign-up box or the pitch form's optional box → `/api/newsletter`
stores the address as `pending` and emails a link → the link opens
`/newsletter/confirm`, which confirms → only then is the address (nothing else)
copied to Brevo. Mistyped domains (gmil.com) are caught in the form. A reader
gets at most 4 confirmation emails, 10 minutes apart. The browser also sends a
copy to the sheet's **Sign-ups** tab; that is a log of who *asked*, never a
mailing list. A pitch is not consent: applicants join only by ticking the box.

**Leaving.** Every newsletter has an unsubscribe link and the one-click header,
both handled by Brevo, which stops emailing that person at once. Brevo then
tells `/api/newsletter/webhook`, which marks them `unsubscribed`, `bounced` or
`complained` in D1. Nothing brings them back except confirming again themselves.
To remove someone who writes in, use "Take someone off the list".

**Sending** (`/admin/newsletter`; same password, asked for once per browser every
30 days): write, save, send a test (required after every change), then send. It
goes to confirmed readers only and nobody can get the same issue twice. At most
240 a day (60 are left for confirmations and editors' mail); a longer list goes
in parts, one press a day. If the last part drew too many bounces or spam
reports the page warns before sending more. Brevo takes some seconds to fill the
list it sends to, so pressing send can take up to a minute; the site waits until
everyone is in before the campaign goes. If Brevo doesn't answer clearly, press
"Check with Brevo" and never resend by hand.

**How it looks.** Like a letter, not a catalogue (the owner's wish, Dec 2026, after
a test with a picture card landed in Gmail's Promotions tab): "Hello,", the
opening, each article as a text link with its summary, an optional closing line,
"The Kakratians", then two small links, "Earlier on Kakrat": the two pieces
published before the first article ticked, unless others are chosen. The crow is
the only picture. No buttons, no social links and no reading time (the owner's
wish; the website shows it, counting only the story: `src/lib/content/reading-time.ts`). Gmail chooses the tab for each
reader, partly from what that reader does, so nobody can promise Primary; never
hide text or drop the unsubscribe headers to try. Readers who move an issue to
Primary, or reply, help most.

Both the newsletter and the confirmation email open with the crow, loaded from
`/brand/kakrat-mark-132.png`; emails already sent keep loading it, so that file
has to stay. The round picture a mail app shows *beside* the sender is not part
of the email: each mail app decides it.

**Staying out of spam.** No setup can promise the inbox. What we keep to:
confirmed readers only; never import the sheet or a bought list; one From address
(hello@news.kakrat.com); a steady rhythm, no sudden jumps in volume; spam reports under
0.1% (Gmail acts at 0.3%); don't mail people who never confirmed. Gmail's
Postmaster Tools can show the domain's standing if volume grows.

**Setting it up (once).** 1. On `/admin/newsletter`, "Connect Brevo" has a box
for the key and a link to Brevo's page for making one (gear icon, SMTP & API,
"API keys & MCP", "Generate API key"). It must be an API key, not an SMTP key.
2. Press "Connect Brevo". 3. Bring in the readers who confirmed at Buttondown.

**Where the key lives.** In D1, encrypted with a key made from the admin
password, so neither the database nor a preview can reveal it, and no page shows
it again. **Changing the admin password means pasting the key again.** A
`BREVO_API_KEY` secret in Cloudflare Pages, if ever set, wins. Brevo switches a
key off after 90 days without use. Brevo must not block unknown IP addresses for
API keys (Settings → Security → Authorized IPs): Cloudflare has no fixed address,
and Brevo may switch that on by itself.

**Previews share the live D1 database**, so don't submit test sign-ups there.
Tests (`tests/newsletter-functions.test.ts`) use a stand-in for Brevo.

## Google Apps Script ("Untitled project", account kakratkosh)

Source copy: `docs/apps-script/Code.gs` (token blanked out). Deployed as a
**web app** (execute as kakratkosh, access "Anyone"); the deployment URL is
`SIGNUP_SHEET_URL` and also `DEFAULT_WEBHOOK_URL` in
`functions/api/comments/index.ts`. To change the code: edit in the Apps Script
editor, save, then Deploy → Manage deployments → edit → **New version** →
Deploy (keeps the same URL). Each new Google permission needs the owner to
click Allow himself.

It does these things:

1. **`doPost` sign-ups** → appends to the Sheet.
2. **`doPost` with `type=comment`** → emails a new-comment alert to
   kakratkosh@gmail.com. Only acts if `token` matches `COMMENT_TOKEN`, which
   must equal the Cloudflare secret `COMMENTS_WEBHOOK_TOKEN`. It also logs
   each comment or reply (date, article, name, text, comment ID, email,
   status) to a **Comments** tab in the same spreadsheet, made on first use.
   Pitch alerts, which reuse this branch with a slug starting "NEW PITCH:",
   are not logged there. The log is a copy: approving still happens at
   `/admin/comments`.
4. **`doPost` with `type=pitch`** → a row in the **Pitches** tab (see below).
5. **`doPost` with `type=status`** (same token; `kind` = `caw`, `comment` or
   `pitch`, `ids`, `status`, `action`, `by`) → `statusUpdate_` finds each row
   by its **Caw ID** / **Comment ID** / **Pitch ID** column, rewrites its
   **Status**, sets **Last change (IST)** and adds a line to its **History**
   cell (what happened, when, by whom), and adds a row to the **Log** tab.
   Sent by `/api/caws/admin` (approved and published, taken down, rejected,
   moved back to pending, edited, deleted), `/api/comments/admin` (approved,
   taken down, rejected, deleted; a reject or delete includes the replies) and
   `/api/pitches/admin` (shortlisted, declined, moved back to new, deleted).
   "By" is the admin page that did it (they share one password, so there is
   no person's name); new items say "reader/writer, via the … form".
6. **`doPost` with `type=caw`** → a new caw's row in the **Caws** tab;
   **`type=cawsync`** → "Copy all caws to the sheet" on `/admin/caws` adds any
   missing caw and corrects any Status that doesn't match the site.
7. **Articles** → each hourly `checkNewArticles` run also reads
   `kakrat.com/sitemap.xml`: an article that appears is logged as
   "published", one that disappears as "unpublished", in the **Articles** tab
   (with History) and the **Log** tab. The time is when the hourly check saw
   it, so up to an hour after the merge.

**The Log tab** is the one place that lists every change (received,
approved, taken down, published, unpublished, deleted…) across caws,
comments, pitches and articles, newest at the bottom.
3. **`checkNewArticles`** (hourly time trigger, made by `setupReminders`) →
   reads `https://kakrat.com/rss.xml` and emails a "send the newsletter"
   reminder with a link to `/admin/newsletter`, once per new article (the
   deployed script still says Buttondown until `Kakrat.gs` is replaced).

**Two files in the Apps Script project** (since 23 Dec 2026): `Code.gs` there
holds only the first five lines of `docs/apps-script/Code.gs` (`SHEET_ID` and
the real `COMMENT_TOKEN`); everything from `const FEED_URL` on lives in a
second file, `Kakrat.gs`. Apps Script files share one scope, so it runs as one
script. **When `Code.gs` here changes**: replace the contents of `Kakrat.gs`
with this file from `const FEED_URL` on (never touch the token file), save,
then Deploy → Manage deployments → edit → **New version** (version 6 on
23 Dec 2026). On 23 Dec 2026 "Copy all caws to the sheet"
(9 caws) and `removeOldCawRowsFromComments` (the old "NEW CAW" rows in the
Comments tab) were both run once; run them again only if the sheet drifts.

As of 29 Nov 2026 the spreadsheet had only the Sign-ups tab, so the deployed
script was older than `Code.gs` here (no `pitchRow_`). Pitches and comments
reach the Sheet only once the current `Code.gs` is pasted in (keep the real
`COMMENT_TOKEN` line) and deployed as a **New version**. Pitches sent before
that are only in D1 (`/admin/pitches`).

All alerts go to **kakratkosh@gmail.com**.

## Comments

- Moderated: every comment waits as "pending" at `kakrat.com/admin/comments`
  (admin password, which only the owner has). **Edit** there changes the
  wording only; the sheet's Text column keeps the original and History says
  "wording edited".
- New-comment alert: the comments Pages Function calls the Apps Script when
  `COMMENTS_WEBHOOK_TOKEN` is set (Resend path is a fallback that isn't
  configured).

## Guest-writer pitches

- Form on `/write-for-us` and `/student-corner` → Pages Function
  `functions/api/pitches` → table `pitches` in the D1 database `COMMENTS_DB`
  (created automatically on first pitch). Review at
  `kakrat.com/admin/pitches`, same password as `/admin/comments`.
- Pitchers' names, emails and outlines live only in D1, never in the repo.
- Email alert: each pitch is sent to the Apps Script as `type=comment` (with
  `COMMENTS_WEBHOOK_TOKEN`), so it arrives at kakratkosh@gmail.com as "New
  comment on Kakrat: NEW PITCH: <title>" with the outline in the body. Never
  send it without `type=comment`: the script treats any other POST as a
  newsletter sign-up and adds it to the subscribers Sheet.
- Sheet copy: each pitch is also sent as `type=pitch` (same token), and the
  Apps Script's `pitchRow_` adds a row to a **Pitches** tab in the "Kakrat
  subscribers" spreadsheet (created on first use, after the Sign-ups tab). The
  applicant's address travels as `applicantEmail`, never `email`, so a script
  without the pitch branch ignores it instead of filing a sign-up. A
  **Newsletter** column says whether the writer ticked the optional box, and
  the last column, **Pitch ID**, lets `/admin/pitches` keep **Status** current.

## The Rookery (caws)

- Form and wall on `/rookery` → Pages Functions `functions/api/caws`
  (`index.ts`: GET approved caws, POST a new one; `photo.ts`: serves an
  approved writer's photo; `admin.ts`: moderation) → table `caws` in the D1
  database `COMMENTS_DB` (created automatically on first use; schema in
  `migrations/caws/0001_init.sql`). Photos are stored in the row as small JPEG
  data URLs (under ~100 KB each) and served from our own origin, so the CSP
  `img-src 'self'` still holds.
- Moderate at `kakrat.com/admin/caws`, same password as `/admin/comments`. It is
  asked for once per browser every 30 days (since 28 Dec 2026): signing in sets a
  signed cookie that only `/api/caws/admin` receives
  (`functions/api/caws/session.ts`). "Sign out" is on the page; changing the
  password signs every browser out.
- Email alert: each new caw goes to the Apps Script as `type=comment`, so it
  arrives at kakratkosh@gmail.com as "New comment on Kakrat: NEW CAW for The
  Rookery". It is also copied to the **Caws** tab of the "Kakrat subscribers"
  sheet (`type=caw`, the writer's address as `writerEmail`), and every
  approve, take-down, edit or delete updates that row's Status and History
  (see the Apps Script section). Before 23 Dec 2026 caws were logged in the
  Comments tab with no ID, so their Status there never changed.
- The wall shows caws newest sent first (Kakrat's own caw stays pinned on
  top), each with the date it was sent, in India time.
- Each caw (Kakrat's own too) has a heart, like articles (see Hearts).
- Writers' emails are stored in D1 only and never shown publicly.
- **Sharing a caw.** Every caw (Kakrat's pinned one too) has a Share button.
  It shares `kakrat.com/rookery/caw?id=N`, a static page
  (`src/app/rookery/caw`) that `functions/rookery/caw.ts` serves with the
  caw's own title, quote and picture in its Open Graph / Twitter tags, so
  WhatsApp, LinkedIn, X and Facebook previews show only that caw.
- **Share cards.** The picture is a 1200x630 card (quote, photo or initials,
  name, line, crow) drawn in the editor's browser by
  `src/lib/rookery/card.ts` when a caw is approved at `/admin/caws`, and
  redrawn after an edit. It is stored in the `card` column and served by
  `functions/api/caws/card.ts` (`&download=1` for the menu's "Save image",
  for Instagram). The Approved tab shows each card and has "Make share
  cards" for any that are missing; a caw without a card falls back to
  `/og-default.png`. Kakrat's own card is a static file,
  `public/social/rookery/kakratian-caw.jpg`; after changing `HOUSE_CAW`
  (`src/lib/rookery/house.ts`) and `HOUSE_SHARE` (`functions/rookery/caw.ts`),
  redraw it with `NODE_PATH=$(npm root -g) node scripts/rookery/make-house-card.mjs`.
- Social apps cache previews: a link shared before a caw was edited may keep
  its old picture for a while (LinkedIn's Post Inspector and Facebook's
  Sharing Debugger can refresh it).

## Hearts (likes)

- A heart with a count sits next to every article title (article page and
  every article card), and next to the Share button on every Rookery caw.
  A caw's count is stored under the key `caw:<id>` (`caw:kakrat` for
  Kakrat's own caw); only approved caws can be hearted. Code: `functions/api/likes` (GET all counts, POST one
  heart) and `src/components/article/LikeButton.tsx`.
- Stored in the D1 database `COMMENTS_DB` (`kakrat-comments`), tables `likes`
  and `like_events` (made on first use; schema in `migrations/likes`).
- Shown count = `seed + clicks`. `seed` is a one-off starting number set by
  the owner at launch (29 Nov 2026): about one heart per six article page
  views in Cloudflare Web Analytics up to that day. `clicks` are real clicks,
  so `SELECT slug, seed, clicks FROM likes` always separates the two.
- A reader's browser remembers their heart, so it counts once per article;
  the server also caps hearts per IP address per hour.

## Google Search Console

- URL-prefix property `https://kakrat.com/` under kakratkosh (verified via the
  existing DNS record). Sitemap `sitemap.xml` submitted.
- Guest-writing page moved from `/write-for-kakrat` to `/write-for-us`
  (301 in `public/_redirects`). The homepage title is
  "Kakrat: Essays on science, business and culture".
