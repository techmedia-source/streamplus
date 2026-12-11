import {
  activeLinkCount,
  COMMAND,
  keepLossWindow,
  lossReading,
  residualLossPct,
  shouldWriteState,
  totalRxBitrate,
  COMMAND_ERROR,
  type InputState,
  type InputStateJson,
  type LinkStatistic,
  type LiveInfo,
  type LossReading,
  type OutputState,
  type StreamStats,
  type StreamStatsEntry,
} from "@/contracts/agent-contract";

import { isPreviewHost } from "./environment";
import {
  DEFAULT_QUALITY_THRESHOLDS,
  inputQuality,
  linkHealth,
  linkQuality,
  qualityReason,
  type Quality,
  type QualityThresholds,
} from "./quality";
import type { OrgRole } from "./roles";
import { CHANNEL, CONNECTION, RECORDER } from "./streamhub";

/** The simulator refreshes the fake StreamHub this often. */
export const SIM_TICK_MS = 2_000;
/** A queued command is completed this long after it was sent. */
export const SIM_COMMAND_DELAY_MS = 800;
export const SIM_INPUT_COUNT = 8;
/** Outputs of the fake StreamHub, by kind. */
export const SIM_OUTPUTS = { sdi: 4, ndi: 2, ip: 2 } as const;
export const SIM_OUTPUT_COUNT = SIM_OUTPUTS.sdi + SIM_OUTPUTS.ndi + SIM_OUTPUTS.ip;
/** The fake Agent sends its heartbeat and its link samples this often, like the real one. */
export const SIM_BEAT_MS = 5_000;
/** Size of one transport packet of the fake stream, used to turn bitrate into packet counters. */
export const SIM_PACKET_BYTES = 1316;

/** A fake live preview frame is broadcast this often for each input somebody is watching. */
export const SIM_FRAME_MS = 1_000;

/** Each fake preview image is replaced this often, for inputs that are connected or on air. */
export const SIM_PREVIEW_MS = 5_000;

export { CHANNEL, CONNECTION, RECORDER };

export interface SimulatorAccessInput {
  isDev: boolean;
  hostname: string;
  role?: OrgRole | undefined;
}

/** The simulator is a development tool for owner and admin: never available on the published site. */
export function canUseSimulator({ isDev, hostname, role }: SimulatorAccessInput): boolean {
  if (!isDev && !isPreviewHost(hostname)) return false;
  return role === "owner" || role === "admin";
}

export type SimQuality = Quality;

/** A row of `inputs` as the simulator writes it; `state` is the Agent contract, nothing else. */
export interface SimInput {
  hub_index: number;
  uid: string;
  hardware_id: string;
  display_name: string;
  custom_name: string | null;
  channel_status: number;
  connection_status: number;
  recorder_status: number;
  product: string;
  firmware: string;
  lat: number;
  lon: number;
  message: string | null;
  mission_id: string | null;
  quality: SimQuality | null;
  state: InputStateJson;
}

const isLive = (channel: number) => channel === CHANNEL.running || channel === CHANNEL.error;
const packetsIn = (kbps: number, ms: number) =>
  Math.round((kbps * 1000 * (ms / 1000)) / (SIM_PACKET_BYTES * 8));

/**
 * What recovery leaves behind in the fake stream: a small share of the links' raw loss when two or
 * more links back each other up, a larger one on a single link.
 */
export function simulatedResidualLossPct(links: readonly LinkStatistic[]): number {
  const active = links.filter((link) => link.rx_bitrate > 0);
  const total = totalRxBitrate(active);
  if (total === 0) return 0;
  const raw = active.reduce((sum, link) => sum + link.rx_percent_lost * link.rx_bitrate, 0) / total;
  return raw * (active.length >= 2 ? 0.1 : 0.3);
}

