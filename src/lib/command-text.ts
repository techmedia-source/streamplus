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
  "org.deletion_requested": "cmd.orgDeletionRequested",
  "org.deletion_cancelled": "cmd.orgDeletionCancelled",
};

/** Organization events the database writes in the log; nobody sends them as commands. */
export const ORG_EVENT = {
  deletionRequested: "org.deletion_requested",
  deletionCancelled: "org.deletion_cancelled",
} as const;

/** Error the database writes on a command left running for over 60 seconds. */
export const AGENT_NO_RESULT = "agent_no_result";
/** A command with no result from the Agent is closed after this long (database rule). */
export const COMMAND_NO_RESULT_AFTER_MS = 60_000;

/**
 * Every error a command can end with, in words: those of the Agent (`COMMAND_ERROR` in the
 * contract) and the one the database writes. A code is never shown as it is.
 */
export const COMMAND_ERROR_KEYS = {
  [AGENT_NO_RESULT]: "cmd.error.noResult",
  hub_unreachable: "cmd.error.hubUnreachable",
  hub_auth_error: "cmd.error.hubAuth",
  input_not_found: "cmd.error.inputNotFound",
  output_not_found: "cmd.error.outputNotFound",
  invalid_params: "cmd.error.invalidParams",
  unsupported_type: "cmd.error.unsupported",
  command_expired: "cmd.error.expired",
  dry_run: "cmd.error.dryRun",
  hub_error: "cmd.error.hubError",
  hub_timeout: "cmd.error.hubTimeout",
  unverified: "cmd.error.unverified",
} as const satisfies Record<string, MessageKey>;

/** The error of a command in words; an error the app does not know gets a generic sentence. */
export function commandErrorKey(error: string | null | undefined): MessageKey | undefined {
  if (error === null || error === undefined || error === "") return undefined;
  return Object.hasOwn(COMMAND_ERROR_KEYS, error)
    ? COMMAND_ERROR_KEYS[error as keyof typeof COMMAND_ERROR_KEYS]
    : "cmd.error.unknown";
}

/** A result the Agent wrote after the command was closed: shown beside the outcome, never instead. */
export function lateResultKey(status: string | null | undefined): MessageKey | undefined {
  if (status === "sent_unverifiable") return "cmd.late.sentUnverifiable";
  if (status === "done") return "cmd.late.done";
  if (status === "failed") return "cmd.late.failed";
  if (status === "rejected") return "cmd.late.rejected";
  return undefined;
}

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
