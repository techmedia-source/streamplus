import type { OrgRole } from "./roles";
import type { InputRow } from "./live-data";
import { inputStage } from "./inputs";
import { CONNECTION } from "./streamhub";

/** Positions expire independently of the 10-second broadcast-state freshness. */
export const POSITION_MAX_AGE_MS = 10 * 60_000;
export const MAP_STYLES = {
  dark: "https://tiles.stadiamaps.com/styles/alidade_smooth_dark.json",
  light: "https://tiles.stadiamaps.com/styles/alidade_smooth.json",
} as const;
export interface PositionRow { input_id: string; org_id: string; lat: number; lon: number; updated_at: string }
export type MapTone = "onair" | "ready" | "warn" | "offline";
export interface MapUnit { input: InputRow; position: PositionRow | undefined; tone: MapTone }
export function canViewMap(role: OrgRole | undefined) { return role !== undefined && role !== "viewer"; }
export function mapInputs(inputs: readonly InputRow[], role: OrgRole | undefined, mine: ReadonlySet<string>) {
  if (!canViewMap(role)) return [];
  return inputs.filter((i) => role !== "operatore" || mine.has(i.id));
}
export function isCurrentPosition(position: PositionRow | undefined, now: number) {
  if (!position) return false;
  const age = now - Date.parse(position.updated_at);
  return Number.isFinite(age) && age >= 0 && age <= POSITION_MAX_AGE_MS &&
    Number.isFinite(position.lat) && Math.abs(position.lat) <= 90 &&
    Number.isFinite(position.lon) && Math.abs(position.lon) <= 180;
}
/** No marker for a disconnected unit or a position older than ten minutes. */
export function canPlaceUnit(input: Pick<InputRow, "connection_status">, position: PositionRow | undefined, now: number) {
  return input.connection_status !== CONNECTION.disconnected && isCurrentPosition(position, now);
}
export function mapTone(input: InputRow, stale: boolean): MapTone {
  if (stale || input.connection_status === CONNECTION.disconnected) return "offline";
  if (input.quality === "bad" || input.quality === "warn") return "warn";
  const stage = inputStage(input);
  return stage === "live" ? "onair" : stage === "connected" ? "ready" : "offline";
}