const SEED: {
  name: string;
  product: string;
  lat: number;
  lon: number;
  links: string[];
  connection: number;
  channel: number;
}[] = [
  {
    name: "Roma · Montecitorio",
    product: "PRO460",
    lat: 41.9009,
    lon: 12.4788,
    links: ["5G-1", "5G-2", "LTE-1", "Wi-Fi"],
    connection: 1,
    channel: 2,
  },
  {
    name: "Milano · Piazza Affari",
    product: "PRO460",
    lat: 45.4654,
    lon: 9.1834,
    links: ["5G-1", "5G-2", "Ethernet"],
    connection: 1,
    channel: 2,
  },
  {
    name: "Napoli · Lungomare",
    product: "AIR320",
    lat: 40.8322,
    lon: 14.2488,
    links: ["5G-1", "LTE-1"],
    connection: 1,
    channel: 2,
  },
  {
    name: "Torino · Porta Nuova",
    product: "AIR320",
    lat: 45.0621,
    lon: 7.6785,
    links: ["LTE-1", "LTE-2"],
    connection: 1,
    channel: 1,
  },
  {
    name: "Bologna · Piazza Maggiore",
    product: "MoJoPro",
    lat: 44.4938,
    lon: 11.3431,
    links: ["5G-1", "Wi-Fi"],
    connection: 1,
    channel: 1,
  },
  {
    name: "Palermo · Porto",
    product: "PRO460",
    lat: 38.1295,
    lon: 13.3691,
    links: ["5G-1", "LTE-1", "LTE-2"],
    connection: 1,
    channel: 2,
  },
  {
    name: "Bruxelles · Parlamento UE",
    product: "RACK400",
    lat: 50.8388,
    lon: 4.3754,
    links: ["Ethernet", "5G-1"],
    connection: 0,
    channel: 0,
  },
  {
    name: "Firenze · Duomo",
    product: "MoJoPro",
    lat: 43.7731,
    lon: 11.2558,
    links: ["5G-1", "Wi-Fi"],
    connection: 0,
    channel: 0,
  },
];

const round = (value: number, digits = 0) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A link that carries nothing: StreamHub reports it with every figure at zero. */
function deadLink(name: string): LinkStatistic {
  return {
    name,
    rx_bitrate: 0,
    tx_bitrate: 0,
    rtt: 0,
    owdR: 0,
    rx_percent_lost: 0,
    rx_lost_nb_packets: 0,
    tx_percent_lost: 0,
    tx_lost_nb_packets: 0,
    recv_packets: 0,
    recv_bytes: 0,
    send_packets: 0,
    send_bytes: 0,
  };
}

/** One poll of a link: instant figures as given, cumulative counters grown by one refresh. */
function linkPoll(
  name: string,
  figures: { rx: number; rtt: number; loss: number },
  previous?: LinkStatistic,
): LinkStatistic {
  const tx = Math.round(figures.rx * 0.02);
  const received = packetsIn(figures.rx, SIM_TICK_MS);
  const sent = packetsIn(tx, SIM_TICK_MS);
  return {
    name,
    rx_bitrate: figures.rx,
    tx_bitrate: tx,
    rtt: figures.rtt,
    owdR: Math.round(figures.rtt / 2),
    rx_percent_lost: figures.loss,
    rx_lost_nb_packets:
      (previous?.rx_lost_nb_packets ?? 0) + Math.round((received * figures.loss) / 100),
    tx_percent_lost: 0,
    tx_lost_nb_packets: previous?.tx_lost_nb_packets ?? 0,
    recv_packets: (previous?.recv_packets ?? 0) + received,
    recv_bytes: (previous?.recv_bytes ?? 0) + received * SIM_PACKET_BYTES,
    send_packets: (previous?.send_packets ?? 0) + sent,
    send_bytes: (previous?.send_bytes ?? 0) + sent * SIM_PACKET_BYTES,
  };
}

function freshLink(name: string, rand: () => number, previous?: LinkStatistic): LinkStatistic {
  const wired = name === "Ethernet";
  return linkPoll(
    name,
    {
      rx: Math.round((wired ? 4000 : 1200) + rand() * (wired ? 2000 : 1800)),
      rtt: Math.round((wired ? 12 : 45) + rand() * 40),
      loss: 0,
    },
    previous,
  );
}

const SIM_LIVE_INFO: LiveInfo = {
  videoBitrateMode: "VBR",
  resolution: "HDTV_1080I",
  audioChannelMode: "STEREO",
  delay: 1500,
  videoCappedBitrate: 6000,
  videoMinBitrate: 500,
  videoMaxBitrate: 8000,
  liveMinLatency: 800,
  liveMaxLatency: 5000,
  liveProfileID: "0",
  videoInput: "SDI",
  videoFrequency: "FR_50_HZ",
};

