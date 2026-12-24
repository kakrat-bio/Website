"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";

export type ArticleOption = {
  slug: string; title: string; description: string; topic: string; author: string; minutes: number; image: string; imageAlt: string;
};
type Issue = {
  id: number; subject: string; preview: string; html: string; tested: boolean; created_at: string;
  sent_to: number; unknown: number; last_sent: string | null; waiting: number;
  content: { subject: string; preview: string; intro: string; closing?: string; articles: ArticleOption[]; past?: Pick<ArticleOption, "slug" | "title" | "topic" | "minutes">[] };
};
type Overview = {
  counts: Record<"pending" | "confirmed" | "unsubscribed" | "bounced" | "complained", number>;
  unsentConfirmations: number; keySet: boolean; keyEditable: boolean; connected: boolean; webhook: boolean;
  dailyMax: number; leftToday: number; trouble: string | null; testTo: string; issues: Issue[];
};
type Reply = { ok?: boolean; error?: string; message?: string } & Record<string, unknown>;

const field = "w-full rounded-sm border border-line bg-surface px-3 py-2 text-sm text-ink";
const primary = "rounded-sm bg-ink px-4 py-2 text-sm font-medium text-paper disabled:opacity-50";
const quiet = "rounded-sm border border-line px-4 py-2 text-sm text-ink hover:border-accent disabled:opacity-50";

/** The two pieces published just before the featured one (the list is newest first). */
export function earlierArticles(articles: ArticleOption[], picked: string[]): string[] {
  const at = articles.findIndex((a) => a.slug === picked[0]);
  if (at < 0) return [];
  return articles.slice(at + 1).map((a) => a.slug).filter((s) => !picked.includes(s)).slice(0, 2);
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-sm border border-line bg-surface p-5">
      <h2 className="font-display text-xl text-ink">{title}</h2>
      <div className="mt-3 space-y-4 text-sm text-ink">{children}</div>
    </section>
  );
}

