import { COMMAND, parseRouteParams, type CommandType } from "@/contracts/agent-contract";

import { commandPhase, isCommandPending, type CommandStatus } from "./commands";
import { inputStage, sortInputs } from "./inputs";
import { IP_OUTPUT, OUTPUT_PLAY } from "./streamhub";

/** Kinds of output, in the order the Regia matrix shows them. */
export const OUTPUT_KINDS = ["sdi", "ndi", "ip"] as const;
export type OutputKind = (typeof OUTPUT_KINDS)[number];

export function isOutputKind(value: unknown): value is OutputKind {
  return typeof value === "string" && (OUTPUT_KINDS as readonly string[]).includes(value);
}

/**
 * Command that sends an input to an output of this kind. NDI has none yet: its columns are read
 * only until `route.ndi` is verified on a real StreamHub (an NDI output is not an IP output).
 */
export function routeCommandType(kind: OutputKind): CommandType | null {
  if (kind === "sdi") return COMMAND.routeSdi;
  if (kind === "ip") return COMMAND.routeIp;
  return null;
}

export const ROUTE_COMMANDS: readonly string[] = [COMMAND.routeSdi, COMMAND.routeIp];

export type OutputState = "playing" | "paused" | "stopped" | "error" | "absent";

/**
 * What an output is doing, from the StreamHub code of its kind. An output missing from the last
 * full snapshot of the Agent is "absent": the row stays, for the names in the Registro.
 */
export function outputState({
  kind,
  status,
  present = true,
}: {
  kind: OutputKind;
  status: number;
  present?: boolean | undefined;
}): OutputState {
  if (!present) return "absent";
  if (kind === "ip") {
    if (status === IP_OUTPUT.running) return "playing";
    return status === IP_OUTPUT.error ? "error" : "stopped";
  }
  if (status === OUTPUT_PLAY.play) return "playing";
  return status === OUTPUT_PLAY.pause ? "paused" : "stopped";
}

/** Rows of the matrix: inputs on air first, then connected ones. Others cannot be routed. */
export function routableInputs<
  T extends {
    connection_status: number;
    channel_status: number;
    custom_name: string | null;
    display_name: string | null;
    hub_index: number;
  },
>(inputs: readonly T[]): T[] {
  return sortInputs(inputs).filter((input) => {
    const stage = inputStage(input);
    return stage === "live" || stage === "connected";
  });
}

interface OutputLike {
  id: string;
  kind: OutputKind;
  hub_key: string;
  name: string | null;
  /** Name the organization gave the output; it comes before the one StreamHub reports. */
  custom_name?: string | null | undefined;
}

export function outputName({ custom_name, name, kind, hub_key }: Omit<OutputLike, "id">): string {
  return custom_name?.trim() || name?.trim() || `${kind.toUpperCase()} ${hub_key}`;
}

/** Outputs by kind (SDI, NDI, IP), each group by name; kinds without outputs are left out. */
export function groupOutputs<T extends OutputLike>(
  outputs: readonly T[],
): { kind: OutputKind; outputs: T[] }[] {
  return OUTPUT_KINDS.map((kind) => ({
    kind,
    outputs: outputs
      .filter((output) => output.kind === kind)
      .sort(
        (a, b) =>
          outputName(a).localeCompare(outputName(b), undefined, { numeric: true }) ||
          a.id.localeCompare(b.id),
      ),
  })).filter((group) => group.outputs.length > 0);
}

/**
 * Route commands still on their way, as output id → input id. While one is pending the whole
 * column waits: the cell changes only when the real data of the output arrives.
 */
export function pendingRoutes(
  commands: readonly {
    type: string;
    status: CommandStatus;
    expires_at: string;
    input_id: string | null;
    params: unknown;
  }[],
  now: number,
): Map<string, string> {
  const pending = new Map<string, string>();
  for (const command of commands) {
    if (!ROUTE_COMMANDS.includes(command.type) || !command.input_id) continue;
    if (!isCommandPending(commandPhase(command, now))) continue;
    const params = parseRouteParams(command.params);
    if (params && !pending.has(params.output_id)) pending.set(params.output_id, command.input_id);
  }
  return pending;
}

export type RouteCell =
  /** This input is on this output now. */
  | "current"
  /** A command sending this input here is on its way. */
  | "pending"
  /** A command for this output is on its way for another input. */
  | "waiting"
  /** The output is locked on its input: no command. */
  | "locked"
  /** No command exists for this kind of output (NDI). */
  | "readonly"
  /** The output is not on the StreamHub any more: no command. */
  | "absent"
  | "available";

export function routeCell(
  output: {
    id: string;
    kind: OutputKind;
    input_id: string | null;
    lockstate: boolean;
    present?: boolean | undefined;
  },
  inputId: string,
  pending: ReadonlyMap<string, string>,
): RouteCell {
  if (output.present === false) return "absent";
  if (output.input_id === inputId) return "current";
  if (routeCommandType(output.kind) === null) return "readonly";
  if (output.lockstate) return "locked";
  const target = pending.get(output.id);
  if (target !== undefined) return target === inputId ? "pending" : "waiting";
  return "available";
}
