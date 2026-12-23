// Kakrat newsletter sign-ups -> Google Sheet.
// The kakrat.com sign-up box sends name + email + page here as well as to /api/newsletter.
const SHEET_ID = '1KCY4kxY_932RPGJhnRnmLDga3oyzJIGYymrGQFevQgY';
// Shared with the kakrat.com comments function (Cloudflare secret COMMENTS_WEBHOOK_TOKEN).
const COMMENT_TOKEN = 'REPLACE_WITH_COMMENTS_WEBHOOK_TOKEN'; // real value lives only in the Apps Script project + Cloudflare secret
const FEED_URL = 'https://kakrat.com/rss.xml';

// Alerts go to the account that owns this script (kakratkosh@gmail.com).
function owner_() {
  return Session.getEffectiveUser().getEmail();
}

function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Run once by hand: names the sheet and adds the header row.
function setup() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  ss.rename('Kakrat subscribers');
  const sh = ss.getSheets()[0];
  sh.setName('Sign-ups');
  sh.getRange(1, 1, 1, 4)
    .setValues([['Date (IST)', 'First name', 'Email', 'Signed up on page']])
    .setFontWeight('bold');
  sh.setFrozenRows(1);
}

// Stops a value starting with = + - @ being read as a formula.
function safe_(v) {
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function doPost(e) {
  const p = (e && e.parameter) || {};
  if (p.type === 'comment') return commentAlert_(p);
  if (p.type === 'pitch') return pitchRow_(p);
  if (p.type === 'status') return statusUpdate_(p);
  if (p.type === 'caw') return cawReceived_(p);
  if (p.type === 'cawsync') return cawSync_(p);
  const email = String(p.email || '').trim().toLowerCase();
  if (p.website || email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return ContentService.createTextOutput('ignored');
  }
  const name = String(p.name || '').trim().slice(0, 80);
  const page = String(p.page || '').trim().slice(0, 200);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = SpreadsheetApp.openById(SHEET_ID).getSheets()[0];
    const already = sh.getRange('C:C').createTextFinder(email).matchEntireCell(true).findNext();
    if (!already) {
      const date = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
      sh.appendRow([date, safe_(name), safe_(email), safe_(page)]);
    }
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
}

// ---- New-comment alerts (called by kakrat.com's comments function) ----
function commentAlert_(p) {
  if (p.token !== COMMENT_TOKEN) return ContentService.createTextOutput('ignored');
  const slug = String(p.slug || '').slice(0, 120);
  const name = String(p.name || '').slice(0, 80);
  const body = String(p.body || '').slice(0, 3000);
  const kind = p.isReply === 'true' ? 'reply' : 'comment';
  const url = 'https://kakrat.com/articles/' + encodeURIComponent(slug);
  // Pitch and caw alerts reuse this branch (slug "NEW PITCH: ..." / "NEW CAW ...");
  // they have their own tabs. A sheet problem must never stop the alert email.
  if (slug.indexOf('NEW PITCH:') !== 0 && slug.indexOf('NEW CAW') !== 0) {
    try { commentRow_(p, slug, name, kind, body); } catch (err) { console.error(err); }
  }
  MailApp.sendEmail({
    to: owner_(),
    subject: 'New ' + kind + ' on Kakrat: ' + slug,
    htmlBody: '<p><strong>' + esc_(name) + '</strong> left a ' + kind + ' on <a href="' + url + '">' + esc_(slug) + '</a>:</p>' +
      '<blockquote style="border-left:3px solid #ccc;padding-left:12px;white-space:pre-wrap">' + esc_(body) + '</blockquote>' +
      '<p>It is waiting for your approval: <a href="https://kakrat.com/admin/comments">kakrat.com/admin/comments</a></p>',
  });
  return ContentService.createTextOutput('ok');
}

// ---- Comments -> "Comments" tab (a log; approving still happens at /admin/comments) ----
// New columns go at the end so older rows stay lined up.
const COMMENT_COLUMNS = ['Date (IST)', 'Article', 'Name', 'Comment or reply', 'Text', 'Comment ID', 'Email', 'Status',
  'Last change (IST)', 'History'];

// Makes the tab if needed and fills in any missing header cells (older tabs had fewer columns).
function tab_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name, ss.getSheets().length); // keep Sign-ups as the first tab
    sh.setFrozenRows(1);
  }
  const range = sh.getRange(1, 1, 1, headers.length);
  const current = range.getValues()[0];
  if (current.join('\u0001') !== headers.join('\u0001')) {
    range.setValues([headers.map(function (h, i) { return current[i] || h; })]).setFontWeight('bold');
  }
  return sh;
}