/** The `ip` entry of streamStats after one more refresh: cumulative, as StreamHub reports it. */
function ipStats(bitrate: number, packets: number, lost: number, previous?: StreamStatsEntry) {
  const entry: StreamStatsEntry = {
    name: "ip",
    rx_bitrate: bitrate,
    rx_fec_bitrate: 0,
    rx_fec_corrected: 0,
    rx_fec_corr_percent: 0,
    rx_packets: (previous?.rx_packets ?? 0) + packets,
    rx_bytes: (previous?.rx_bytes ?? 0) + packets * SIM_PACKET_BYTES,
    rx_drop_packets: previous?.rx_drop_packets ?? 0,
    rx_lost_packets: (previous?.rx_lost_packets ?? 0) + lost,
    rx_retrans_packets: previous?.rx_retrans_packets ?? 0,
    tx_bitrate: 0,
    tx_packets: 0,
    tx_bytes: 0,
    tx_drop_packets: 0,
    tx_lost_packets: 0,
    tx_retrans_packets: 0,
  };
  return entry;
}

/** The fake StreamHub starts with a believable mix: live, connected and switched-off units. */
export function seedInputs(rand: () => number = Math.random): SimInput[] {
  return SEED.map((seed, index) => {
    const connected = seed.connection === CONNECTION.connected;
    const links = seed.links.map((name) => (connected ? freshLink(name, rand) : deadLink(name)));
    return {
      hub_index: index + 1,
      uid: `SIM-${String(index + 1).padStart(2, "0")}`,
      hardware_id: `SIMHW${String(4100 + index * 37)}`,
      display_name: seed.name,
      custom_name: null,
      channel_status: seed.channel,
      connection_status: seed.connection,
      recorder_status: RECORDER.off,
      product: seed.product,
      firmware: "3.9.1",
      lat: seed.lat,
      lon: seed.lon,
      message: null,
      mission_id: connected ? `SIM-M${index + 1}` : null,
      quality: connected
        ? inputQuality({ residualLossPct: 0, activeLinks: links.length, linksAtStart: null })
        : null,
      state: {
        liveInfo: connected ? { ...SIM_LIVE_INFO } : null,
        links,
        streamStats: connected ? { ip: [ipStats(totalRxBitrate(links), 0, 0)] } : null,
        agent: {
          links_at_start: connected && isLive(seed.channel) ? links.length : null,
          residual_loss_pct: null,
          quality: connected
            ? inputQuality({ residualLossPct: 0, activeLinks: links.length, linksAtStart: null })
            : null,
          links_active: connected ? links.length : null,
          quality_reason: null,
        },
      },
    };
  });
}

export interface SimOutputSeed {
  kind: "sdi" | "ndi" | "ip";
  /** What StreamHub calls the output: its identifier for SDI and NDI, its name for IP. */
  hub_key: string;
  name: string;
  mode: string | null;
  /** Locked on its input by StreamHub: the Regia shows a padlock and sends no command. */
  lockstate: boolean;
  /** Position in `seedInputs` of the input routed at the start, when there is one. */
  inputIndex: number | null;
}

/**
 * Outputs of the fake StreamHub: 4 SDI (the last one locked on its input), 2 NDI and 2 IP, some
 * already carrying an input.
 */
export function seedOutputs(): SimOutputSeed[] {
  const sdi = Array.from({ length: SIM_OUTPUTS.sdi }, (_, index): SimOutputSeed => {
    const locked = index === SIM_OUTPUTS.sdi - 1;
    return {
      kind: "sdi",
      hub_key: String(index + 1),
      name: `SDI ${index + 1}`,
      mode: "1080i50",
      lockstate: locked,
      inputIndex: locked ? 2 : index < 2 ? index : null,
    };
  });
  const ndi = Array.from({ length: SIM_OUTPUTS.ndi }, (_, index): SimOutputSeed => ({
    kind: "ndi",
    hub_key: String(index + 1),
    name: `NDI ${index + 1}`,
    mode: null,
    lockstate: false,
    inputIndex: index === 0 ? 0 : null,
  }));
  const ipNames = ["YouTube", "Facebook"];
  const ip = Array.from({ length: SIM_OUTPUTS.ip }, (_, index): SimOutputSeed => {
    const name = ipNames[index] ?? `IP ${index + 1}`;
    return { kind: "ip", hub_key: name, name, mode: "RTMP", lockstate: false, inputIndex: null };
  });
  return [...sdi, ...ndi, ...ip];
}

