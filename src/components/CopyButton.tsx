"use client";

import { useState } from "react";

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard?.writeText(text).catch(() => {});
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="min-h-11 rounded-lg bg-blue px-5 text-[17px] font-semibold text-white hover:bg-blue-ink"
    >
      {done ? "Copied" : label}
    </button>
  );
}
