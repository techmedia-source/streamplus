import { isStale } from "./freshness";
import { CHANNEL, CONNECTION, RECORDER } from "./streamhub";

/** An Agent that has not reported for this long is shown as unreachable. */
export const AGENT_OFFLINE_AFTER_MS = 15_000;
/** A preview image older than this is replaced by the placeholder. */
export const PREVIEW_MAX_AGE_MS = 15_000;
/** Multiviewer layouts offered from 1024 px: 2x2, 3x3 and 4x4. */
export const GRID_SIZES = [2, 3, 4] as const;
export type GridSize = (typeof GRID_SIZES)[number];
export const DEFAULT_GRID_SIZE: GridSize = 3;

/** Where an input stands, in the order the Dirette screen lists them. */
export type InputStage = "live" | "connected" | "connecting" | "free";
export const STAGE_ORDER: readonly InputStage[] = ["live", "connected", "connecting", "free"];

interface StatusCodes {
  connection_status: number;
  channel_status: number;
}

export function inputStage({ connection_status, channel_status }: StatusCodes): InputStage {
  if (connection_status === CONNECTION.connected) {
    return channel_status === CHANNEL.running || channel_status === CHANNEL.error
      ? "live"
      : "connected";
  }
  if (
    connection_status === CONNECTION.connecting ||
    connection_status === CONNECTION.disconnecting
  ) {
    return "connecting";
  }
  return "free";
}

/** A unit on its way out is listed with the ones in transition, with its own label. */
export function isLeaving({ connection_status }: Pick<StatusCodes, "connection_status">): boolean {
  return connection_status === CONNECTION.disconnecting;
}

export type RecordingState = "on" | "off" | "error";

export function recordingState(recorderStatus: number): RecordingState {
  if (recorderStatus === RECORDER.on || recorderStatus === RECORDER.running) return "on";
  if (recorderStatus === RECORDER.error) return "error";
  return "off";
}

interface Named {
  custom_name: string | null;
  display_name: string | null;
  hub_index: number;
}

/** The name the newsroom gave the input, else the one the unit reports, else its slot. */
export function inputName({ custom_name, display_name, hub_index }: Named): string {
  return custom_name?.trim() || display_name?.trim() || inputSlot(hub_index);
}

export function inputSlot(hubIndex: number): string {
  return `IN ${hubIndex}`;
}

/** Live first, then connected, connecting and free; inside a group by name, then by slot. */
export function sortInputs<T extends StatusCodes & Named>(inputs: readonly T[]): T[] {
  return [...inputs].sort(
    (a, b) =>
      STAGE_ORDER.indexOf(inputStage(a)) - STAGE_ORDER.indexOf(inputStage(b)) ||
      inputName(a).localeCompare(inputName(b), undefined, { numeric: true }) ||
      a.hub_index - b.hub_index,
  );
}

export interface InputFilters {
  /** StreamHub to show; undefined shows all. */
  hubId?: string | undefined;
  stage?: InputStage | undefined;
  /** Only the inputs assigned to the signed-in person. */
  mineOnly?: boolean | undefined;
}

export function filterInputs<T extends StatusCodes & { id: string; streamhub_id: string }>(
  inputs: readonly T[],
  { hubId, stage, mineOnly }: InputFilters,
  mine: ReadonlySet<string>,
): T[] {
  return inputs.filter(
    (input) =>
      (!hubId || input.streamhub_id === hubId) &&
      (!stage || inputStage(input) === stage) &&
      (!mineOnly || mine.has(input.id)),
  );
}

export function isInputStage(value: unknown): value is InputStage {
  return typeof value === "string" && (STAGE_ORDER as readonly string[]).includes(value);
}

/** Installed (it reported at least once) and silent for more than 15 seconds. */
export function isAgentUnreachable(lastSeenAt: number | null, now: number): boolean {
  return lastSeenAt !== null && now - lastSeenAt > AGENT_OFFLINE_AFTER_MS;
}