function stepLink(
  link: LinkStatistic,
  rand: () => number,
  thresholds: QualityThresholds,
  justConnected: boolean,
): LinkStatistic {
  if (link.rx_bitrate === 0) {
    // A unit that just connected brings all its links up; a link that dropped comes back later.
    return justConnected || rand() < 0.2 ? freshLink(link.name, rand) : link;
  }
  const cellular = link.name !== "Ethernet";
  // Now and then a cellular link drops, or degrades for a while and then recovers.
  if (cellular && rand() < 0.01) return deadLink(link.name);
  const degraded = linkQuality(linkHealth(link), thresholds) !== "good";
  const spike = !degraded && cellular && rand() < 0.04;
  const recover = degraded && rand() < 0.3;
  if (spike) {
    return linkPoll(
      link.name,
      {
        rx: Math.round(link.rx_bitrate * 0.4),
        rtt: Math.round(180 + rand() * 320),
        // StreamHub reports the loss of a link in whole percent.
        loss: Math.round(2 + rand() * 7),
      },
      link,
    );
  }
  if (recover) return freshLink(link.name, rand, link);
  return linkPoll(
    link.name,
    {
      rx: Math.round(clamp(link.rx_bitrate * (0.92 + rand() * 0.16), 300, 8000)),
      rtt: Math.round(clamp(link.rtt + (rand() - 0.5) * 14, 8, 900)),
      loss: link.rx_percent_lost,
    },
    link,
  );
}

/** Faults the simulator page can provoke on one input, each until it is restored. */
export interface InputFaults {
  /** The first active link turns slow and lossy. */
  degradedLink?: boolean;
  /** Recovery leaves this much loss in the stream, well past the "bad" threshold. */
  highLoss?: boolean;
  /** The live drops: StreamHub reports the channel in error. */
  liveDrop?: boolean;
  /** The unit is gone. */
  disconnected?: boolean;
  /** One-shot, right after "disconnected" is restored: the unit comes back at once. */
  reconnect?: boolean;
}

/** Residual loss of the "high loss" fault: past the "bad" threshold and past the default alert rule (5%). */
export const SIM_HIGH_LOSS_PCT = 6;
export const SIM_DROP_MESSAGE = "Stream lost";

export interface StepContext {
  /** Readings of the 10-second window, kept in the simulator's memory, never in the database. */
  readings?: readonly LossReading[];
  faults?: InputFaults;
}

export interface SimStep {
  input: SimInput;
  readings: LossReading[];
}

/**
 * One refresh of one input: connection and live state drift, links fluctuate, the unit moves.
 * `now` is the time of the poll, used for the 10-second window of the residual loss.
 */