function commentRow_(p, slug, name, kind, body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = tab_(SpreadsheetApp.openById(SHEET_ID), 'Comments', COMMENT_COLUMNS);
    const date = now_();
    const status = String(p.status || 'pending');
    const by = 'reader, via the comment form';
    sh.appendRow([date, safe_(slug), safe_(name), kind, safe_(body),
      String(p.id || ''), safe_(String(p.email || '').slice(0, 200)), status,
      date, historyLine_(date, 'received', status, by)]);
    log_('comment', p.id, name + ' on ' + slug, 'received', status, by);
  } finally {
    lock.releaseLock();
  }
}

// ---- Status history: every change to a caw, comment, pitch or article is recorded ----
// Each tab's row keeps its current Status, the time of the last change and a History cell
// (one line per change). The "Log" tab has one row per change across everything, newest last.
const LOG_COLUMNS = ['Date (IST)', 'What', 'ID', 'Name or title', 'Action', 'Status now', 'By'];

function now_() {
  return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
}

// e.g. "2026-12-23 10:15 IST: taken down (unpublished), status rejected, by editor at kakrat.com/admin/caws"
function historyLine_(date, action, status, by) {
  const showStatus = status && action.indexOf(status) !== 0; // "approved and published" already says it
  return date + ' IST: ' + action + (showStatus ? ', status ' + status : '') + (by ? ', by ' + by : '');
}

// Callers already hold the script lock.
function log_(what, id, title, action, status, by) {
  const sh = tab_(SpreadsheetApp.openById(SHEET_ID), 'Log', LOG_COLUMNS);
  sh.appendRow([now_(), what, String(id || ''), safe_(String(title || '').slice(0, 200)), action, status || '', by || '']);
}

// Writes Status, Last change and one more History line on an existing row.
function recordChange_(sh, row, headers, status, action, by) {
  const col = function (h) { return headers.indexOf(h) + 1; };
  const date = now_();
  if (col('Status') && status) sh.getRange(row, col('Status')).setValue(status);
  if (col('Last change (IST)')) sh.getRange(row, col('Last change (IST)')).setValue(date);
  if (col('History')) {
    const cell = sh.getRange(row, col('History'));
    const before = String(cell.getValue() || '');
    cell.setValue((before ? before + '\n' : '') + historyLine_(date, action, status, by));
  }
}

function findRow_(sh, headers, idHeader, id) {
  const idCol = headers.indexOf(idHeader) + 1;
  if (!idCol || sh.getLastRow() < 2) return 0;
  const cell = sh.getRange(2, idCol, sh.getLastRow() - 1, 1).createTextFinder(String(id)).matchEntireCell(true).findNext();
  return cell ? cell.getRow() : 0;
}

// ---- Status changes from /admin/caws, /admin/comments and /admin/pitches ----
// p.kind is 'caw', 'comment' or 'pitch'; p.ids is a comma-separated list; p.status is the new
// status ('deleted' for a delete); p.action says what happened ("approved and published",
// "taken down", "edited"...); p.by says who or what did it. A caw also carries its details,
// so a caw that isn't in the Caws tab yet gets a row.
const STATUS_TABS = {
  caw: ['Caws', 'Caw ID'],
  comment: ['Comments', 'Comment ID'],
  pitch: ['Pitches', 'Pitch ID'],
};

