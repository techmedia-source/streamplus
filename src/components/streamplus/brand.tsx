import { useId } from "react";

import type { BrandDot } from "@/lib/brand";
import { cn } from "@/lib/utils";

/** The pay off of the brand: never translated. */
export const BRAND_PAYOFF = "When it\u2019s live, it\u2019s StreamPlus";

const DOT_CLASS: Record<BrandDot, string> = {
  brand: "text-onair",
  onair: "text-onair",
  ready: "text-ready",
  stale: "text-offline",
};

const PRONG_A = "M41 6C41 18.667 44 26.333 50 29";
const PRONG_B = "M59 6C59 18.667 56 26.333 50 29";

/**
 * "La Forcella" on a 100 × 100 grid, as drawn in the visual identity: four forked arms (eight
 * links joining in pairs) around the dot. The lower prong of the right arm is the degraded link.
 */
function Symbol({ dot, degraded }: { dot: BrandDot; degraded: boolean }) {
  const mask = useId();
  return (
    <>
      <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
        <rect width="100" height="100" fill="white" />
        <circle cx="50" cy="50" r="14" fill="black" />
      </mask>
      <g mask={`url(#${mask})`} fill="none" stroke="currentColor" strokeLinecap="round">
        {[0, 90, 180, 270].map((angle) => (
          <g key={angle} transform={`rotate(${angle} 50 50)`}>
            <path d={PRONG_A} strokeWidth="7.5" />
            <path
              d={PRONG_B}
              strokeWidth="7.5"
              className={degraded && angle === 90 ? "text-warn" : undefined}
            />
            <path d="M50 28V35" strokeWidth="9.5" />
          </g>
        ))}
      </g>
      <circle cx="50" cy="50" r="12" fill="currentColor" className={DOT_CLASS[dot]} />
    </>
  );
}

export interface BrandMarkProps {
  dot?: BrandDot | undefined;
  degraded?: boolean | undefined;
  /** Symbol inside the dark rounded square of the app icon; the square is dark in both themes. */
  tile?: boolean | undefined;
  /** State in words for assistive technology; without it the mark is decorative. */
  label?: string | undefined;
  className?: string | undefined;
}

/** The symbol alone: app icon, avatar, and wherever the logo would be narrower than 140 px. */
export function BrandMark({ dot = "brand", degraded = false, tile = false, label, className }: BrandMarkProps) {
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  return (
    <svg
      viewBox="0 0 100 100"
      data-brand-dot={dot}
      data-brand-degraded={degraded ? "" : undefined}
      className={cn("shrink-0 text-text", tile && "theme-dark", className)}
      {...a11y}
    >
      {tile ? (
        <>
          <rect width="100" height="100" rx="20" fill="currentColor" className="text-bg" />
          <g transform="translate(14 14) scale(0.72)">
            <Symbol dot={dot} degraded={degraded} />
          </g>
        </>
      ) : (
        <Symbol dot={dot} degraded={degraded} />
      )}
    </svg>
  );
}

export interface BrandLogoProps {
  dot?: BrandDot | undefined;
  degraded?: boolean | undefined;
  /** With the pay off: only where the logo is at least 320 px wide. */
  payoff?: boolean | undefined;
  /** Read after the name, e.g. the state of the living logo. */
  label?: string | undefined;
  /** Set the width (at least 140 px); the height follows. */
  className?: string | undefined;
}

/**
 * Full logo: symbol, divider, "Stream" Extra Bold, "Plus" Light grey, closed by the red dot.
 * One drawing, so proportions and the alignment of the pay off never change with its size.
 */
export function BrandLogo({ dot = "brand", degraded = false, payoff = false, label, className }: BrandLogoProps) {
  return (
    <svg
      viewBox={payoff ? "0 0 918 206" : "0 0 918 162"}
      role="img"
      aria-label={label ? `StreamPlus · ${label}` : "StreamPlus"}
      data-brand-dot={dot}
      data-brand-degraded={degraded ? "" : undefined}
      className={cn("block h-auto shrink-0 text-text", className)}
    >
      <g transform="scale(1.62)">
        <Symbol dot={dot} degraded={degraded} />
      </g>
      <rect x="210" y="0" width="5" height="162" fill="currentColor" className="text-line" />
      <g fill="currentColor" aria-hidden="true">
        {/* Tracking as in the visual identity: -0.03 em on the name, -0.01 em on the pay off. */}
        <text x="262.9" y="124" fontSize="120" letterSpacing="-3.6">
          <tspan fontWeight="800">Stream</tspan>
          <tspan fontWeight="300" className="text-text-muted">Plus</tspan>
          <tspan fontWeight="800" className="text-onair">.</tspan>
        </text>
        {payoff ? (
          <text x="404.2" y="195" fontSize="35" fontWeight="600" letterSpacing="-0.35">
            <tspan>{BRAND_PAYOFF}</tspan>
            <tspan className="text-onair">.</tspan>
          </text>
        ) : null}
      </g>
    </svg>
  );
}
