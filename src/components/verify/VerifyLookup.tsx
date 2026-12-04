"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const ID_PATTERN = /^KKR-C-\d{4}-\d{4}$/;

/** Sends the visitor to /verify/<ID>. Unknown IDs land on the site's 404 page. */
export function VerifyLookup() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  return (
    <form
      className="flex flex-col gap-3 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        const id = value.trim().toUpperCase().replace(/\s+/g, "");
        if (!ID_PATTERN.test(id)) {
          setError("That doesn't look like a Kakrat certificate ID, for example KKR-C-2026-0001.");
          return;
        }
        router.push(`/verify/${id}`);
      }}
    >
      <label htmlFor="cert-id" className="sr-only">
        Certificate ID
      </label>
      <input
        id="cert-id"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError("");
        }}
        placeholder="KKR-C-2026-0001"
        autoComplete="off"
        className="flex-1 rounded-sm border border-line bg-surface px-3 py-2 font-mono text-ink"
      />
      <button
        type="submit"
        className="rounded-sm bg-accent px-5 py-2 font-medium text-white hover:opacity-90"
      >
        Verify
      </button>
      {error && (
        <p role="alert" className="text-sm text-accent sm:basis-full">
          {error}
        </p>
      )}
    </form>
  );
}