export function NewsletterAdmin({ articles }: { articles: ArticleOption[] }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [data, setData] = useState<Overview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);

  // The newsletter being written.
  const [editing, setEditing] = useState<number | null>(null);
  const [subject, setSubject] = useState("");
  const [preview, setPreview] = useState("");
  const [intro, setIntro] = useState("");
  const [closing, setClosing] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  // The small "Earlier on Kakrat" links: null means filled in by themselves.
  const [pastChoice, setPastChoice] = useState<string[] | null>(null);
  const [testTo, setTestTo] = useState("");

  const [csv, setCsv] = useState("");
  const [importSummary, setImportSummary] = useState<{ fresh: number; already: number; left: number; skipped: number } | null>(null);
  const [removeEmail, setRemoveEmail] = useState("");
  const [stats, setStats] = useState<Record<number, Record<string, number>>>({});

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/newsletter/admin", { cache: "no-store" });
      if (res.status === 401) return setSignedIn(false);
      const d = (await res.json()) as Overview & Reply;
      if (!d.ok) throw new Error(d.error);
      setData(d);
      setSignedIn(true);
      setTestTo((t) => t || d.testTo);
    } catch (err) {
      setSignedIn(false);
      setNote({ text: (err instanceof Error && err.message) || "Could not load the newsletter page.", bad: true });
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the page's data once on arrival
    void refresh();
  }, [refresh]);

  async function act(action: string, body: Record<string, unknown> = {}): Promise<Reply | null> {
    setBusy(action);
    setNote(null);
    try {
      const res = await fetch("/api/newsletter/admin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...body }),
      });
      const d = (await res.json().catch(() => ({}))) as Reply;
      if (!res.ok || !d.ok) throw new Error(d.error || "That didn't work. Please try again.");
      if (d.message) setNote({ text: d.message });
      return d;
    } catch (err) {
      setNote({ text: err instanceof Error ? err.message : "That didn't work. Please try again.", bad: true });
      return null;
    } finally {
      setBusy(null);
    }
  }
  const actAndRefresh = async (action: string, body?: Record<string, unknown>) => {
    const d = await act(action, body);
    await refresh();
    return d;
  };

  const notice = note && (
    <p role={note.bad ? "alert" : "status"} className={`sticky top-2 z-10 rounded-sm border bg-surface px-4 py-3 text-sm ${note.bad ? "border-accent text-accent" : "border-line text-ink"}`}>
      {note.text}
    </p>
  );

  if (signedIn === null) return <p className="text-sm text-ink-muted">Loading…</p>;
  if (!signedIn || !data) {
    return (
      <form
        className="max-w-sm space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act("login", { password })) {
            setPassword("");
            await refresh();
          }
        }}
      >
        <label className="block text-sm font-medium text-ink" htmlFor="admin-secret">
          Password
        </label>
        <input id="admin-secret" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
        <button type="submit" disabled={busy !== null} className={primary}>
          {busy ? "Checking…" : "Open"}
        </button>
        {notice}
      </form>
    );
  }

  function edit(issue: Issue | null) {
    setEditing(issue?.id ?? null);
    setSubject(issue?.content.subject ?? "");
    setPreview(issue?.content.preview ?? "");
    setIntro(issue?.content.intro ?? "");
    setClosing(issue?.content.closing ?? "");
    const slugs = issue?.content.articles.map((a) => a.slug) ?? [];
    setPicked(slugs);
    const saved = issue?.content.past?.map((a) => a.slug);
    setPastChoice(saved && saved.join() !== earlierArticles(articles, slugs).join() ? saved : null);
  }
  const past = (pastChoice ?? earlierArticles(articles, picked)).filter((s) => !picked.includes(s));
  const current = data.issues.find((i) => i.id === editing);
  const dirty =
    !current ||
    current.content.subject !== subject.trim() ||
    current.content.preview !== preview.trim() ||
    current.content.intro !== intro.trim() ||
    (current.content.closing ?? "") !== closing.trim() ||
    current.content.articles.map((a) => a.slug).join() !== picked.join() ||
    (current.content.past ?? []).map((a) => a.slug).join() !== past.filter(Boolean).join();
  const ready = data.connected && data.webhook;

  return (
    <div className="space-y-6">
      {notice}

      <Card title="Readers">
        <p>
          <strong className="font-medium">{data.counts.confirmed} confirmed.</strong> Only they get the newsletter.
          {" "}{data.counts.pending} haven&apos;t confirmed, {data.counts.unsubscribed} left, {data.counts.bounced} addresses don&apos;t work and{" "}
          {data.counts.complained} reported it as spam.
        </p>
        <p className="text-ink-muted">
          {data.leftToday} of {data.dailyMax} newsletter emails left for the next 24 hours.
        </p>
        {data.unsentConfirmations > 0 && data.keySet && (
          <button type="button" className={quiet} disabled={busy !== null} onClick={() => actAndRefresh("sendWaiting")}>
            Send {data.unsentConfirmations} waiting confirmation email{data.unsentConfirmations === 1 ? "" : "s"}
          </button>
        )}
      </Card>

      {(!ready || !data.keySet) && (
        <Card title="Connect Brevo">
          {data.keySet ? (
            <>
              <p>Makes the readers&apos; list in Brevo and asks Brevo to report anyone who leaves. It emails nobody.</p>
              <button type="button" className={primary} disabled={busy !== null} onClick={() => actAndRefresh("connect")}>
                {busy === "connect" ? "Connecting…" : "Connect Brevo"}
              </button>
            </>
          ) : (
            <>
              <p>
                Nothing can be emailed until the Brevo key is here. New sign-ups are kept and can be sent their
                confirmation later.
              </p>
              <KeyForm busy={busy} onSave={(key) => actAndRefresh("saveKey", { key })} />
            </>
          )}
        </Card>
      )}

      <Card title={editing ? "Edit newsletter" : "New newsletter"}>
        <div>
          <label className="font-medium" htmlFor="nl-subject">Subject</label>
          <input id="nl-subject" className={`${field} mt-1`} maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <div>
          <label className="font-medium" htmlFor="nl-preview">Preview line (shown after the subject in the inbox)</label>
          <input id="nl-preview" className={`${field} mt-1`} maxLength={150} value={preview} onChange={(e) => setPreview(e.target.value)} />
        </div>
        <div>
          <label className="font-medium" htmlFor="nl-intro">Opening</label>
          <textarea id="nl-intro" rows={5} className={`${field} mt-1`} value={intro} onChange={(e) => setIntro(e.target.value)} />
          <p className="mt-1 text-xs text-ink-muted">
            “Hello,” and the sign-off “The Kakratians” are added by themselves. Leave an empty line between paragraphs.
          </p>
        </div>
        <fieldset>
          <legend className="font-medium">Articles, in the order you tick them</legend>
          <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
            {articles.map((a) => (
              <li key={a.slug}>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={picked.includes(a.slug)}
                    onChange={(e) => setPicked((l) => (e.target.checked ? [...l, a.slug] : l.filter((s) => s !== a.slug)))}
                  />
                  <span>
                    {picked.includes(a.slug) && <span className="text-accent">{picked.indexOf(a.slug) + 1}. </span>}
                    {a.title}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <div>
          <label className="font-medium" htmlFor="nl-closing">Closing line, after the articles (optional)</label>
          <textarea id="nl-closing" rows={2} className={`${field} mt-1`} maxLength={1000} value={closing} onChange={(e) => setClosing(e.target.value)} />
        </div>
        <fieldset>
          <legend className="font-medium">Past articles, as small links at the bottom</legend>
          <div className="mt-2 space-y-2">
            {[0, 1].map((n) => (
              <select
                key={n}
                aria-label={`Past article ${n + 1}`}
                className={field}
                value={past[n] ?? ""}
                onChange={(e) => setPastChoice([0, 1].map((i) => (i === n ? e.target.value : past[i] ?? "")))}
              >
                <option value="">None</option>
                {articles
                  .filter((a) => a.slug === past[n] || (!picked.includes(a.slug) && !past.includes(a.slug)))
                  .map((a) => (
                    <option key={a.slug} value={a.slug}>{a.title}</option>
                  ))}
              </select>
            ))}
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            {pastChoice ? (
              <button type="button" className="underline" onClick={() => setPastChoice(null)}>
                Go back to the two before the first article
              </button>
            ) : (
              "Filled in with the two pieces published before the first article you ticked."
            )}
          </p>
        </fieldset>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={primary}
            disabled={busy !== null || !dirty}
            onClick={async () => {
              const chosen = picked.map((s) => articles.find((a) => a.slug === s) ?? current?.content.articles.find((a) => a.slug === s)).filter(Boolean);
              const earlier = past.map((s) => articles.find((a) => a.slug === s) ?? current?.content.past?.find((a) => a.slug === s)).filter(Boolean);
              const d = await actAndRefresh("saveIssue", { id: editing ?? undefined, subject, preview, intro, closing, articles: chosen, past: earlier });
              if (d) {
                setEditing(Number(d.id));
                setSubject((s) => s.replace(/\s+/g, " ").trim());
                setPreview((s) => s.replace(/\s+/g, " ").trim());
              }
            }}
          >
            {busy === "saveIssue" ? "Saving…" : dirty ? "Save and preview" : "Saved"}
          </button>
          {editing && (
            <button type="button" className={quiet} onClick={() => edit(null)}>
              Start another
            </button>
          )}
        </div>
      </Card>

      {current && !dirty && (
        <Card title="Preview, test and send">
          {/* Sandboxed: the email's HTML can't run anything or reach this page. */}
          <iframe title="Newsletter preview" sandbox="" srcDoc={current.html} className="h-[32rem] w-full rounded-sm border border-line bg-white" />
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1">
              <label className="font-medium" htmlFor="nl-test">Send a test to</label>
              <input id="nl-test" type="email" className={`${field} mt-1`} value={testTo} onChange={(e) => setTestTo(e.target.value)} />
            </div>
            <button type="button" className={quiet} disabled={busy !== null || !testTo || !data.keySet} onClick={() => actAndRefresh("test", { id: current.id, to: testTo })}>
              {busy === "test" ? "Sending…" : "Send test"}
            </button>
          </div>
          <SendButton issue={current} data={data} busy={busy} onSend={(body) => actAndRefresh("send", body)} />
        </Card>
      )}

      {data.issues.length > 0 && (
        <Card title="Newsletters">
          <ul className="divide-y divide-line">
            {data.issues.map((i) => (
              <li key={i.id} className="py-3 first:pt-0 last:pb-0">
                <p className="font-medium">{i.subject}</p>
                <p className="text-ink-muted">
                  {i.sent_to === 0
                    ? `Draft, ${new Date(i.created_at).toLocaleDateString("en-IN")}`
                    : `Sent to ${i.sent_to}${i.last_sent ? `, ${new Date(i.last_sent).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}`}
                  {i.unknown > 0 && ". The last part may not have gone out: check with Brevo."}
                </p>
                {stats[i.id] && (
                  <p className="mt-1">
                    {stats[i.id].delivered} delivered, {stats[i.id].hardBounces + stats[i.id].softBounces} bounced,{" "}
                    {stats[i.id].unsubscriptions} unsubscribed, {stats[i.id].complaints} reported as spam.
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-4 text-accent">
                  <button type="button" className="hover:underline" onClick={() => edit(i)}>
                    {i.sent_to ? "Open" : "Edit"}
                  </button>
                  {(i.sent_to > 0 || i.unknown > 0) && (
                    <button
                      type="button"
                      className="hover:underline"
                      disabled={busy !== null}
                      onClick={async () => {
                        const d = await actAndRefresh("check", { id: i.id });
                        if (d) setStats((s) => ({ ...s, [i.id]: d.stats as Record<string, number> }));
                      }}
                    >
                      Check with Brevo
                    </button>
                  )}
                  {i.sent_to === 0 && i.unknown === 0 && (
                    <button
                      type="button"
                      className="hover:underline"
                      disabled={busy !== null}
                      onClick={async () => {
                        if (!window.confirm("Delete this draft?")) return;
                        if (editing === i.id) edit(null);
                        await actAndRefresh("deleteIssue", { id: i.id });
                      }}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="The list">
        <details>
          <summary className="cursor-pointer font-medium">Bring in the readers who confirmed at Buttondown</summary>
          <div className="mt-3 space-y-3">
            <p className="text-ink-muted">
              Paste or choose the CSV. Only people who confirmed belong here. Anyone who has left since is kept out.
            </p>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="CSV file"
              onChange={async (e) => {
                setImportSummary(null);
                setCsv((await e.target.files?.[0]?.text()) ?? "");
              }}
            />
            <textarea rows={4} aria-label="CSV text" className={field} value={csv} onChange={(e) => { setCsv(e.target.value); setImportSummary(null); }} />
            {importSummary ? (
              <>
                <p>
                  {importSummary.fresh} new readers, {importSummary.already} already here, {importSummary.left} left out because
                  they unsubscribed or bounced, {importSummary.skipped} rows skipped.
                </p>
                <button
                  type="button"
                  className={primary}
                  disabled={busy !== null || importSummary.fresh === 0 || !data.connected}
                  onClick={async () => {
                    if (await actAndRefresh("importList", { csv, commit: true })) {
                      setCsv("");
                      setImportSummary(null);
                    }
                  }}
                >
                  Add {importSummary.fresh} readers and copy their addresses to Brevo
                </button>
              </>
            ) : (
              <button
                type="button"
                className={quiet}
                disabled={busy !== null || !csv.trim()}
                onClick={async () => setImportSummary((await act("importList", { csv })) as typeof importSummary)}
              >
                Check it first
              </button>
            )}
          </div>
        </details>
        <details>
          <summary className="cursor-pointer font-medium">Take someone off the list</summary>
          <div className="mt-3 flex flex-wrap gap-3">
            <input type="email" aria-label="Email address to remove" placeholder="Their address" className={`${field} min-w-56 flex-1`} value={removeEmail} onChange={(e) => setRemoveEmail(e.target.value)} />
            <button
              type="button"
              className={quiet}
              disabled={busy !== null || !removeEmail}
              onClick={async () => {
                if (await actAndRefresh("remove", { email: removeEmail })) setRemoveEmail("");
              }}
            >
              Remove
            </button>
          </div>
        </details>
        {data.keySet && data.keyEditable && (
          <details>
            <summary className="cursor-pointer font-medium">Replace the Brevo key</summary>
            <div className="mt-3 space-y-3">
              <KeyForm busy={busy} onSave={(key) => actAndRefresh("saveKey", { key })} />
            </div>
          </details>
        )}
        <div className="flex flex-wrap gap-4 text-accent">
          <button
            type="button"
            className="hover:underline"
            disabled={busy !== null}
            onClick={async () => {
              const d = await act("exportList");
              if (!d) return;
              const url = URL.createObjectURL(new Blob([String(d.csv)], { type: "text/csv" }));
              const a = document.createElement("a");
              a.href = url;
              a.download = "kakrat-newsletter-list.csv";
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Download the list
          </button>
          {ready && (
            <button type="button" className="hover:underline" disabled={busy !== null} onClick={() => actAndRefresh("connect")}>
              Reconnect Brevo
            </button>
          )}
          <button
            type="button"
            className="hover:underline"
            onClick={async () => {
              await act("logout");
              setData(null);
              setSignedIn(false);
            }}
          >
            Sign out
          </button>
        </div>
      </Card>
    </div>
  );
}

/** The key goes one way: typed here, checked with Brevo, stored encrypted. Nothing ever sends it back. */
function KeyForm({ busy, onSave }: { busy: string | null; onSave: (key: string) => Promise<Reply | null> }) {
  const [key, setKey] = useState("");
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setKey("");
        await onSave(key);
      }}
    >
      <p>
        <a className="text-accent underline" href="https://app.brevo.com/settings/keys/api" target="_blank" rel="noopener noreferrer">
          Open Brevo&apos;s API keys page
        </a>
        , press “Generate API key”, copy the key and paste it below.
      </p>
      <div>
        <label className="font-medium" htmlFor="nl-key">Brevo API key</label>
        <input id="nl-key" type="password" autoComplete="off" spellCheck={false} required className={`${field} mt-1`} value={key} onChange={(e) => setKey(e.target.value)} />
        <p className="mt-1 text-xs text-ink-muted">Stored encrypted, and never shown again.</p>
      </div>
      <button type="submit" disabled={busy !== null || !key.trim()} className={primary}>
        {busy === "saveKey" ? "Checking with Brevo…" : "Save key"}
      </button>
    </form>
  );
}

function SendButton({ issue, data, busy, onSend }: {
  issue: Issue; data: Overview; busy: string | null; onSend: (body: Record<string, unknown>) => Promise<Reply | null>;
}) {
  const count = Math.min(data.leftToday, issue.waiting);
  const later = issue.waiting - count;
  const why = !(data.connected && data.webhook)
    ? "Connect Brevo first."
    : issue.unknown > 0
      ? "Press “Check with Brevo” below first."
      : !issue.tested
        ? "Send yourself a test of this version first."
        : issue.waiting === 0
          ? issue.sent_to ? "Everyone confirmed has had this one." : "There are no confirmed readers yet."
          : count === 0
            ? "Today's emails are used up. Send the rest tomorrow."
            : null;
  return (
    <div className="border-t border-line pt-4">
      <button
        type="button"
        className={primary}
        disabled={busy !== null || why !== null}
        onClick={async () => {
          const warning = data.trouble ? `${data.trouble} Sending more now could get kakrat.com treated as spam.\n\n` : "";
          if (!window.confirm(`${warning}Send “${issue.subject}” to ${count} readers now? This can't be undone.`)) return;
          await onSend({ id: issue.id, expected: count, despite: Boolean(data.trouble) });
        }}
      >
        {busy === "send" ? "Sending…" : `Send to ${count} readers`}
      </button>
      <p className="mt-2 text-ink-muted">
        {why ?? (later > 0 ? `${later} more go out in the next part, tomorrow.` : "This reaches everyone who has confirmed.")}
      </p>
    </div>
  );
}
