"use client";

import { useCallback, useEffect, useState } from "react";
import { drawCawCard } from "@/lib/rookery/card";

/**
 * Moderation for The Rookery at /admin/caws. Talks to /api/caws/admin, which
 * remembers a signed-in browser for 30 days (functions/api/caws/session.ts).
 */

type Caw = {
  id: number;
  name: string;
  email: string;
  about: string;
  body: string;
  profile_url: string | null;
  photo: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  has_card?: number;
};
type Status = Caw["status"];
const TABS: Status[] = ["pending", "approved", "rejected"];

const inputClass = "w-full rounded-sm border border-line bg-paper px-3 py-2 text-sm text-ink";

function wordCount(t: string) {
  const s = t.trim();
  return s ? s.split(/\s+/).length : 0;
}

function CawCard({
  caw,
  busy,
  onAct,
}: {
  caw: Caw;
  busy: boolean;
  onAct: (action: string, extra?: Record<string, unknown>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [e, setE] = useState({ name: caw.name, about: caw.about, body: caw.body, profileUrl: caw.profile_url ?? "" });
  const [removePhoto, setRemovePhoto] = useState(false);
  const set = (k: keyof typeof e) => (ev: { target: { value: string } }) => setE((s) => ({ ...s, [k]: ev.target.value }));
  const btn = "rounded-sm border border-line px-3 py-1.5 text-xs text-ink disabled:opacity-50";

  return (
    <li className="rounded-sm border border-line bg-surface p-4 text-sm">
      <p className="text-xs text-ink-muted">
        {new Date(caw.created_at).toLocaleString("en-IN")} ·{" "}
        <a href={`mailto:${caw.email}`} className="text-accent hover:underline">{caw.email}</a>
      </p>
      {editing ? (
        <div className="mt-3 space-y-3">
          <input className={inputClass} value={e.name} onChange={set("name")} aria-label="Name" />
          <input className={inputClass} value={e.about} onChange={set("about")} aria-label="Who they are" />
          <textarea className={inputClass} rows={6} value={e.body} onChange={set("body")} aria-label="Caw" />
          <p className="text-right text-xs text-ink-muted">{wordCount(e.body)} words</p>
          <input className={inputClass} value={e.profileUrl} onChange={set("profileUrl")} aria-label="Link" placeholder="https://" />
          {caw.photo && (
            <label className="flex items-center gap-2 text-xs text-ink">
              <input type="checkbox" checked={removePhoto} onChange={(ev) => setRemovePhoto(ev.target.checked)} />
              Remove the photo
            </label>
          )}
          <div className="flex gap-3">
            <button
              type="button"
              disabled={busy}
              className="rounded-sm bg-ink px-3 py-1.5 text-xs font-medium text-paper disabled:opacity-50"
              onClick={() => {
                onAct("edit", { ...e, removePhoto });
                setEditing(false);
              }}
            >
              Save changes
            </button>
            <button type="button" className={btn} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-3 whitespace-pre-line text-ink [overflow-wrap:anywhere]">{caw.body}</p>
          <p className="mt-1 text-right text-xs text-ink-muted">{wordCount(caw.body)} words</p>
          <div className="mt-3 flex items-center gap-3">
            {caw.photo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={caw.photo} alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-full object-cover" />
            )}
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="font-medium text-ink">{caw.name}</p>
              <p className="text-ink-muted">{caw.about}</p>
              {caw.profile_url && (
                <a href={caw.profile_url} target="_blank" rel="noopener noreferrer" className="break-all text-accent hover:underline">
                  {caw.profile_url}
                </a>
              )}
            </div>
          </div>
        </>
      )}
      {!editing && caw.status === "approved" && (
        <p className="mt-3 text-xs text-ink-muted">
          Share card:{" "}
          {caw.has_card ? (
            <>
              <a href={`/api/caws/card?id=${caw.id}&v=${caw.body.length}-${caw.name.length}`} target="_blank" rel="noopener" className="text-accent hover:underline">ready (view)</a>
              {" · "}
              <a href={`/rookery/caw?id=${caw.id}`} target="_blank" rel="noopener" className="text-accent hover:underline">share page</a>
            </>
          ) : (
            "missing"
          )}
          {" · "}
          <button type="button" disabled={busy} onClick={() => onAct("redraw")} className="text-accent hover:underline disabled:opacity-50">
            {caw.has_card ? "redraw" : "make it"}
          </button>
        </p>
      )}
      {!editing && (
        <div className="mt-4 flex flex-wrap gap-3">
          {caw.status !== "approved" && (
            <button type="button" disabled={busy} onClick={() => onAct("approve")} className="rounded-sm bg-ink px-3 py-1.5 text-xs font-medium text-paper disabled:opacity-50">
              Approve and publish
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => setEditing(true)} className={btn}>Edit</button>
          {caw.status !== "rejected" && (
            <button type="button" disabled={busy} onClick={() => onAct("reject")} className={btn}>
              {caw.status === "approved" ? "Take down" : "Reject"}
            </button>
          )}
          {caw.status !== "pending" && (
            <button type="button" disabled={busy} onClick={() => onAct("reset")} className={btn}>Move back to pending</button>
          )}
          <button type="button" disabled={busy} onClick={() => onAct("delete")} className="px-3 py-1.5 text-xs text-ink-muted hover:text-accent disabled:opacity-50">
            Delete
          </button>
        </div>
      )}
    </li>
  );
}

export function CawsAdmin() {
  const [secret, setSecret] = useState("");
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Status>("pending");
  const [caws, setCaws] = useState<Caw[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (status: Status) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/caws/admin?status=${status}`, { cache: "no-store" });
      if (res.status === 401) return setUnlocked(false);
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; caws?: Caw[] };
      if (!res.ok || !data.ok) throw new Error(data.error || "Could not load caws.");
      setCaws(data.caws ?? []);
      setUnlocked(true);
    } catch (err) {
      setUnlocked((u) => u ?? false);
      setError(err instanceof Error ? err.message : "Could not load caws.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens the page if this browser is already signed in
    void load("pending");
  }, [load]);

  async function signIn() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/caws/admin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "login", password: secret }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || "Could not sign in.");
      setSecret("");
      await load(tab);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    setError(null);
    try {
      const res = await fetch("/api/caws/admin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
      if (!res.ok) throw new Error();
      setCaws([]);
      setUnlocked(false);
    } catch {
      setError("Could not sign out. Please try again.");
    }
  }

  async function post(id: number, action: string, extra: Record<string, unknown> = {}) {
    const res = await fetch("/api/caws/admin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, action, ...extra }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) throw new Error(data.error || "Action failed.");
  }

  /** Draws the caw's share card in this browser and stores it (see src/lib/rookery/card.ts). */
  async function makeCard(c: Pick<Caw, "id" | "name" | "about" | "body" | "photo">) {
    const card = await drawCawCard({ name: c.name, about: c.about, body: c.body, photo: c.photo });
    await post(c.id, "card", { card });
  }

  async function act(id: number, action: string, extra: Record<string, unknown> = {}) {
    if (action === "delete" && !window.confirm("Delete this caw permanently?")) return;
    const caw = caws.find((c) => c.id === id);
    setBusy(id);
    setError(null);
    try {
      if (action === "redraw") {
        if (caw) await makeCard(caw);
        await load(tab);
        return;
      }
      await post(id, action, extra);
      if (action === "edit") {
        // An edit clears the card on the server; draw a fresh one if the caw is live.
        if (caw?.status === "approved") {
          await makeCard({
            id,
            name: String(extra.name ?? caw.name),
            about: String(extra.about ?? caw.about),
            body: String(extra.body ?? caw.body),
            photo: extra.removePhoto === true ? null : caw.photo,
          }).catch(() => setError("Saved, but the share card couldn't be drawn. Use \"make it\" to try again."));
        }
        await load(tab);
      } else {
        if (action === "approve" && caw) {
          await makeCard(caw).catch(() =>
            setError("Approved, but the share card couldn't be drawn. Open the Approved tab and use \"make it\"."),
          );
        }
        setCaws((list) => list.filter((c) => c.id !== id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(null);
    }
  }

  /** Copies every caw (all tabs) to the Caws tab of the "Kakrat subscribers" Google Sheet. */
  async function copyToSheet() {
    setError(null);
    setNote(null);
    setSyncing(true);
    try {
      const res = await fetch("/api/caws/admin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "sheet" }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; count?: number };
      if (!res.ok || !data.ok) throw new Error(data.error || "Couldn't copy the caws to the sheet.");
      setNote(`Sent all ${data.count} caws to the sheet's Caws tab. Missing rows are added and any wrong Status is corrected.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't copy the caws to the sheet.");
    } finally {
      setSyncing(false);
    }
  }

  async function makeMissingCards() {
    const missing = caws.filter((c) => !c.has_card);
    setError(null);
    for (const c of missing) {
      setBusy(c.id);
      try {
        await makeCard(c);
      } catch {
        setError(`The share card for "${c.name}" couldn't be made.`);
      }
    }
    setBusy(null);
    await load(tab);
  }

  if (unlocked === null) return <p className="text-sm text-ink-muted">Loading…</p>;
  if (!unlocked) {
    return (
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          void signIn();
        }}
        className="max-w-sm space-y-4"
      >
        <label className="block text-sm font-medium text-ink" htmlFor="admin-secret">Password</label>
        <input
          id="admin-secret"
          type="password"
          value={secret}
          onChange={(ev) => setSecret(ev.target.value)}
          className="w-full rounded-sm border border-line bg-surface px-3 py-2 text-sm text-ink"
          autoComplete="current-password"
          required
        />
        <p className="text-xs text-ink-muted">This browser stays signed in for 30 days.</p>
        {error && <p className="text-sm text-accent">{error}</p>}
        <button type="submit" disabled={loading} className="rounded-sm bg-ink px-4 py-2 text-sm font-medium text-paper disabled:opacity-50">
          {loading ? "Checking…" : "Open"}
        </button>
      </form>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              load(t);
            }}
            className={`rounded-full border px-4 py-1.5 text-sm capitalize ${t === tab ? "border-accent text-ink" : "border-line text-ink-muted hover:text-ink"}`}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "approved" && !loading && caws.some((c) => !c.has_card) && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={makeMissingCards}
          className="mt-4 rounded-sm bg-ink px-3 py-1.5 text-xs font-medium text-paper disabled:opacity-50"
        >
          Make share cards ({caws.filter((c) => !c.has_card).length} missing)
        </button>
      )}
      <p className="mt-4 text-xs text-ink-muted">
        Every approve, take-down, edit and delete is also recorded in the &quot;Kakrat subscribers&quot; Google Sheet
        (Caws tab, with its History, and the Log tab).{" "}
        <button type="button" disabled={syncing} onClick={copyToSheet} className="underline underline-offset-2 hover:text-ink disabled:opacity-50">
          {syncing ? "Copying…" : "Copy all caws to the sheet"}
        </button>
        {" · "}
        <button type="button" onClick={signOut} className="underline underline-offset-2 hover:text-ink">
          Sign out
        </button>
      </p>
      {note && <p className="mt-2 text-sm text-ink-muted">{note}</p>}
      {error && <p className="mt-4 text-sm text-accent">{error}</p>}
      {loading && <p className="mt-6 text-sm text-ink-muted">Loading…</p>}
      {!loading && caws.length === 0 && <p className="mt-6 text-sm text-ink-muted">No {tab} caws right now.</p>}
      <ul className="mt-6 space-y-6">
        {caws.map((c) => (
          <CawCard key={`${c.id}-${c.body.length}-${c.name}`} caw={c} busy={busy === c.id} onAct={(a, x) => act(c.id, a, x)} />
        ))}
      </ul>
    </div>
  );
}
