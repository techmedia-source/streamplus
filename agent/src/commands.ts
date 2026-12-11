import { COMMAND_ERROR, LIMITS, type Command, type Esito, type JsonValue } from "./contract.js";
import type { Logger } from "./log.js";
import { ShapeError } from "./shapes.js";
import { CHANNEL_IDLE, CHANNEL_RUNNING, OUTPUT_PLAYING } from "./state.js";
import { HubError, type ActionResult, type HubInput, type HubOutput, type StreamHubClient } from "./streamhub.js";

export interface Outcome {
  status: "done" | "failed";
  result: Esito | null;
  error: string | null;
  /** A changing call reached StreamHub: the state must be read again at once. */
  touchedHub: boolean;
  /** Read once after reporting the timeout; never repeat the changing action. */
  checkLate?: () => Promise<Outcome | null>;
}

export interface ExecutorOptions {
  dryRun: boolean;
  /** A command that takes longer than this ends with `hub_timeout`. */
  timeoutMs: number;
  /**
   * After StreamHub accepted the call, the state is read again for this long; with no
   * confirmation by then the command is closed as failed with `unverified`.
   */
  verifyMs: number;
  verifyPollMs: number;
  /** A command is not started this long after its `expires_at`. */
  expiryGraceMs: number;
}

export const DEFAULT_EXECUTOR: ExecutorOptions = {
  dryRun: true,
  timeoutMs: 45_000,
  verifyMs: 10_000,
  verifyPollMs: 500,
  expiryGraceMs: 2_000,
};

class Failure extends Error {
  constructor(readonly code: string, readonly result: Esito | null = null) {
    super(code);
  }
}

interface Context {
  hub: StreamHubClient;
  command: Command;
  /** The input as StreamHub lists it now, found by `uid`: its `index` is the `{id}` of the API. */
  input: HubInput;
  /** Reads GET /inputs again; fails with `input_not_found` when the `uid` is gone. */
  readInput(): Promise<HubInput>;
}

interface Plan {
  /** True: the state already is what the command asks. Null: StreamHub reports no state for it. */
  satisfied: (() => Promise<boolean>) | null;
  act: () => Promise<ActionResult>;
}

interface RunState {
  abandoned: boolean;
  touched: boolean;
  plan: Plan | null;
  answer: ActionResult | null;
}

type Handler = (context: Context) => Promise<Plan> | Plan;

const integerParam = (command: Command, name: string): number => {
  const value = command.params[name];
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) throw new Failure(COMMAND_ERROR.invalidParams);
  return Math.round(value);
};

const carries = (output: HubOutput, input: HubInput): boolean =>
  output.status === OUTPUT_PLAYING &&
  output.inputRefs.some((reference) => reference === input.uid || (input.name !== null && reference === input.name));

async function findOutput(context: Context, kind: "sdi" | "ip"): Promise<HubOutput> {
  const wanted = context.command.output;
  if (!wanted || wanted.kind !== kind || !wanted.hub_key) throw new Failure(COMMAND_ERROR.invalidParams);
  const output = (await context.hub.outputs()).find((row) => row.kind === kind && row.uid === wanted.hub_key);
  if (!output) throw new Failure(COMMAND_ERROR.outputNotFound);
  return output;
}

/**
 * The command types the Agent executes. Any other type is closed with `unsupported_type` without
 * a single call to StreamHub: `mojo.*`, `forward.*`, `files.list` (the document defines no
 * parameters for them yet) and `route.ndi` included. No parameter is ever made up here.
 */
