"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CawItem, HouseCawItem, type Caw } from "./RookeryWall";

type State = { kind: "loading" } | { kind: "house" } | { kind: "caw"; caw: Caw } | { kind: "missing" };

/** One caw, from ?id= (or ?id=kakrat for Kakrat's own), for /rookery/caw. */
export function SingleCaw() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let live = true;
    (async (): Promise<State> => {
      const id = new URLSearchParams(window.location.search).get("id") ?? "";
      if (id === "kakrat") return { kind: "house" };
      if (!/^\d{1,9}$/.test(id)) return { kind: "missing" };
      try {
        const d = (await (await fetch(`/api/caws?id=${id}`)).json()) as { ok?: boolean; caw?: Caw };
        return d.ok && d.caw ? { kind: "caw", caw: d.caw } : { kind: "missing" };
      } catch {
        return { kind: "missing" };
      }
    })().then((next) => live && setState(next));
    return () => {
      live = false;
    };
  }, []);

  return (
    <>
      {state.kind === "loading" && <p className="text-sm text-ink-muted">Loading the caw…</p>}
      {state.kind === "missing" && (
        <p className="text-ink">This caw isn&apos;t on the wall any more, but plenty of others are.</p>
      )}
      {(state.kind === "house" || state.kind === "caw") && (
        <ul className="text-lg">{state.kind === "house" ? <HouseCawItem /> : <CawItem caw={state.caw} />}</ul>
      )}
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/rookery" className="inline-flex items-center rounded-sm border border-line px-5 py-3 text-base text-ink hover:bg-line/50">
          Read more caws
        </Link>
        <Link href="/rookery/send" className="inline-flex items-center rounded-sm bg-ink px-5 py-3 text-base font-medium text-paper hover:opacity-90">
          Send your caw
        </Link>
      </div>
    </>
  );
}