export function stepInput(
  input: SimInput,
  rand: () => number = Math.random,
  thresholds: QualityThresholds = DEFAULT_QUALITY_THRESHOLDS,
  now: number = Date.now(),
  { readings: window = [], faults = {} }: StepContext = {},
): SimStep {
  const next: SimInput = { ...input, state: { ...input.state } };

  if (faults.disconnected) {
    next.connection_status = CONNECTION.disconnected;
  } else if (input.connection_status === CONNECTION.disconnected) {
    if (faults.reconnect || rand() < 0.06) next.connection_status = CONNECTION.connecting;
  } else if (input.connection_status === CONNECTION.connecting) {
    next.connection_status = CONNECTION.connected;
    next.channel_status = CHANNEL.idle;
    next.mission_id = `SIM-M${input.hub_index}`;
  } else if (input.connection_status === CONNECTION.disconnecting) {
    next.connection_status = CONNECTION.disconnected;
  } else if (input.channel_status !== CHANNEL.running && rand() < 0.02) {
    next.connection_status = CONNECTION.disconnecting;
  }

  if (next.connection_status !== CONNECTION.connected) {
    const off = next.connection_status === CONNECTION.disconnected;
    return {
      input: {
        ...next,
        channel_status: off ? CHANNEL.free : next.channel_status,
        recorder_status: off ? RECORDER.off : next.recorder_status,
        mission_id: off ? null : next.mission_id,
        message: null,
        quality: null,
        state: {
          liveInfo: null,
          links: input.state.links.map((link) => deadLink(link.name)),
          streamStats: null,
          agent: {
            links_at_start: null,
            residual_loss_pct: null,
            quality: null,
            links_active: null,
            quality_reason: null,
          },
        },
      },
      readings: [],
    };
  }

  if (faults.liveDrop) {
    if (isLive(next.channel_status)) {
      next.channel_status = CHANNEL.error;
      next.message = SIM_DROP_MESSAGE;
    }
  } else if (next.channel_status === CHANNEL.error && next.message === SIM_DROP_MESSAGE) {
    // The provoked drop was restored: the live is back.
    next.channel_status = CHANNEL.running;
    next.message = null;
  } else if (next.channel_status === CHANNEL.idle && rand() < 0.04) {
    next.channel_status = CHANNEL.running;
  } else if (next.channel_status === CHANNEL.running && rand() < 0.01) {
    next.channel_status = CHANNEL.error;
    next.message = "Video signal lost";
  } else if (next.channel_status === CHANNEL.error && rand() < 0.3) {
    next.channel_status = CHANNEL.running;
    next.message = null;
  }

  const justConnected = activeLinkCount(input.state.links) === 0;
  const links = input.state.links.map((link) => stepLink(link, rand, thresholds, justConnected));
  if (faults.degradedLink) {
    const index = links.findIndex((link) => link.rx_bitrate > 0);
    const previous = input.state.links[index];
    const target = links[index];
    if (target) links[index] = linkPoll(target.name, { rx: 500, rtt: 600, loss: 8 }, previous);
  }
  const active = activeLinkCount(links);
  const bitrate = totalRxBitrate(links);

  // The number of links is remembered when the live starts and forgotten when it ends.
  const remembered = input.state.agent.links_at_start;
  const linksAtStart = isLive(next.channel_status)
    ? (remembered ?? (active > 0 ? active : null))
    : null;

  // Stream counters after recovery, then the residual loss exactly as the real Agent computes it:
  // interval by interval on the `ip` group, averaged over the 10-second window.
  const packets = packetsIn(bitrate, SIM_TICK_MS);
  const lossPct = faults.highLoss ? SIM_HIGH_LOSS_PCT : simulatedResidualLossPct(links);
  const lost = Math.round((packets * lossPct) / 100);
  const streamStats = { ip: [ipStats(bitrate, packets, lost, input.state.streamStats?.ip?.[0])] };
  const reading = lossReading(streamStats, now);
  const readings = keepLossWindow([...window, ...(reading ? [reading] : [])], now);
  const residual = residualLossPct(readings, now);

  const health = { residualLossPct: residual ?? 0, activeLinks: active, linksAtStart };
  next.quality = inputQuality(health, thresholds);
  next.lat = round(input.lat + (rand() - 0.5) * 0.0004, 6);
  next.lon = round(input.lon + (rand() - 0.5) * 0.0004, 6);
  next.state = {
    liveInfo: input.state.liveInfo ?? { ...SIM_LIVE_INFO },
    links,
    streamStats,
    agent: {
      links_at_start: linksAtStart,
      residual_loss_pct: residual === null ? null : round(residual, 3),
      quality: next.quality,
      links_active: active,
      quality_reason: qualityReason(health, thresholds),
    },
  };
  return { input: next, readings };
}

/** What the simulator page remembers about one input between refreshes: never in the database. */
export interface SimMemoryEntry {
  links: LinkStatistic[];
  streamStats: StreamStats | null;
  readings: LossReading[];
  /** Quality class and time of the last `inputs.state` write. */
  written: { quality: SimQuality | null; at: number };
}
export type SimMemory = ReadonlyMap<string, SimMemoryEntry>;

export type SimRow = SimInput & { id: string };

/**
 * What one refresh sends for one input: an `InputState` of the Agent contract (the database finds
 * the input by `uid`), plus the row id the page uses; `state`, `lat` and `lon` only when due.
 */
export interface SimUpdate {
  id: string;
  uid: string;
  hub_index: number;
  channel_status: number;
  connection_status: number;
  recorder_status: number;
  message: string | null;
  mission_id: string | null;
  quality: SimQuality | null;
  state?: InputStateJson;
  lat?: number;
  lon?: number;
}

export interface SimSample {
  input_id: string;
  link_name: string;
  rx_kbps: number;
  rtt_ms: number;
  loss_pct: number;
}

/**
 * One refresh of the fake StreamHub. Connection, live and recording states and the quality class
 * are written at once; `inputs.state` and the position when the class or a state changes,
 * otherwise at most every 5 seconds. Live parameters and the links at start come from the
 * database row (commands change them); links, counters and readings from the page's memory.
 */
