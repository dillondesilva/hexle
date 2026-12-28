import { useId } from "react";
import { BRAND_GRADIENT_STOPS, HEXLE_MARK_PATHS, HEXLE_MARK_VIEWBOX, PRODUCT_NAME } from "@shared/brand";
import { cn } from "@/lib/utils";

/** The Hexle hexagon mark. Gradient by default; `tone="current"` uses the text colour. */
export function HexleMark({ className, tone = "gradient" }: { className?: string; tone?: "gradient" | "current" }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox={HEXLE_MARK_VIEWBOX} className={cn("h-5 w-auto shrink-0", className)} aria-hidden="true">
      {tone === "gradient" && (
        <defs>
          <linearGradient id={id} x1="0" y1="15" x2="0" y2="210" gradientUnits="userSpaceOnUse">
            {BRAND_GRADIENT_STOPS.map(([offset, color]) => (
              <stop key={offset} offset={offset} stopColor={color} />
            ))}
          </linearGradient>
        </defs>
      )}
      <g fill={tone === "gradient" ? `url(#${id})` : "currentColor"}>
        {HEXLE_MARK_PATHS.map((p, i) => (
          <path key={i} d={p.d} fillRule={p.evenOdd ? "evenodd" : undefined} clipRule={p.evenOdd ? "evenodd" : undefined} />
        ))}
      </g>
    </svg>
  );
}

/** Mark and wordmark side by side, as in the horizontal logo. */
export function HexleLogo({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-display font-medium tracking-tight text-ink-950", className)}>
      <HexleMark className={markClassName} />
      <span>{PRODUCT_NAME}</span>
    </span>
  );
}