export const HANDLERS: Record<string, Handler> = {
  "live.start": ({ hub, input, readInput }) => ({
    satisfied: async () => (await readInput()).channelStatus === CHANNEL_RUNNING,
    act: () => hub.liveAction(input.index, "start"),
  }),
  "live.stop": ({ hub, input, readInput }) => ({
    satisfied: async () => (await readInput()).channelStatus === CHANNEL_IDLE,
    act: () => hub.liveAction(input.index, "stop"),
  }),
  "live.eject": ({ hub, input, readInput }) => ({
    satisfied: async () => (await readInput()).connectionStatus === 0,
    act: () => hub.liveAction(input.index, "eject"),
  }),
  "live.set_latency": ({ hub, input, command }) => {
    const value = integerParam(command, "value");
    return {
      satisfied: async () => (await hub.liveInfo(input.index))?.["delay"] === value,
      act: () => hub.setLatency(input.index, value),
    };
  },
  "live.set_bitrate": ({ hub, input, command }) => {
    const value = integerParam(command, "value");
    return {
      satisfied: async () => (await hub.liveInfo(input.index))?.["videoCappedBitrate"] === value,
      act: () => hub.setBitrate(input.index, value),
    };
  },
  // StreamHub reports no state for the recording on the unit: always executed, never verified.
  "record.start": ({ hub, input }) => ({ satisfied: null, act: () => hub.record(input.index, "start") }),
  "record.stop": ({ hub, input }) => ({ satisfied: null, act: () => hub.record(input.index, "stop") }),
  "record.streamhub_start": ({ hub, input, readInput }) => ({
    satisfied: async () => [2, 4].includes((await readInput()).recorderStatus),
    act: () => hub.hubRecord(input.index, "start"),
  }),
  "record.streamhub_stop": ({ hub, input, readInput }) => ({
    satisfied: async () => [0, 1].includes((await readInput()).recorderStatus),
    act: () => hub.hubRecord(input.index, "stop"),
  }),
  "route.sdi": async (context) => {
    const output = await findOutput(context, "sdi");
    return {
      satisfied: async () => carries(await findOutput(context, "sdi"), context.input),
      // The physical output is addressed by its number, from 1, in GET /outputs.
      act: () => context.hub.playStream(context.input.index, output.position, "enable"),
    };
  },
  "route.ip": async (context) => {
    const output = await findOutput(context, "ip");
    const name = output.name ?? context.command.output?.name ?? null;
    if (!name) throw new Failure(COMMAND_ERROR.outputNotFound);
    return {
      satisfied: async () => carries(await findOutput(context, "ip"), context.input),
      // The IP output is addressed by its name.
      act: () => context.hub.playIPStream(context.input.index, name, "enable"),
    };
  },
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function fitResponse(body: JsonValue): JsonValue {
  return Buffer.byteLength(JSON.stringify(body), "utf8") > LIMITS.completeBytes - 2_048 ? { truncated: true } : body;
}

export class CommandExecutor {
  constructor(
    private readonly hub: StreamHubClient,
    private readonly log: Logger,
    private readonly options: ExecutorOptions,
    private readonly onShapeError: (error: ShapeError) => void = () => undefined,
  ) {}

  /** `serverNow`: the time on StreamPlus's clock, which `expires_at` is written in. */
  async execute(command: Command, serverNow: number): Promise<Outcome> {
    const started = Date.now();
    const failed = (error: string, result: Esito | null = null, touchedHub = false): Outcome => ({
      status: "failed",
      result,
      error,
      touchedHub,
    });
    const handler = Object.hasOwn(HANDLERS, command.type) ? HANDLERS[command.type] : undefined;
    let outcome: Outcome;
    if (!handler) {
      outcome = failed(COMMAND_ERROR.unsupportedType);
    } else if (serverNow > Date.parse(command.expires_at) + this.options.expiryGraceMs) {
      outcome = failed(COMMAND_ERROR.commandExpired);
    } else if (this.options.dryRun) {
      outcome = failed(COMMAND_ERROR.dryRun);
    } else {
      const state: RunState = { abandoned: false, touched: false, plan: null, answer: null };
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<Outcome>((resolve) => {
        timer = setTimeout(() => {
          state.abandoned = true;
          resolve(failed(COMMAND_ERROR.hubTimeout, null, state.touched));
        }, this.options.timeoutMs);
      });
      outcome = await Promise.race([this.run(command, handler, started, state), timeout]);
      clearTimeout(timer);
      if (outcome.error === COMMAND_ERROR.hubTimeout && state.touched && state.plan?.satisfied) {
        outcome.checkLate = () => this.checkLate(state, started);
      }
    }
    this.log.info("comando chiuso", {
      command_id: command.id,
      type: command.type,
      outcome: outcome.status === "done" ? "done" : (outcome.error ?? "failed"),
      verified: outcome.result?.verified ?? false,
      duration_ms: Date.now() - started,
    });
    return outcome;
  }

  private async checkLate(state: RunState, started: number): Promise<Outcome | null> {
    const satisfied = state.plan?.satisfied;
    if (!satisfied) return null;
    let timer: NodeJS.Timeout | undefined;
    try {
      const confirmed = await Promise.race([
        satisfied().catch(() => false),
        new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), this.options.verifyMs); }),
      ]);
      if (!confirmed) return null;
      return {
        status: "done", error: null, touchedHub: true,
        result: {
          hub_status_code: state.answer?.status ?? 0,
          hub_response: state.answer ? fitResponse(state.answer.body) : { observed_after_timeout: true },
          verified: true, duration_ms: Date.now() - started,
        },
      };
    } finally { clearTimeout(timer); }
  }

  private async run(
    command: Command,
    handler: Handler,
    started: number,
    state: RunState,
  ): Promise<Outcome> {
    const esito = (code: number, body: JsonValue, verified: boolean): Esito => ({
      hub_status_code: code,
      hub_response: fitResponse(body),
      verified,
      duration_ms: Date.now() - started,
    });
    try {
      const uid = command.input?.uid;
      if (!uid) throw new Failure(COMMAND_ERROR.invalidParams);
      // The input is found by uid in a fresh GET /inputs: never by the index of the command.
      const readInput = async (): Promise<HubInput> => {
        const found = (await this.hub.inputs()).find((row) => row.uid === uid);
        if (!found) throw new Failure(COMMAND_ERROR.inputNotFound);
        return found;
      };
      const input = await readInput();
      const plan = await handler({ hub: this.hub, command, input, readInput });

      state.plan = plan;
      if (plan.satisfied && (await plan.satisfied())) {
        return { status: "done", result: esito(0, { already_satisfied: true }, true), error: null, touchedHub: false };
      }
      if (state.abandoned) return { status: "failed", result: null, error: COMMAND_ERROR.hubTimeout, touchedHub: false };

      state.touched = true;
      const answer = await plan.act();
      state.answer = answer;

      let verified = false;
      if (plan.satisfied) {
        const deadline = Date.now() + this.options.verifyMs;
        while (!state.abandoned) {
          try {
            if (await plan.satisfied()) {
              verified = true;
              break;
            }
          } catch (error) {
            if (error instanceof Failure) break;
          }
          if (Date.now() + this.options.verifyPollMs > deadline) break;
          await sleep(this.options.verifyPollMs);
        }
      }
      // StreamHub accepted the call but its state never showed the change: not a success.
      if (plan.satisfied && !verified) {
        return {
          status: "failed",
          result: esito(answer.status, answer.body, false),
          error: COMMAND_ERROR.unverified,
          touchedHub: true,
        };
      }
      return { status: "done", result: esito(answer.status, answer.body, verified), error: null, touchedHub: true };
    } catch (error) {
      const touchedHub = state.touched;
      if (error instanceof Failure) return { status: "failed", result: error.result, error: error.code, touchedHub };
      if (error instanceof HubError) {
        if (error.kind === "unreachable" || error.kind === "timeout") {
          return { status: "failed", result: null, error: error.kind === "timeout" ? COMMAND_ERROR.hubTimeout : COMMAND_ERROR.hubUnreachable, touchedHub };
        }
        if (error.kind === "auth") return { status: "failed", result: null, error: COMMAND_ERROR.hubAuthError, touchedHub };
        if (error.kind === "dry_run") return { status: "failed", result: null, error: COMMAND_ERROR.dryRun, touchedHub: false };
        return { status: "failed", result: esito(error.status, error.body, false), error: COMMAND_ERROR.hubError, touchedHub };
      }
      if (error instanceof ShapeError) {
        this.onShapeError(error);
        return { status: "failed", result: null, error: COMMAND_ERROR.hubError, touchedHub };
      }
      this.log.error("errore imprevisto nell'esecuzione di un comando", { command_id: command.id, error });
      return { status: "failed", result: null, error: COMMAND_ERROR.hubError, touchedHub };
    }
  }
}
