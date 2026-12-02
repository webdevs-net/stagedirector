"use client";

import { useEffect, useState } from "react";
import { formatLocal } from "@/lib/localTime";

/** A time in the viewer's own time zone ("2:06 PM"). Empty until the browser has formatted it (the server's zone is not theirs). */
export function LocalTime({ value, className }: { value: string | number | null | undefined; className?: string }) {
  const [text, setText] = useState("");
  useEffect(() => { setText(formatLocal(value)); }, [value]);
  const iso = typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : undefined;
  return <time dateTime={iso} className={className} suppressHydrationWarning>{text}</time>;
}
