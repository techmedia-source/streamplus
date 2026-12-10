import { COMMAND } from "@/contracts/agent-contract";
import type { MessageKey } from "@/i18n";

const LABELS: Record<string, MessageKey> = {
  [COMMAND.liveStart]: "cmd.liveStart",
  [COMMAND.liveStop]: "cmd.liveStop",
  [COMMAND.liveSetLatency]: "cmd.setLatency",
  [COMMAND.liveSetBitrate]: "cmd.setBitrate",
  [COMMAND.recordHubStart]: "cmd.recordHubStart",
  [COMMAND.recordHubStop]: "cmd.recordHubStop",
  [COMMAND.recordUnitStart]: "cmd.recordUnitStart",
  [COMMAND.recordUnitStop]: "cmd.recordUnitStop",
  [COMMAND.routeSdi]: "cmd.routeSdi",
  [COMMAND.routeIp]: "cmd.routeIp",
};

/** The command in words; undefined for a type the app does not know (shown as written). */
export function commandLabelKey(type: string): MessageKey | undefined {
  return LABELS[type];
}

/** The `value` of a latency or bitrate command. */
export function commandValue(params: unknown): number | null {
  const value =
    params !== null && typeof params === "object" && !Array.isArray(params)
      ? (params as Record<string, unknown>)["value"]
      : null;
  return typeof value === "number" ? value : null;
}
