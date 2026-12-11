import {
  EVENTS,
  LIMITS,
  type InputState,
  type InputStateJson,
  type JsonValue,
  type LinkStatistic,
  type LiveInfo,
  type OutputState,
  type QualityClass,
  type StreamStats,
} from "./contract.js";
import {
  activeLinkCount,
  inputQuality,
  keepLossWindow,
  lossReading,
  qualityReason,
  residualLossPct,
  type LossReading,
  type Thresholds,
} from "./quality.js";
import type { HubInput, HubOutput } from "./streamhub.js";

export const CHANNEL_IDLE = 1;
export const CHANNEL_RUNNING = 2;
export const CHANNEL_ERROR = 3;
export const CONNECTION_CONNECTED = 1;
export const OUTPUT_PLAYING = 2;
export const IP_OUTPUT_ERROR = 3;

/** `inputs.state` is written when the quality class changes, otherwise at most this often. */
export const STATE_WRITE_INTERVAL_MS = 5_000;

export interface InputDetail {
  liveInfo: LiveInfo | null;
  links: LinkStatistic[];
  streamStats: StreamStats | null;
}

/** The unit is there: details, quality and previews make sense. */
export function isActive(input: Pick<HubInput, "connectionStatus" | "channelStatus">): boolean {
  return input.connectionStatus === CONNECTION_CONNECTED || input.channelStatus === CHANNEL_RUNNING;
}

/** The `uid` of the input an output carries, from `input` / `inputIdentifier`; null when free. */
export function outputInputUid(output: HubOutput, inputs: readonly HubInput[]): string | null {
  for (const reference of output.inputRefs) {
    const byUid = inputs.find((input) => input.uid === reference);
    if (byUid) return byUid.uid;
  }
  for (const reference of output.inputRefs) {
    const byName = inputs.find((input) => input.name !== null && input.name === reference);
    if (byName) return byName.uid;
  }
  return null;
}

export const outputKey = (output: { kind: string; hub_key: string }): string => `${output.kind}:${output.hub_key}`;

const round = (value: number): number => Math.round(value * 1000) / 1000;

interface Sent {
  core: string;
  state: string;
  quality: QualityClass | null;
  stateAt: number;
}

/**
 * Turns what StreamHub says into the rows of `agent_sync_state`, keeps the 10-second loss window
 * and the links each live started with, and remembers what was sent to send only what changed.
 */
export class StateTracker {
  private readonly loss = new Map<string, LossReading[]>();
  private readonly linksAtStart = new Map<string, number>();
  private readonly sentInputs = new Map<string, Sent>();
  private readonly sentOutputs = new Map<string, string>();

  buildInput(input: HubInput, detail: InputDetail | undefined, thresholds: Thresholds, now: number): InputState {
    const active = isActive(input);
    const live = input.channelStatus === CHANNEL_RUNNING;
    const links = active ? (detail?.links ?? []) : [];
    const linksActive = activeLinkCount(links);

    if (active && detail) {
      const reading = lossReading(detail.streamStats, now);
      const window = keepLossWindow([...(this.loss.get(input.uid) ?? []), ...(reading ? [reading] : [])], now);
      this.loss.set(input.uid, window);
    } else if (!active) {
      this.loss.delete(input.uid);
    }
    if (!live) this.linksAtStart.delete(input.uid);
    else if (!this.linksAtStart.has(input.uid) && linksActive > 0) this.linksAtStart.set(input.uid, linksActive);

    const started = this.linksAtStart.get(input.uid) ?? null;
    const residual = active ? residualLossPct(this.loss.get(input.uid) ?? [], now) : null;
    const health = { residualLossPct: residual ?? 0, activeLinks: linksActive, linksAtStart: started };
    const graded = active && detail !== undefined;
    const quality = graded ? inputQuality(health, thresholds) : null;

    const state: InputStateJson = {
      liveInfo: active ? (detail?.liveInfo ?? null) : null,
      links,
      streamStats: active ? (detail?.streamStats ?? null) : null,
      agent: {
        links_at_start: started,
        residual_loss_pct: residual === null ? null : round(residual),
        quality,
        links_active: graded ? linksActive : null,
        quality_reason: graded ? qualityReason(health, thresholds) : null,
      },
    };
    return {
      uid: input.uid,
      hub_index: input.index,
      hardware_id: input.hardwareIdentifier,
      display_name: input.displayName,
      channel_status: input.channelStatus,
      connection_status: input.connectionStatus,
      recorder_status: input.recorderStatus,
      product: input.product,
      firmware: input.firmwareName,
      lat: input.latitude,
      lon: input.longitude,
      message: input.message,
      mission_id: input.missionId,
      quality,
      state,
    };
  }

  buildOutput(output: HubOutput, inputs: readonly HubInput[]): OutputState {
    return {
      kind: output.kind,
      hub_key: output.uid,
      name: output.name,
      status: output.status,
      input_uid: outputInputUid(output, inputs),
      lockstate: output.lockstate,
      mode: output.mode,
      message: output.message,
    };
  }

  private static split(input: InputState): { core: string; state: string } {
    const { state, ...core } = input;
    return { core: JSON.stringify(core), state: JSON.stringify(state ?? null) };
  }

  /** Rows that changed since the last successful send; `state` at most every 5 s. */
  changedInputs(inputs: readonly InputState[], now: number): InputState[] {
    return inputs.filter((input) => {
      const sent = this.sentInputs.get(input.uid);
      if (!sent) return true;
      const { core, state } = StateTracker.split(input);
      if (core !== sent.core) return true;
      if (state === sent.state) return false;
      return sent.quality !== input.quality || now - sent.stateAt >= STATE_WRITE_INTERVAL_MS;
    });
  }

