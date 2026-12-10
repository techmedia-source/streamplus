import { inputStage } from "./inputs";

/**
 * The living logo: the dot at the centre of the symbol follows the state of the organization.
 * "brand" is the plain logo (red dot), used wherever no state is known.
 */
export type BrandDot = "brand" | "ready" | "onair" | "stale";

export interface BrandState {
  dot: BrandDot;
  /** One arm of the symbol turns to the warning colour: a live or connected input lost quality. */
  degraded: boolean;
}

export const BRAND_DEFAULT: BrandState = { dot: "brand", degraded: false };

export type BrandLabelKey =
  | "brand.state.degraded"
  | "brand.state.onair"
  | "brand.state.ready"
  | "brand.state.stale";

interface BrandInput {
  streamhub_id: string;
  connection_status: number;
  channel_status: number;
  quality: string | null;
}

/**
 * State of the organization shown by the logo. Only StreamHubs whose data is current count:
 * with StreamHubs but no current data the dot is grey; with no StreamHub the logo stays plain.
 * On air wins over ready; a degraded link is shown on top of either.
 */
export function brandState(
  hubIds: readonly string[],
  inputs: readonly BrandInput[],
  isHubCurrent: (hubId: string) => boolean,
): BrandState {
  if (hubIds.length === 0) return BRAND_DEFAULT;
  const current = new Set(hubIds.filter(isHubCurrent));
  if (current.size === 0) return { dot: "stale", degraded: false };
  let onAir = false;
  let degraded = false;
  for (const input of inputs) {
    if (!current.has(input.streamhub_id)) continue;
    const stage = inputStage(input);
    if (stage === "live") onAir = true;
    if ((stage === "live" || stage === "connected") && (input.quality === "warn" || input.quality === "bad")) {
      degraded = true;
    }
  }
  return { dot: onAir ? "onair" : "ready", degraded };
}

/** The state in words, most serious first; null for the plain logo. */
export function brandLabelKey(state: BrandState): BrandLabelKey | null {
  if (state.dot === "brand") return null;
  if (state.dot === "stale") return "brand.state.stale";
  if (state.degraded) return "brand.state.degraded";
  return state.dot === "onair" ? "brand.state.onair" : "brand.state.ready";
}

/** Browser-tab icon for a state: one static file per state in `public/`. */
export function brandIconHref(state: BrandState): string {
  if (state.dot === "brand") return "/favicon.svg";
  if (state.dot === "stale") return "/favicon-stale.svg";
  return `/favicon-${state.dot}${state.degraded ? "-degraded" : ""}.svg`;
}
