import { inputStage } from "./inputs";

/**
 * The living logo: the dot at the centre of the symbol follows the state of the organization.
 * "brand" is the plain logo (red dot), used wherever no state is known.
 */
export type BrandDot = "brand" | "ready" | "onair" | "stale";

export interface BrandState {
  dot: BrandDot;
  /** The inner arc of the symbol turns to the warning colour: a feed lost quality. */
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
 * State of the organization shown by the logo: the one rule, in order of priority.
 * 1. Data of every StreamHub is not current: grey.
 * Otherwise only the StreamHubs with current data count:
 * 2. A live feed lost quality: red with the amber inner arc.
 * 3. A live feed is on air: red.
 * 4. An input is connected and ready: green.
 * With no StreamHub, or nothing connected, the logo stays plain.
 */
export function brandState(
  hubIds: readonly string[],
  inputs: readonly BrandInput[],
  isHubCurrent: (hubId: string) => boolean,
): BrandState {
  if (hubIds.length === 0) return BRAND_DEFAULT;
  const hubs = new Set(hubIds.filter(isHubCurrent));
  if (hubs.size === 0) return { dot: "stale", degraded: false };
  const stages = inputs.filter((input) => hubs.has(input.streamhub_id)).map((input) => ({
    stage: inputStage(input),
    degraded: input.quality === "warn" || input.quality === "bad",
  }));
  const live = stages.filter((input) => input.stage === "live");
  if (live.some((input) => input.degraded)) return { dot: "onair", degraded: true };
  if (live.length > 0) return { dot: "onair", degraded: false };
  if (stages.some((input) => input.stage === "connected")) return { dot: "ready", degraded: false };
  return BRAND_DEFAULT;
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