  changedOutputs(outputs: readonly OutputState[]): OutputState[] {
    return outputs.filter((output) => this.sentOutputs.get(outputKey(output)) !== JSON.stringify(output));
  }

  /** After StreamPlus accepted them. */
  commit(inputs: readonly InputState[], outputs: readonly OutputState[], now: number): void {
    for (const input of inputs) {
      const { core, state } = StateTracker.split(input);
      this.sentInputs.set(input.uid, { core, state, quality: input.quality, stateAt: now });
    }
    for (const output of outputs) this.sentOutputs.set(outputKey(output), JSON.stringify(output));
  }

  /** Nothing is known to be on the server any more: the next send carries everything. */
  forget(): void {
    this.sentInputs.clear();
    this.sentOutputs.clear();
  }
}

/** At most 64 inputs and 64 outputs per call: the rest is left out, and said in the log. */
export function withinLimits<T>(rows: readonly T[], max: number = LIMITS.maxInputs): { rows: T[]; cut: number } {
  return rows.length <= max ? { rows: [...rows], cut: 0 } : { rows: rows.slice(0, max), cut: rows.length - max };
}

export interface DetectedEvent {
  event: string;
  /** `uid` of the input the event is about, when it is about one. */
  uid: string | null;
  /** `kind:hub_key` of the output the event is about: its database id goes in `payload.key`. */
  output: string | null;
  payload: Record<string, JsonValue>;
}

/** While the loss stays high the event is repeated this often, with the growing duration. */
export const LOSS_REPEAT_MS = 10_000;

/**
 * Finds the four events of the document in two consecutive readings of StreamHub:
 * - `live.dropped`: a live that ends in error, or with the unit gone;
 * - `unit.disconnected`: a connected unit, not live, that goes away (resolved when it is back);
 * - `loss.high`: residual loss at or over the warning threshold, with `value` and `duration_s`
 *   (the database decides, by the organization's rule, whether it opens an alert);
 * - `output.error`: an IP output in error (resolved when it leaves the error state).
 */
export class EventDetector {
  private previous = new Map<string, { channelStatus: number; connectionStatus: number }>();
  private lossSince = new Map<string, number>();
  private lossSentAt = new Map<string, number>();
  private outputsInError = new Set<string>();
  private first = true;

  detect(
    inputs: readonly HubInput[],
    states: readonly InputState[],
    outputs: readonly OutputState[],
    thresholds: Thresholds,
    now: number,
  ): DetectedEvent[] {
    const events: DetectedEvent[] = [];
    const next = new Map<string, { channelStatus: number; connectionStatus: number }>();

    for (const input of inputs) {
      next.set(input.uid, { channelStatus: input.channelStatus, connectionStatus: input.connectionStatus });
      const before = this.previous.get(input.uid);
      if (!before) continue;
      const wasLive = before.channelStatus === CHANNEL_RUNNING;
      const wasConnected = before.connectionStatus === CONNECTION_CONNECTED;
      const connected = input.connectionStatus === CONNECTION_CONNECTED;
      const live = input.channelStatus === CHANNEL_RUNNING;
      if (wasLive && !live && (input.channelStatus === CHANNEL_ERROR || (wasConnected && !connected))) {
        events.push({ event: EVENTS.liveDropped, uid: input.uid, output: null, payload: {} });
      } else if (wasConnected && !connected && !wasLive) {
        events.push({ event: EVENTS.unitDisconnected, uid: input.uid, output: null, payload: {} });
      }
      if (!wasConnected && connected) {
        events.push({ event: EVENTS.unitDisconnected, uid: input.uid, output: null, payload: { resolved: true } });
      }
    }

    for (const state of states) {
      const loss = state.state?.agent.residual_loss_pct ?? null;
      const high = loss !== null && loss >= thresholds.residual_loss_warn_pct && loss > 0;
      const since = this.lossSince.get(state.uid);
      if (high) {
        const start = since ?? now;
        if (since === undefined) this.lossSince.set(state.uid, start);
        const sentAt = this.lossSentAt.get(state.uid);
        const duration = Math.floor((now - start) / 1000);
        if (duration >= 1 && (sentAt === undefined || now - sentAt >= LOSS_REPEAT_MS)) {
          this.lossSentAt.set(state.uid, now);
          events.push({
            event: EVENTS.lossHigh,
            uid: state.uid,
            output: null,
            payload: { value: loss, duration_s: duration },
          });
        }
      } else if (since !== undefined) {
        this.lossSince.delete(state.uid);
        if (this.lossSentAt.delete(state.uid)) {
          events.push({ event: EVENTS.lossHigh, uid: state.uid, output: null, payload: { resolved: true } });
        }
      }
    }

    const inError = new Set<string>();
    for (const output of outputs) {
      if (output.kind !== "ip") continue;
      const key = outputKey(output);
      if (output.status === IP_OUTPUT_ERROR) {
        inError.add(key);
        if (!this.outputsInError.has(key) && !this.first) {
          events.push({
            event: EVENTS.outputError,
            uid: output.input_uid,
            output: key,
            payload: output.message ? { message: output.message.slice(0, 300) } : {},
          });
        }
      } else if (this.outputsInError.has(key)) {
        events.push({ event: EVENTS.outputError, uid: null, output: key, payload: { resolved: true } });
      }
    }

    this.previous = next;
    this.outputsInError = inError;
    this.first = false;
    return events;
  }
}