function statusUpdate_(p) {
  if (p.token !== COMMENT_TOKEN) return ContentService.createTextOutput('ignored');
  const tab = STATUS_TABS[p.kind];
  const status = String(p.status || '').slice(0, 20);
  if (!tab || !/^[a-z ]+$/.test(status)) return ContentService.createTextOutput('ignored');
  const action = String(p.action || status).slice(0, 80);
  const by = String(p.by || 'kakrat.com').slice(0, 80);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sh = p.kind === 'caw' ? tab_(ss, 'Caws', CAW_COLUMNS) : ss.getSheetByName(tab[0]);
    if (!sh) return ContentService.createTextOutput('no tab');
    if (p.kind !== 'caw') tab_(ss, tab[0], p.kind === 'pitch' ? PITCH_COLUMNS.map(function (c) { return c[0]; }) : COMMENT_COLUMNS);
    const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    String(p.ids || '').split(',').forEach(function (id) {
      id = id.trim();
      if (!/^\d+$/.test(id)) return;
      let row = findRow_(sh, headers, tab[1], id);
      if (!row && p.kind === 'caw' && p.name) row = appendCaw_(sh, p, id, status, 'added to the sheet', by);
      if (row) recordChange_(sh, row, headers, status, action, by);
      log_(p.kind, id, p.title || p.name || '', action, status, by);
    });
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
}

// ---- Caws (The Rookery) -> "Caws" tab ----
const CAW_COLUMNS = ['Date (IST)', 'Name', 'Who they are', 'Caw', 'Link', 'Photo', 'Email', 'Status', 'Caw ID',
  'Last change (IST)', 'History'];

// p.created is the caw's own ISO time from the site, when known.
function appendCaw_(sh, p, id, status, action, by) {
  const created = p.created ? Utilities.formatDate(new Date(p.created), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm') : now_();
  const date = now_();
  sh.appendRow([created, safe_(String(p.name || '').slice(0, 80)), safe_(String(p.about || '').slice(0, 120)),
    safe_(String(p.body || '').slice(0, 1200)), safe_(String(p.link || '').slice(0, 300)), p.photo === 'yes' ? 'yes' : 'no',
    safe_(String(p.writerEmail || '').slice(0, 200)), status, String(id), date, historyLine_(date, action, status, by)]);
  return sh.getLastRow();
}

// A new caw from the /rookery/send form.
function cawReceived_(p) {
  if (p.token !== COMMENT_TOKEN || !/^\d+$/.test(String(p.id || ''))) return ContentService.createTextOutput('ignored');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = tab_(SpreadsheetApp.openById(SHEET_ID), 'Caws', CAW_COLUMNS);
    const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const by = 'writer, via the Rookery form';
    if (!findRow_(sh, headers, 'Caw ID', p.id)) appendCaw_(sh, p, p.id, 'pending', 'received', by);
    log_('caw', p.id, p.name, 'received', 'pending', by);
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
}

// "Copy all caws to the sheet" on /admin/caws: p.rows is a JSON list of every caw on the site.
// Adds the missing ones and corrects any Status that doesn't match the site.
function cawSync_(p) {
  if (p.token !== COMMENT_TOKEN) return ContentService.createTextOutput('ignored');
  let rows;
  try { rows = JSON.parse(String(p.rows || '[]')); } catch (err) { return ContentService.createTextOutput('bad rows'); }
  const by = String(p.by || 'kakrat.com').slice(0, 80);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let added = 0, fixed = 0;
  try {
    const sh = tab_(SpreadsheetApp.openById(SHEET_ID), 'Caws', CAW_COLUMNS);
    const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const statusCol = headers.indexOf('Status') + 1;
    rows.forEach(function (c) {
      const id = String(c.id || '');
      if (!/^\d+$/.test(id) || !/^[a-z]+$/.test(String(c.status || ''))) return;
      const row = findRow_(sh, headers, 'Caw ID', id);
      if (!row) {
        appendCaw_(sh, c, id, c.status, 'copied from the site', by);
        log_('caw', id, c.name, 'copied from the site', c.status, by);
        added++;
      } else if (String(sh.getRange(row, statusCol).getValue()) !== c.status) {
        recordChange_(sh, row, headers, c.status, 'status corrected to match the site', by);
        log_('caw', id, c.name, 'status corrected to match the site', c.status, by);
        fixed++;
      }
    });
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true, added: added, fixed: fixed }));
}