/**
 * Commands are off: no Agent ever reported, or it has been silent past the Agent limit. Mirror
 * of `private.hub_agent_offline`, which makes the database refuse those commands (`agent_offline`).
 */
export function isAgentOffline(lastSeenAt: number | null, now: number): boolean {
  return lastSeenAt === null || now - lastSeenAt > AGENT_OFFLINE_AFTER_MS;
}

/** How the data of one StreamHub reaches the app. */
export type HubLinkState =
  | "ok"
  /** No Agent ever reported for this StreamHub. */
  | "not_installed"
  | "agent_unreachable"
  /** The Agent reported but has not completed its first poll of StreamHub yet. */
  | "agent_starting"
  /** The Agent is alive but its polls of StreamHub do not succeed. */
  | "hub_unreachable"
  /** The Agent is alive but StreamHub refuses its API key. */
  | "hub_auth_error";
export type StaleReason = Exclude<HubLinkState, "ok">;

export interface AgentPulse {
  streamhub_id: string;
  last_seen_at: string | null;
  last_poll_at: string | null;
  hub_status: string | null;
}

export interface HubLink {
  state: HubLinkState;
  /** Time of the last successful poll: the freshness of every input of the StreamHub. */
  dataAt: number | null;
  lastSeenAt: number | null;
}

const epoch = (value: string | null) => (value ? new Date(value).getTime() : null);

/** The Agent of a StreamHub: the one that reported last when there are several. */
export function agentOfHub<T extends AgentPulse>(agents: readonly T[], hubId: string): T | undefined {
  return agents
    .filter((agent) => agent.streamhub_id === hubId)
    .sort((a, b) => (epoch(b.last_seen_at) ?? 0) - (epoch(a.last_seen_at) ?? 0))[0];
}

/**
 * Freshness of a StreamHub: its inputs are current while the last successful poll is at most
 * 10 seconds old. Past that, the reason is the Agent when it has been silent as long, StreamHub
 * otherwise.
 */
export function hubLink(agent: AgentPulse | undefined, now: number): HubLink {
  const lastSeenAt = epoch(agent?.last_seen_at ?? null);
  const dataAt = epoch(agent?.last_poll_at ?? null);
  if (!agent || lastSeenAt === null) return { state: "not_installed", dataAt, lastSeenAt: null };
  if (dataAt !== null && !isStale(dataAt, now)) return { state: "ok", dataAt, lastSeenAt };
  if (isStale(lastSeenAt, now)) return { state: "agent_unreachable", dataAt, lastSeenAt };
  if (dataAt === null && agent.hub_status === null) {
    return { state: "agent_starting", dataAt, lastSeenAt };
  }
  return {
    state: agent.hub_status === "auth_error" ? "hub_auth_error" : "hub_unreachable",
    dataAt,
    lastSeenAt,
  };
}

/** A preview is shown only while its file was written in the last 15 seconds. */
export function isPreviewFresh(previewUpdatedAt: number | null, now: number): boolean {
  return previewUpdatedAt !== null && now - previewUpdatedAt <= PREVIEW_MAX_AGE_MS;
}

/** Where the preview of an input lives in the private `previews` bucket. */
export const PREVIEW_BUCKET = "previews";
export function previewPath(orgId: string, inputId: string): string {
  return `${orgId}/${inputId}.jpg`;
}

/** Index reached from `index` with an arrow, Home or End key in a grid read row by row. */
export function moveInGrid(index: number, key: string, columns: number, count: number): number {
  if (count <= 0) return 0;
  const cols = Math.max(1, columns);
  const last = count - 1;
  const current = Math.min(Math.max(index, 0), last);
  switch (key) {
    case "ArrowRight":
      return Math.min(current + 1, last);
    case "ArrowLeft":
      return Math.max(current - 1, 0);
    case "ArrowDown":
      return current + cols <= last ? current + cols : current;
    case "ArrowUp":
      return current - cols >= 0 ? current - cols : current;
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return current;
  }
}
