"use client";

import { useEffect, useState } from "react";

/** The approved caws on /rookery, loaded from /api/caws (functions/api/caws). */

type Caw = {
  id: number;
  name: string;
  about: string;
  body: string;
  profile_url: string | null;
  has_photo: number;
  approved_at: string;
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function linkLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Link";
  }
}

/**
 * Kakrat's own caw, pinned first so visitors see what a caw looks like.
 * Written by Kakrat, so it never goes through the form (whose declarations are
 * for outside writers). To change or remove it, edit this constant.
 */
const HOUSE_CAW = {
  name: "Kakratian",
  about: "Kakrat's own crow, Bengaluru",
  body: 'Every Indian office pantry runs on one unwritten law: whoever finishes the milk never buys the milk. We built UPI, landed near the Moon\'s south pole and gave a billion people a digital ID, yet no system can tell us who drank the last of the toned milk at 4:15 pm. I have a theory. It\'s the same person who replies-all "Noted."',
  photo: "/brand/kakrat-mark-64.png",
};

function HouseCaw() {
  return (
    <li className="flex flex-col rounded-sm border border-line bg-surface p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">From Kakrat</p>
      <p className="mt-2 whitespace-pre-line break-words text-ink">{HOUSE_CAW.body}</p>
      <div className="mt-auto flex items-center gap-3 pt-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={HOUSE_CAW.photo} alt="Kakrat's crow" width={44} height={44} className="h-11 w-11 shrink-0 rounded-full object-cover" />
        <div className="min-w-0 text-sm">
          <p className="font-medium text-ink">{HOUSE_CAW.name}</p>
          <p className="text-ink-muted">{HOUSE_CAW.about}</p>
        </div>
      </div>
    </li>
  );
}

export function RookeryWall() {
  const [caws, setCaws] = useState<Caw[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/caws")
      .then((r) => r.json())
      .then((d: { ok?: boolean; caws?: Caw[] }) => {
        if (!live) return;
        if (d.ok) setCaws(d.caws ?? []);
        else setFailed(true);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  if (failed) return <p className="text-sm text-ink-muted">The Rookery couldn&apos;t be loaded just now. Please try again later.</p>;
  if (!caws) return <p className="text-sm text-ink-muted">Loading the caws…</p>;
  return (
    <ul className="grid gap-5 sm:grid-cols-2">
      <HouseCaw />
      {caws.length === 0 && (
        <li className="flex items-center justify-center rounded-sm border border-dashed border-line px-4 py-6 text-center text-sm text-ink-muted">
          The first caws from readers are being read. Yours could be among them.
        </li>
      )}
      {caws.map((c) => (
        <li key={c.id} className="flex flex-col rounded-sm border border-line bg-surface p-5">
          <p className="whitespace-pre-line break-words text-ink">{c.body}</p>
          <div className="mt-auto flex items-center gap-3 pt-5">
            {c.has_photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/caws/photo?id=${c.id}`}
                alt={c.name}
                width={44}
                height={44}
                loading="lazy"
                className="h-11 w-11 shrink-0 rounded-full object-cover"
              />
            ) : (
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-line text-sm font-medium text-ink-muted">
                {initials(c.name)}
              </span>
            )}
            <div className="min-w-0 text-sm">
              <p className="font-medium text-ink">{c.name}</p>
              <p className="text-ink-muted">
                {c.about}
                {c.profile_url && (
                  <>
                    {" · "}
                    <a href={c.profile_url} target="_blank" rel="nofollow ugc noopener noreferrer" className="underline underline-offset-2 hover:text-ink">
                      {linkLabel(c.profile_url)}
                    </a>
                  </>
                )}
              </p>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