// Run once by hand, after "Copy all caws to the sheet": removes the old "NEW CAW" rows that
// earlier versions of this script put in the Comments tab (they have no Comment ID, so their
// Status could never change). The caws themselves are in the Caws tab.
function removeOldCawRowsFromComments() {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName('Comments');
  if (!sh || sh.getLastRow() < 2) return;
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues();
  for (let i = values.length - 1; i >= 0; i--) {
    if (String(values[i][1]).indexOf('NEW CAW') === 0 && !values[i][5]) sh.deleteRow(i + 2);
  }
}

// ---- Articles: published / unpublished, from the live sitemap ----
// Runs with the hourly checkNewArticles. Every /articles/<slug> in kakrat.com/sitemap.xml is
// live; one that appears is "published", one that disappears is "unpublished". Times are when
// the hourly check saw it, so up to an hour after the change itself.
const SITEMAP_URL = 'https://kakrat.com/sitemap.xml';
const ARTICLE_COLUMNS = ['Article', 'Link', 'Status', 'First seen live (IST)', 'Last change (IST)', 'History'];

function checkArticleStatus_() {
  const res = UrlFetchApp.fetch(SITEMAP_URL, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return;
  const live = {};
  (res.getContentText().match(/<loc>[^<]*\/articles\/[^<\/]+<\/loc>/g) || []).forEach(function (loc) {
    const url = loc.replace(/<\/?loc>/g, '');
    live[decodeURIComponent(url.split('/articles/')[1])] = url;
  });
  if (Object.keys(live).length === 0) return; // a broken sitemap must not mark everything unpublished
  const by = 'hourly site check';
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = tab_(SpreadsheetApp.openById(SHEET_ID), 'Articles', ARTICLE_COLUMNS);
    const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const firstRun = sh.getLastRow() < 2;
    const known = {};
    if (!firstRun) {
      sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(function (r, i) {
        known[r[0]] = { row: i + 2, status: r[2] };
      });
    }
    Object.keys(live).forEach(function (slug) {
      const k = known[slug];
      if (!k) {
        const date = now_();
        const action = firstRun ? 'already live when tracking began' : 'published';
        sh.appendRow([slug, live[slug], 'live', date, date, historyLine_(date, action, 'live', by)]);
        if (!firstRun) log_('article', '', slug, 'published', 'live', by);
      } else if (k.status !== 'live') {
        recordChange_(sh, k.row, headers, 'live', 'published again', by);
        log_('article', '', slug, 'published again', 'live', by);
      }
    });
    Object.keys(known).forEach(function (slug) {
      if (!live[slug] && known[slug].status === 'live') {
        recordChange_(sh, known[slug].row, headers, 'unpublished', 'unpublished (no longer on the site)', by);
        log_('article', '', slug, 'unpublished', 'unpublished', by);
      }
    });
  } finally {
    lock.releaseLock();
  }
}

