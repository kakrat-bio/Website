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
- Buttondown newsletter: account username `kakrat`.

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
  (comment alerts, see below). D1 binding `COMMENTS_DB` → `kakrat-comments`.
- Cloudflare Web Analytics is on (cookie-free).

## Newsletter sign-ups

- The sign-up box (`src/components/article/NewsletterSignup.tsx` +
  `SignupForm.tsx`) appears on home, about, archive, topic, tag, author and
  article pages, with an optional **First name** field.
- Each sign-up goes to **two places**:
  1. **Buttondown** (form posts to its embed endpoint): sends the
     confirmation email and handles unsubscribes. This is the **official
     list**: only confirmed Buttondown subscribers receive newsletters.
  2. **Google Sheet "Kakrat subscribers"** (kakratkosh Drive, sheet
     "Sign-ups": Date IST, First name, Email, Page). It's a convenience copy,
     and includes people who never confirmed. Sent by `navigator.sendBeacon`
     to the Apps Script web app (`SIGNUP_SHEET_URL` in
     `src/lib/seo/constants.ts`); duplicates are skipped.
- The pitch form has its own **optional, unticked** "Also subscribe me" box.
  Only when a writer ticks it does their browser post to the same two places
  (Buttondown, so they still confirm by email, and the Sign-ups tab, page
  shown as "/write-for-us (pitch form)"). Applicants are never added to the
  list otherwise: a pitch is not consent to the newsletter.
- Buttondown is on the **free plan** (up to 100 subscribers). Its new-subscriber
  email notification is on. Subscriber names are only in the Sheet (Buttondown
  metadata is a paid feature).
- **Sending newsletters is manual.** RSS-to-email needs Buttondown Basic
  ($9/mo); the owner hasn't bought it. Instead he gets a reminder email per new
  article (below) and sends it from Buttondown → New email.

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
   reminder, with a ready-to-paste draft, once per new article.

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
- Moderate at `kakrat.com/admin/caws`, same password as `/admin/comments`.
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
