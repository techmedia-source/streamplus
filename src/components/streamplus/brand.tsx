import type { BrandDot } from "@/lib/brand";
import { cn } from "@/lib/utils";

import { ORBIT_INNER, ORBIT_INNER_SMALL, ORBIT_OUTER, ORBIT_OUTER_SMALL } from "./brand-paths";

/** The pay off of the brand: never translated. */
export const BRAND_PAYOFF = "When it\u2019s live, it\u2019s StreamPlus";

const DOT_CLASS: Record<BrandDot, string> = {
  brand: "text-onair",
  onair: "text-onair",
  ready: "text-ready",
  stale: "text-offline",
};

/**
 * "Orbita" on a 100 × 100 grid, exactly as in the owner's SVG files: two arcs that thicken as
 * they turn and close on the dot, open at the bottom right. The outer arc keeps the text colour;
 * the inner one is grey, and turns to the warning colour when a link is degraded. With stale
 * data everything is grey. The ring around the dot is the background colour.
 */
function Symbol({ dot, degraded, small }: { dot: BrandDot; degraded: boolean; small: boolean }) {
  const stale = dot === "stale";
  const start = small ? 2 : 1;
  return (
    <g transform="rotate(-90 50 50)">
      <g fill="currentColor" className={stale ? "text-offline" : undefined}>
        <path d={small ? ORBIT_OUTER_SMALL : ORBIT_OUTER} />
        <circle cx="50" cy="90" r="5" />
        <circle cx="10" cy="50" r={start} />
      </g>
      <g
        fill="currentColor"
        className={stale ? "text-offline" : degraded ? "text-warn" : "text-brand-arc"}
      >
        <path d={small ? ORBIT_INNER_SMALL : ORBIT_INNER} />
        <circle cx="50" cy="74" r="4.5" />
        <circle cx="26" cy="50" r={start} />
      </g>
      <circle
        cx="50"
        cy="50"
        r="12"
        fill="currentColor"
        strokeWidth="4"
        className={cn("stroke-bg", DOT_CLASS[dot])}
      />
    </g>
  );
}

export interface BrandMarkProps {
  dot?: BrandDot | undefined;
  degraded?: boolean | undefined;
  /** Symbol inside the dark rounded square of the app icon; the square is dark in both themes. */
  tile?: boolean | undefined;
  /** Drawn at 32 px or less: the version whose arcs start thicker. */
  small?: boolean | undefined;
  /** State in words for assistive technology; without it the mark is decorative. */
  label?: string | undefined;
  className?: string | undefined;
}

/** The symbol alone: app icon, avatar, and wherever the logo would be narrower than 140 px. */
export function BrandMark({
  dot = "brand",
  degraded = false,
  tile = false,
  small = false,
  label,
  className,
}: BrandMarkProps) {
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
          <rect width="100" height="100" rx="22" fill="currentColor" className="text-bg" />
          <g transform="translate(14 14) scale(0.72)">
            <Symbol dot={dot} degraded={degraded} small={small} />
          </g>
        </>
      ) : (
        <Symbol dot={dot} degraded={degraded} small={small} />
      )}
    </svg>
  );
}

export interface BrandLogoProps {
  dot?: BrandDot | undefined;
  degraded?: boolean | undefined;
  /**
   * "vertical" is the main logo, the symbol above the start of the name; "horizontal" is for low
   * bars (app header, sidebar): symbol, divider, name.
   */
  layout?: "vertical" | "horizontal" | undefined;
  /** With the pay off: main logo only, and only where it is at least 320 px wide. */
  payoff?: boolean | undefined;
  /** Read after the name, e.g. the state of the living logo. */
  label?: string | undefined;
  /** Set the width (at least 140 px); the height follows. */
  className?: string | undefined;
}

/**
 * "Stream" Extra Bold, "Plus" Light grey, closed by the red dot; tracking -0.03 em. The dot is
 * drawn, not typed: the full stop of the font changes size with the font file in use.
 */
function Name({ x, y, size, dot }: { x: number; y: number; size: number; dot: [number, number, number] }) {
  return (
    <>
      <text x={x} y={y} fontSize={size} letterSpacing={-0.03 * size}>
        <tspan fontWeight="800">Stream</tspan>
        <tspan fontWeight="300" dx={size / 80} className="text-text-muted">Plus</tspan>
      </text>
      <circle cx={dot[0]} cy={dot[1]} r={dot[2]} className="text-onair" />
    </>
  );
}

/**
 * Full logo, measured on the owner's files (visual identity v1.2). One drawing per layout, so
 * proportions and the alignment of the pay off never change with its size.
 */
export function BrandLogo({
  dot = "brand",
  degraded = false,
  layout = "vertical",
  payoff = false,
  label,
  className,
}: BrandLogoProps) {
  const horizontal = layout === "horizontal";
  return (
    <svg
      viewBox={horizontal ? "0 0 1491 270" : payoff ? "0 0 1500 550" : "0 0 1500 412"}
      role="img"
      aria-label={label ? `StreamPlus · ${label}` : "StreamPlus"}
      data-brand-dot={dot}
      data-brand-degraded={degraded ? "" : undefined}
      data-brand-layout={layout}
      className={cn("block h-auto shrink-0 text-text", className)}
    >
      {horizontal ? (
        <>
          <g transform="translate(-18 2) scale(2.65)">
            <Symbol dot={dot} degraded={degraded} small={false} />
          </g>
          <rect x="330" y="0" width="8" height="270" fill="currentColor" className="text-line" />
          <g fill="currentColor" aria-hidden="true">
            <Name x={418} y={206} size={200} dot={[1477, 194, 13]} />
          </g>
        </>
      ) : (
        <>
          <g transform="translate(-27.5 -22.5) scale(3.6)">
            <Symbol dot={dot} degraded={degraded} small={false} />
          </g>
          <g fill="currentColor" aria-hidden="true">
            <Name x={212} y={408} size={239} dot={[1482, 393.5, 16]} />
            {payoff ? (
              // The dot of the pay off sits under the dot of the name, at the same distance from the "s".
              <>
                <text x="1460" y="536" textAnchor="end" fontSize="70" fontWeight="600" letterSpacing="-0.7">
                  {BRAND_PAYOFF}
                </text>
                <circle cx="1473" cy="530.5" r="5.5" className="text-onair" />
              </>
            ) : null}
          </g>
        </>
      )}
    </svg>
  );
}
