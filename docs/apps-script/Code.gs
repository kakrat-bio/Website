// Kakrat newsletter sign-ups -> Google Sheet.
// The kakrat.com sign-up box sends name + email + page here as well as to Buttondown.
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
  // Pitch alerts reuse this branch (slug "NEW PITCH: ..."); they have their own tab.
  // A sheet problem must never stop the alert email.
  if (slug.indexOf('NEW PITCH:') !== 0) {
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
const COMMENT_COLUMNS = ['Date (IST)', 'Article', 'Name', 'Comment or reply', 'Text', 'Comment ID', 'Email', 'Status'];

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
    const date = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
    sh.appendRow([date, safe_(slug), safe_(name), kind, safe_(body),
      String(p.id || ''), safe_(String(p.email || '').slice(0, 200)), String(p.status || 'pending')]);
  } finally {
    lock.releaseLock();
  }
}

// ---- Status changes from /admin/comments and /admin/pitches -> that row's Status cell ----
// p.kind is 'comment' or 'pitch'; p.ids is a comma-separated list; p.status is the new status.
function statusUpdate_(p) {
  if (p.token !== COMMENT_TOKEN) return ContentService.createTextOutput('ignored');
  const tab = p.kind === 'pitch' ? ['Pitches', 'Pitch ID'] : p.kind === 'comment' ? ['Comments', 'Comment ID'] : null;
  const status = String(p.status || '').slice(0, 20);
  if (!tab || !/^[a-z]+$/.test(status)) return ContentService.createTextOutput('ignored');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(tab[0]);
    if (!sh) return ContentService.createTextOutput('no tab');
    const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const idCol = headers.indexOf(tab[1]) + 1;
    const statusCol = headers.indexOf('Status') + 1;
    if (!idCol || !statusCol || sh.getLastRow() < 2) return ContentService.createTextOutput('no rows');
    const idRange = sh.getRange(2, idCol, sh.getLastRow() - 1, 1);
    String(p.ids || '').split(',').forEach(function (id) {
      id = id.trim();
      if (!/^\d+$/.test(id)) return;
      const cell = idRange.createTextFinder(id).matchEntireCell(true).findNext();
      if (cell) sh.getRange(cell.getRow(), statusCol).setValue(status);
    });
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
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
  ['Pitch ID', 'id'],
];

function pitchRow_(p) {
  if (p.token !== COMMENT_TOKEN) return ContentService.createTextOutput('ignored');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = tab_(SpreadsheetApp.openById(SHEET_ID), 'Pitches', PITCH_COLUMNS.map(function (c) { return c[0]; }));
    const date = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
    sh.appendRow(PITCH_COLUMNS.map(function (c, i) {
      if (i === 0) return date;
      if (!c[1]) return 'new'; // Status; /admin/pitches updates it later via statusUpdate_
      return safe_(String(p[c[1]] || '').slice(0, 3000));
    }));
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
}

// ---- Reminder to send the newsletter after each new article ----
// Runs every hour (trigger made by setupReminders). Emails you once per new article.
function checkNewArticles() {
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
        '<p><strong>To email your subscribers:</strong> open <a href="https://buttondown.com/emails/new">Buttondown, New email</a>, ' +
        'paste the draft below, check it, and send.</p><hr>' +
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
