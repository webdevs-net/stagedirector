import { Children, type ReactNode } from "react";

/**
 * Heads-up banners that need no action from you: one shows as it is; two or more fold into a single line
 * ("3 things to know") that opens to the full banners. Anything that needs a person's answer stays outside.
 */
export function FoldedBanners({ children }: { children: ReactNode }) {
  const items = Children.toArray(children).filter(Boolean);
  if (items.length === 0) return null;
  if (items.length === 1) return <>{items}</>;
  return (
    <details className="rounded-xl border border-line bg-card">
      <summary className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 px-5 font-medium">
        <span>{items.length} things to know</span>
        <span className="text-sm text-muted">Show</span>
      </summary>
      <div className="flex flex-col gap-3 px-3 pb-3">{items}</div>
    </details>
  );
}
