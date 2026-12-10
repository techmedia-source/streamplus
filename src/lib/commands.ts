import { COMMAND, type CommandType, type LiveInfo } from "@/contracts/agent-contract";

import type { InputStage, RecordingState } from "./inputs";
import type { OrgRole } from "./roles";

/** A command expires this long after it was sent (set by the database). */
export const COMMAND_TTL_MS = 15_000;

export type CommandStatus = "queued" | "running" | "done" | "failed" | "expired" | "rejected";

/**
 * What the person sees of a command. A command still queued or running after its expiry is shown
 * as expired even before the Agent or the database says so.
 */
export function commandPhase(
  command: { status: CommandStatus; expires_at: string },
  now: number,
): CommandStatus {
  const waiting = command.status === "queued" || command.status === "running";
  return waiting && now > new Date(command.expires_at).getTime() ? "expired" : command.status;
}

export function isCommandPending(phase: CommandStatus): boolean {
  return phase === "queued" || phase === "running";
}

/** Commands an operator may send, and only on the inputs assigned to them. */
const OPERATOR_COMMANDS: readonly string[] = [
  COMMAND.liveStart,
  COMMAND.liveStop,
  COMMAND.liveSetLatency,
  COMMAND.liveSetBitrate,
];

/**
 * Mirror of the database function `can_command`, used only to hide buttons: owner, admin and
 * regia send everything; an operator live, record and mojo commands on assigned inputs; a viewer
 * nothing. The real check is the INSERT policy on `commands`.
 */
export function canSendCommand(
  role: OrgRole | undefined,
  type: string,
  assigned: boolean,
): boolean {
  if (role === "owner" || role === "admin" || role === "regia") return true;
  if (role !== "operatore" || !assigned) return false;
  return OPERATOR_COMMANDS.includes(type) || type.startsWith("record.") || type.startsWith("mojo.");
}

export interface SliderRange {
  min: number;
  max: number;
  /** Value StreamHub reports now; null when it reports none. */
  value: number | null;
}

/** Controls that make sense for an input in its real, current state. */
export interface InputControls {
  liveStart: boolean;
  liveStop: boolean;
  /** Recording on StreamHub: the command to offer, from the recorder state StreamHub reports. */
  hubRecord: "start" | "stop" | null;
  /** Recording on the unit: StreamHub reports no state for it, so both commands are offered. */
  unitRecord: boolean;
  latency: SliderRange | null;
  bitrate: SliderRange | null;
}

function range(min: number | undefined, max: number | undefined, value: number | undefined) {
  if (min === undefined || max === undefined || !(max > min)) return null;
  return { min, max, value: value === undefined ? null : Math.min(max, Math.max(min, value)) };
}

export function inputControls(input: {
  stage: InputStage;
  recording: RecordingState;
  liveInfo: LiveInfo | null;
}): InputControls {
  const connected = input.stage === "live" || input.stage === "connected";
  const info = connected ? input.liveInfo : null;
  return {
    liveStart: input.stage === "connected",
    liveStop: input.stage === "live",
    hubRecord: connected ? (input.recording === "on" ? "stop" : "start") : null,
    unitRecord: connected,
    latency: range(info?.liveMinLatency, info?.liveMaxLatency, info?.delay),
    bitrate: range(info?.videoMinBitrate, info?.videoMaxBitrate, info?.videoCappedBitrate),
  };
}

/** Commands that act on the same thing: while one is pending, its controls wait. */
export const COMMAND_GROUPS = {
  live: [COMMAND.liveStart, COMMAND.liveStop],
  hubRecord: [COMMAND.recordHubStart, COMMAND.recordHubStop],
  unitRecord: [COMMAND.recordUnitStart, COMMAND.recordUnitStop],
  latency: [COMMAND.liveSetLatency],
  bitrate: [COMMAND.liveSetBitrate],
} as const satisfies Record<string, readonly CommandType[]>;
export type CommandGroup = keyof typeof COMMAND_GROUPS;

export function pendingGroups(
  commands: readonly { type: string; status: CommandStatus; expires_at: string }[],
  now: number,
): Set<CommandGroup> {
  const pending = new Set<CommandGroup>();
  for (const command of commands) {
    if (!isCommandPending(commandPhase(command, now))) continue;
    for (const group of Object.keys(COMMAND_GROUPS) as CommandGroup[]) {
      if ((COMMAND_GROUPS[group] as readonly string[]).includes(command.type)) pending.add(group);
    }
  }
  return pending;
}
