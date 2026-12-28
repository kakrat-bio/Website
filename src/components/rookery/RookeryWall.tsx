"use client";

import { Fragment, useEffect, useState } from "react";
import { LikeButton } from "@/components/article/LikeButton";
import { ShareButton } from "@/components/article/ShareButton";
import { HOUSE_CAW } from "@/lib/rookery/house";
import { initials } from "@/lib/rookery/card";
import { SITE_URL } from "@/lib/seo/constants";

/** The approved caws on /rookery, loaded from /api/caws (functions/api/caws). */

export type Caw = {
  id: number;
  name: string;
  about: string;
  body: string;
  profile_url: string | null;
  has_photo: number;
  has_card: number;
  approved_at: string;
  created_at: string;
};

/** The day a caw was sent, in India time, e.g. "20 Dec 2026". */
export function sentOn(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

function linkLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Link";
  }
}

/** The page a caw's Share button links to; functions/rookery/caw.ts gives it the caw's own preview card. */
export function cawShareUrl(id: number | string): string {
  return `${SITE_URL}/rookery/caw?id=${id}`;
}

function Footer({
  shareId,
  likeId,
  name,
  photo,
  about,
  profileUrl,
  image,
}: {
  shareId: number | string;
  likeId: number | "kakrat";
  name: string;
  photo: string | null;
  about: string;
  profileUrl?: string | null;
  image?: string;
}) {
  return (
    <div className="mt-auto flex flex-wrap items-center gap-3 pt-5">
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt={name} width={44} height={44} loading="lazy" className="h-11 w-11 shrink-0 rounded-full object-cover" />
      ) : (
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-line text-sm font-medium text-ink-muted">
          {initials(name)}
        </span>
      )}
      <div className="min-w-0 flex-1 basis-40 text-sm [overflow-wrap:anywhere]">
        <p className="font-medium text-ink">{name}</p>
        <p className="text-ink-muted">
          {about}
          {profileUrl && (
            <>
              {" · "}
              <a href={profileUrl} target="_blank" rel="nofollow ugc noopener noreferrer" className="underline underline-offset-2 hover:text-ink">
                {/* A long address breaks at a dot when it doesn't fit on a phone. */}
                {linkLabel(profileUrl).split(".").map((part, i) => (
                  <Fragment key={i}>
                    {i > 0 && (
                      <>
                        <wbr />.
                      </>
                    )}
                    {part}
                  </Fragment>
                ))}
              </a>
            </>
          )}
        </p>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1 self-end">
        <LikeButton cawId={likeId} size="medium" />
        <ShareButton url={cawShareUrl(shareId)} title={`${name} on The Rookery, Kakrat`} label={`Share ${name}'s caw`} image={image} small />
      </div>
    </div>
  );
}

export function HouseCawItem() {
  return (
    <li className="flex min-w-0 flex-col rounded-sm border border-line bg-surface p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">From Kakrat</p>
      <p className="mt-2 whitespace-pre-line text-ink [overflow-wrap:anywhere]">{HOUSE_CAW.body}</p>
      <Footer shareId={HOUSE_CAW.id} likeId={HOUSE_CAW.id} name={HOUSE_CAW.name} photo={HOUSE_CAW.photo} about={HOUSE_CAW.about} image={HOUSE_CAW.card} />
    </li>
  );
}

export function CawItem({ caw: c }: { caw: Caw }) {
  const sent = c.created_at ? sentOn(c.created_at) : "";
  return (
    <li className="flex min-w-0 flex-col rounded-sm border border-line bg-surface p-5">
      {sent && (
        <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">
          <time dateTime={c.created_at}>{sent}</time>
        </p>
      )}
      <p className={`${sent ? "mt-2 " : ""}whitespace-pre-line text-ink [overflow-wrap:anywhere]`}>{c.body}</p>
      <Footer
        shareId={c.id}
        likeId={c.id}
        name={c.name}
        photo={c.has_photo ? `/api/caws/photo?id=${c.id}` : null}
        about={c.about}
        profileUrl={c.profile_url}
        image={c.has_card ? `/api/caws/card?id=${c.id}&download=1` : undefined}
      />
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
    <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2">
      <HouseCawItem />
      {caws.length === 0 && (
        <li className="flex items-center justify-center rounded-sm border border-dashed border-line px-4 py-6 text-center text-sm text-ink-muted">
          The first caws from readers are being read. Yours could be among them.
        </li>
      )}
      {caws.map((c) => (
        <CawItem key={c.id} caw={c} />
      ))}
    </ul>
  );
}
