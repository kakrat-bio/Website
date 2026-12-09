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
  if (caws.length === 0)
    return (
      <p className="rounded-sm border border-dashed border-line px-4 py-6 text-center text-sm text-ink-muted">
        The first caws are being read. Yours could be among them.
      </p>
    );

  return (
    <ul className="grid gap-5 sm:grid-cols-2">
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