export function simulateTick(
  rows: readonly SimRow[],
  memory: SimMemory,
  options: {
    now: number;
    rand?: () => number;
    thresholds?: QualityThresholds;
    faults?: Readonly<Record<string, InputFaults>>;
  },
): { updates: SimUpdate[]; samples: SimSample[]; memory: Map<string, SimMemoryEntry> } {
  const { now, rand = Math.random, thresholds = DEFAULT_QUALITY_THRESHOLDS, faults = {} } = options;
  const updates: SimUpdate[] = [];
  const samples: SimSample[] = [];
  const nextMemory = new Map<string, SimMemoryEntry>();

  for (const row of rows) {
    const remembered = memory.get(row.id);
    const current: SimInput = remembered
      ? {
          ...row,
          state: { ...row.state, links: remembered.links, streamStats: remembered.streamStats },
        }
      : row;
    const context: StepContext = { readings: remembered?.readings ?? [] };
    const inputFaults = faults[row.id];
    if (inputFaults) context.faults = inputFaults;
    const { input: next, readings } = stepInput(current, rand, thresholds, now, context);

    const stateChanged =
      next.connection_status !== row.connection_status ||
      next.channel_status !== row.channel_status ||
      next.state.agent.links_at_start !== row.state.agent.links_at_start;
    const write =
      stateChanged || shouldWriteState(remembered?.written ?? null, next.quality, now);

    updates.push({
      id: row.id,
      uid: row.uid,
      hub_index: row.hub_index,
      channel_status: next.channel_status,
      connection_status: next.connection_status,
      recorder_status: next.recorder_status,
      message: next.message,
      mission_id: next.mission_id,
      quality: next.quality,
      ...(write ? { state: next.state, lat: next.lat, lon: next.lon } : {}),
    });
    for (const link of next.state.links) {
      if (link.rx_bitrate <= 0) continue;
      samples.push({
        input_id: row.id,
        link_name: link.name,
        rx_kbps: link.rx_bitrate,
        rtt_ms: link.rtt,
        loss_pct: link.rx_percent_lost,
      });
    }
    nextMemory.set(row.id, {
      links: next.state.links,
      streamStats: next.state.streamStats,
      readings,
      written:
        write || !remembered ? { quality: next.quality, at: now } : remembered.written,
    });
  }
  return { updates, samples, memory: nextMemory };
}

export interface SimCommandEffect {
  channel_status?: number;
  recorder_status?: number;
  /** New value of `state.agent.links_at_start`. */
  links_at_start?: number | null;
  /** Fields merged into `state.liveInfo`. */
  live_info?: LiveInfo;
}

const paramValue = (params: unknown): number | null => {
  const value =
    params !== null && typeof params === "object" ? (params as { value?: unknown }).value : null;
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
};

/**
 * What a completed command changes on its input; other commands only report done. The recorder
 * state StreamHub reports is taken to be its own recording: recording on the unit changes nothing
 * the app can read.
 */
export function commandEffect(
  type: string,
  input: Pick<SimInput, "channel_status" | "connection_status" | "recorder_status"> & {
    /** Links carrying data now: remembered as the starting point when a live begins. */
    active_links?: number;
  },
  params?: unknown,
): SimCommandEffect {
  if (input.connection_status !== CONNECTION.connected) return {};
  if (type === COMMAND.liveStart) {
    if (isLive(input.channel_status)) return {};
    const active = input.active_links ?? 0;
    return { channel_status: CHANNEL.running, links_at_start: active > 0 ? active : null };
  }
  if (type === COMMAND.liveStop) return { channel_status: CHANNEL.idle, links_at_start: null };
  if (type === COMMAND.recordHubStart) return { recorder_status: RECORDER.running };
  if (type === COMMAND.recordHubStop) return { recorder_status: RECORDER.off };
  const value = paramValue(params);
  if (type === COMMAND.liveSetLatency && value !== null) return { live_info: { delay: value } };
  if (type === COMMAND.liveSetBitrate && value !== null) {
    return { live_info: { videoCappedBitrate: value } };
  }
  return {};
}

