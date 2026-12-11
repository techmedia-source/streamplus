import type { BrandDot } from "@/lib/brand";
import { cn } from "@/lib/utils";
import horizontalDark from "@/assets/streamplus-v12-orizzontale-scuro.png.asset.json";
import horizontalLight from "@/assets/streamplus-v12-orizzontale-chiaro.png.asset.json";
import verticalDark from "@/assets/streamplus-v12-logo-scuro.png.asset.json";
import verticalLight from "@/assets/streamplus-v12-logo-chiaro.png.asset.json";
import payoffDark from "@/assets/streamplus-v12-payoff-scuro.png.asset.json";
import payoffLight from "@/assets/streamplus-v12-payoff-chiaro.png.asset.json";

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
 * The owner's raster artwork supplies the lettering, punctuation, divider and pay off unchanged.
 * Only the symbol is overlaid from the original outlines so its live state can still change.
 * Both theme assets share exactly the same coordinates; nested theme scopes select the artwork.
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
  const art = horizontal
    ? {
        width: 1644,
        height: 430,
        dark: horizontalDark.url,
        light: horizontalLight.url,
        symbol: "translate(81.5 81.5) scale(2.65)",
      }
    : payoff
      ? {
          width: 1618,
          height: 704,
          dark: payoffDark.url,
          light: payoffLight.url,
          symbol: "translate(79 79) scale(3.6)",
        }
      : {
          width: 1618,
          height: 592,
          dark: verticalDark.url,
          light: verticalLight.url,
          symbol: "translate(79 79) scale(3.6)",
        };

  return (
    <svg
      viewBox={`0 0 ${art.width} ${art.height}`}
      role="img"
      aria-label={["StreamPlus", payoff && !horizontal ? `${BRAND_PAYOFF}.` : null, label].filter(Boolean).join(" · ")}
      data-brand-dot={dot}
      data-brand-degraded={degraded ? "" : undefined}
      data-brand-layout={layout}
      data-brand-payoff={payoff && !horizontal ? "" : undefined}
      className={cn("block h-auto shrink-0 overflow-hidden text-text", className)}
    >
      <image
        href={art.dark}
        width={art.width}
        height={art.height}
        style={{ display: "var(--brand-dark-art)" }}
        aria-hidden="true"
      />
      <image
        href={art.light}
        width={art.width}
        height={art.height}
        style={{ display: "var(--brand-light-art)" }}
        aria-hidden="true"
      />
      <g transform={art.symbol}>
        <Symbol dot={dot} degraded={degraded} small={false} />
      </g>
    </svg>
  );
}