// ---- Pitches from kakrat.com/write-for-us and /student-corner -> "Pitches" tab ----
// Called by kakrat.com's pitches function with the same token as comment alerts.
const PITCH_COLUMNS = [
  ['Date (IST)', null],
  ['Track', 'track'], ['Name', 'name'], ['Byline', 'byline'], ['Email', 'applicantEmail'],
  ['Section', 'section'], ['Working title', 'title'], ['Outline', 'outline'], ['Why them', 'whyMe'],
  ['Role / course', 'roleOrCourse'], ['Institution / experience', 'institutionOrExperience'],
  ['Student proof', 'studentProof'], ['Writing samples', 'samples'], ['Profiles', 'profiles'],
  ['Follows Kakrat on', 'followsOn'], ['Handle', 'handle'], ['Kakrat article read', 'articleRead'],
  ['Thoughts on it', 'articleThoughts'], ['AI use', 'aiUse'], ['Newsletter', 'newsletter'], ['Status', null],
  ['Pitch ID', 'id'], ['Last change (IST)', null], ['History', null],
];

function pitchRow_(p) {
  if (p.token !== COMMENT_TOKEN) return ContentService.createTextOutput('ignored');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = tab_(SpreadsheetApp.openById(SHEET_ID), 'Pitches', PITCH_COLUMNS.map(function (c) { return c[0]; }));
    const date = now_();
    const by = 'writer, via the pitch form';
    sh.appendRow(PITCH_COLUMNS.map(function (c, i) {
      if (i === 0) return date;
      if (c[0] === 'Status') return 'new'; // /admin/pitches updates it later via statusUpdate_
      if (c[0] === 'Last change (IST)') return date;
      if (c[0] === 'History') return historyLine_(date, 'received', 'new', by);
      return safe_(String(p[c[1]] || '').slice(0, 3000));
    }));
    log_('pitch', p.id, p.title, 'received', 'new', by);
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
}

// ---- Reminder to send the newsletter after each new article ----
// Runs every hour (trigger made by setupReminders). Emails you once per new article.
function checkNewArticles() {
  try { checkArticleStatus_(); } catch (err) { console.error(err); } // the Articles tab and Log
  const props = PropertiesService.getScriptProperties();
  const seen = JSON.parse(props.getProperty('seenArticles') || '[]');
  const xml = UrlFetchApp.fetch(FEED_URL, { muteHttpExceptions: true });
  if (xml.getResponseCode() !== 200) return;
  const items = XmlService.parse(xml.getContentText()).getRootElement().getChild('channel').getChildren('item');
  const articles = items.map(function (it) {
    return { title: it.getChildText('title'), link: it.getChildText('link'), description: it.getChildText('description') };
  });
  if (seen.length === 0) {
    // First run: remember what is already published, don't email about old pieces.
    props.setProperty('seenArticles', JSON.stringify(articles.map(function (a) { return a.link; })));
    return;
  }
  const fresh = articles.filter(function (a) { return seen.indexOf(a.link) === -1; });
  fresh.forEach(function (a) {
    MailApp.sendEmail({
      to: owner_(),
      subject: 'New on Kakrat: send the newsletter for "' + a.title + '"',
      htmlBody: '<p>A new article just went live:</p>' +
        '<p><a href="' + a.link + '"><strong>' + esc_(a.title) + '</strong></a><br>' + esc_(a.description) + '</p>' +
        '<p><strong>To email your subscribers:</strong> open <a href="https://kakrat.com/admin/newsletter">kakrat.com/admin/newsletter</a>, ' +
        'tick the article, send yourself a test, and send.</p><hr>' +
        '<p><em>Subject:</em> ' + esc_(a.title) + '</p>' +
        '<p>' + esc_(a.description) + '</p><p><a href="' + a.link + '">Read it on Kakrat</a></p>',
    });
  });
  if (fresh.length) {
    props.setProperty('seenArticles', JSON.stringify(seen.concat(fresh.map(function (a) { return a.link; })).slice(-500)));
  }
}

// Run once by hand: makes the hourly trigger and records the articles already published.
function setupReminders() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'checkNewArticles') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('checkNewArticles').timeBased().everyHours(1).create();
  checkNewArticles();
}
