"use client";

import { useState } from "react";

export function CopyCitation({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copy this citation:", text);
    }
  }

  return (
    <button type="button" onClick={copy} aria-live="polite" className="text-ink underline decoration-accent underline-offset-2 hover:text-accent">
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