/** What the fake Agent reports as `hub_last_error` while the fake StreamHub is made to fail. */
export const SIM_HUB_ERRORS = {
  unreachable: "StreamHub did not answer (simulated)",
  auth_error: "401 Unauthorized: wrong api key (simulated)",
} as const;
export type SimHubFault = keyof typeof SIM_HUB_ERRORS;

/** A command taken in charge while StreamHub fails ends with the Agent's own error code. */
export const SIM_COMMAND_ERRORS: Record<SimHubFault, string> = {
  unreachable: COMMAND_ERROR.hubUnreachable,
  auth_error: COMMAND_ERROR.hubAuthError,
};

/** A seeded input as the fake Agent sends it: `custom_name` belongs to the organization, never sent. */
export function toInputState({ custom_name: _custom, ...input }: SimInput): InputState {
  return input;
}

/** The seeded outputs as the fake Agent sends them, each with the `uid` of the input it carries. */
export function seedOutputStates(inputs: readonly SimInput[]): OutputState[] {
  return seedOutputs().map(({ inputIndex, ...output }) => {
    const input = inputIndex === null ? undefined : inputs[inputIndex];
    return {
      ...output,
      input_uid: input?.uid ?? null,
      // SDI and NDI: 0 stop, 2 play; IP: 1 idle, 2 running (StreamHub codes).
      status: input ? 2 : output.kind === "ip" ? 1 : 0,
    };
  });
}

/** Status of a fake output: nothing routed, carrying a live input, or carrying an idle one. */
export function simOutputStatus(inputChannel: number | null): number {
  if (inputChannel === null) return 0;
  return inputChannel === CHANNEL.running ? 2 : 1;
}

/** `inputs.state` after a command's effect: the links at start and the live parameters it changed. */
export function applyEffectToState(state: InputStateJson, effect: SimCommandEffect): InputStateJson {
  return {
    ...state,
    liveInfo:
      effect.live_info && state.liveInfo ? { ...state.liveInfo, ...effect.live_info } : state.liveInfo,
    agent:
      effect.links_at_start === undefined
        ? state.agent
        : { ...state.agent, links_at_start: effect.links_at_start },
  };
}

/** Faults that make the fake Agent send an alert event, as the real Agent will. */
export type SimAlertFault = "liveDrop" | "disconnected" | "highLoss" | "mute";

export interface SimAlertPlan {
  event: "live.dropped" | "unit.disconnected" | "loss.high" | "agent.offline";
  /** The event is about one input, or about the whole fake StreamHub. */
  scope: "input" | "hub";
  /** How long the fault must last before the event is sent. */
  delayMs: number;
  value?: number;
  durationS?: number;
  /** Restoring the fault closes the alert. A dropped live feed is a moment, not a condition. */
  clears: boolean;
}

export const SIM_ALERTS: Record<SimAlertFault, SimAlertPlan> = {
  liveDrop: { event: "live.dropped", scope: "input", delayMs: 0, clears: false },
  disconnected: { event: "unit.disconnected", scope: "input", delayMs: 0, clears: true },
  highLoss: {
    event: "loss.high",
    scope: "input",
    delayMs: 10_000,
    value: SIM_HIGH_LOSS_PCT,
    durationS: 10,
    clears: true,
  },
  mute: { event: "agent.offline", scope: "hub", delayMs: 60_000, durationS: 60, clears: true },
};

/**
 * What the fake Agent does with a new command:
 * - `ignore`: the Agent is silent, the command stays queued and expires;
 * - `fail`: it starts and fails, because StreamHub does not answer;
 * - `stall`: it starts and never ends: the database closes it after 60 seconds;
 * - `complete`: it starts and is done after the simulator's delay.
 */
export type SimCommandPlan = "ignore" | "fail" | "stall" | "complete";

export function simCommandPlan(faults: {
  mute: boolean;
  hubFault: SimHubFault | null;
  noResponse: boolean;
}): SimCommandPlan {
  if (faults.mute) return "ignore";
  if (faults.noResponse) return "stall";
  return faults.hubFault ? "fail" : "complete";
}

/** A queued command is due once it has waited the simulator's delay. */
export function isCommandDue(createdAt: number, now: number): boolean {
  return now - createdAt >= SIM_COMMAND_DELAY_MS;
}

/** The fake StreamHub sends a preview image only for inputs that are connected or on air. */
export function wantsPreview(input: { connection_status: number }): boolean {
  return input.connection_status === CONNECTION.connected;
}
