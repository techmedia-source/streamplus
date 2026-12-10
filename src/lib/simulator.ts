import { isPreviewHost } from "./environment";
import {
  DEFAULT_QUALITY_THRESHOLDS,
  inputQuality,
  linkQuality,
  residualLossPct,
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
export const SIM_OUTPUT_COUNT = 4;
/** Link samples of the fake StreamHub older than this are deleted at each refresh. */
export const SIM_SAMPLE_RETENTION_MS = 10 * 60_000;
/** Size of one transport packet of the fake stream, used to turn bitrate into packet counters. */
export const SIM_PACKET_BYTES = 1316;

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

export interface SimLink {
  name: string;
  rx_kbps: number;
  rtt_ms: number;
  loss_pct: number;
}

export interface SimState {
  simulated: true;
  video: string;
  bitrate_kbps: number;
  latency_ms: number;
  battery_pct: number;
  links: SimLink[];
  /** Links carrying data now. */
  active_links: number;
  /** Links carrying data when the live started; null while there is no live. */
  links_at_start: number | null;
  /** Stream counters after recovery, as StreamHub reports them (cumulative). */
  rx_packets: number;
  rx_lost_packets: number;
  /** Residual loss of the last refresh, in percent. */
  residual_loss_pct: number;
}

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
  state: SimState;
}

const activeCount = (links: SimLink[]) => links.filter((link) => link.rx_kbps > 0).length;
const isLive = (channel: number) => channel === CHANNEL.running || channel === CHANNEL.error;

/**
 * What recovery leaves behind in the fake stream: a small share of the links' raw loss when two or
 * more links back each other up, a larger one on a single link.
 */
export function simulatedResidualLossPct(links: SimLink[]): number {
  const active = links.filter((link) => link.rx_kbps > 0);
  const total = active.reduce((sum, link) => sum + link.rx_kbps, 0);
  if (total === 0) return 0;
  const raw = active.reduce((sum, link) => sum + link.loss_pct * link.rx_kbps, 0) / total;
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

function freshLink(name: string, rand: () => number): SimLink {
  const wired = name === "Ethernet";
  return {
    name,
    rx_kbps: Math.round((wired ? 4000 : 1200) + rand() * (wired ? 2000 : 1800)),
    rtt_ms: Math.round((wired ? 12 : 45) + rand() * 40),
    loss_pct: round(rand() * 0.4, 2),
  };
}

/** The fake StreamHub starts with a believable mix: live, connected and switched-off units. */
export function seedInputs(rand: () => number = Math.random): SimInput[] {
  return SEED.map((seed, index) => {
    const connected = seed.connection === CONNECTION.connected;
    const links = seed.links.map((name) =>
      connected ? freshLink(name, rand) : { name, rx_kbps: 0, rtt_ms: 0, loss_pct: 0 },
    );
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
        simulated: true,
        video: "1080i50",
        bitrate_kbps: connected ? links.reduce((sum, link) => sum + link.rx_kbps, 0) : 0,
        latency_ms: 1500,
        battery_pct: Math.round(55 + rand() * 45),
        links,
        active_links: connected ? links.length : 0,
        links_at_start: connected && isLive(seed.channel) ? links.length : null,
        rx_packets: 0,
        rx_lost_packets: 0,
        residual_loss_pct: 0,
      },
    };
  });
}

export function seedOutputs() {
  return Array.from({ length: SIM_OUTPUT_COUNT }, (_, index) => ({
    kind: "sdi" as const,
    hub_key: String(index + 1),
    name: `SDI ${index + 1}`,
    mode: "1080i50",
    /** Position in `seedInputs` of the input routed at the start, when there is one. */
    inputIndex: index < 2 ? index : null,
  }));
}

const DEAD = { rx_kbps: 0, rtt_ms: 0, loss_pct: 0 };

function stepLink(
  link: SimLink,
  rand: () => number,
  thresholds: QualityThresholds,
  justConnected: boolean,
): SimLink {
  if (link.rx_kbps === 0) {
    // A unit that just connected brings all its links up; a link that dropped comes back later.
    return justConnected || rand() < 0.2 ? freshLink(link.name, rand) : link;
  }
  const cellular = link.name !== "Ethernet";
  // Now and then a cellular link drops, or degrades for a while and then recovers.
  if (cellular && rand() < 0.01) return { name: link.name, ...DEAD };
  const degraded = linkQuality(link, thresholds) !== "good";
  const spike = !degraded && cellular && rand() < 0.04;
  const recover = degraded && rand() < 0.3;
  if (spike) {
    return {
      name: link.name,
      rx_kbps: Math.round(link.rx_kbps * 0.4),
      rtt_ms: Math.round(180 + rand() * 320),
      loss_pct: round(1.5 + rand() * 7, 2),
    };
  }
  if (recover) return freshLink(link.name, rand);
  return {
    name: link.name,
    rx_kbps: Math.round(clamp(link.rx_kbps * (0.92 + rand() * 0.16), 300, 8000)),
    rtt_ms: Math.round(clamp(link.rtt_ms + (rand() - 0.5) * 14, 8, 900)),
    loss_pct: round(clamp(link.loss_pct + (rand() - 0.5) * 0.3, 0, 20), 2),
  };
}

/** One refresh of one input: connection and live state drift, links fluctuate, the unit moves. */
export function stepInput(
  input: SimInput,
  rand: () => number = Math.random,
  thresholds: QualityThresholds = DEFAULT_QUALITY_THRESHOLDS,
): SimInput {
  const next: SimInput = { ...input, state: { ...input.state } };

  if (input.connection_status === CONNECTION.disconnected) {
    if (rand() < 0.06) next.connection_status = CONNECTION.connecting;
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
      ...next,
      channel_status: off ? CHANNEL.free : next.channel_status,
      recorder_status: off ? RECORDER.off : next.recorder_status,
      mission_id: off ? null : next.mission_id,
      message: null,
      quality: null,
      state: {
        ...next.state,
        bitrate_kbps: 0,
        links: input.state.links.map((link) => ({ name: link.name, ...DEAD })),
        active_links: 0,
        links_at_start: null,
        residual_loss_pct: 0,
      },
    };
  }

  if (next.channel_status === CHANNEL.idle && rand() < 0.04) next.channel_status = CHANNEL.running;
  else if (next.channel_status === CHANNEL.running && rand() < 0.01) {
    next.channel_status = CHANNEL.error;
    next.message = "Video signal lost";
  } else if (next.channel_status === CHANNEL.error && rand() < 0.3) {
    next.channel_status = CHANNEL.running;
    next.message = null;
  }

  const justConnected = activeCount(input.state.links) === 0;
  const links = input.state.links.map((link) => stepLink(link, rand, thresholds, justConnected));
  const active = activeCount(links);
  const bitrate = links.reduce((sum, link) => sum + link.rx_kbps, 0);

  // The number of links is remembered when the live starts and forgotten when it ends.
  const remembered = input.state.links_at_start ?? null;
  const linksAtStart = isLive(next.channel_status)
    ? (remembered ?? (active > 0 ? active : null))
    : null;

  // Stream counters after recovery: what the real Agent reads from streamStats.
  const expected = Math.round((bitrate * 1000 * (SIM_TICK_MS / 1000)) / (SIM_PACKET_BYTES * 8));
  const lost = Math.round((expected * simulatedResidualLossPct(links)) / 100);
  const residual = residualLossPct(lost, expected - lost);

  next.quality = inputQuality(
    { residualLossPct: residual, activeLinks: active, linksAtStart },
    thresholds,
  );
  next.lat = round(input.lat + (rand() - 0.5) * 0.0004, 6);
  next.lon = round(input.lon + (rand() - 0.5) * 0.0004, 6);
  next.state = {
    ...input.state,
    links,
    bitrate_kbps: bitrate,
    battery_pct: round(clamp(input.state.battery_pct - rand() * 0.05, 5, 100), 1),
    active_links: active,
    links_at_start: linksAtStart,
    rx_packets: (input.state.rx_packets ?? 0) + expected - lost,
    rx_lost_packets: (input.state.rx_lost_packets ?? 0) + lost,
    residual_loss_pct: round(residual, 3),
  };
  return next;
}

export interface SimCommandEffect {
  channel_status?: number;
  recorder_status?: number;
  state?: { links_at_start: number | null };
}

/** What a completed command changes on its input; other commands only report done. */
export function commandEffect(
  type: string,
  input: Pick<SimInput, "channel_status" | "connection_status" | "recorder_status"> & {
    /** Links carrying data now: remembered as the starting point when a live begins. */
    active_links?: number;
  },
): SimCommandEffect {
  if (input.connection_status !== CONNECTION.connected) return {};
  if (type === "live.start") {
    if (isLive(input.channel_status)) return {};
    const active = input.active_links ?? 0;
    return {
      channel_status: CHANNEL.running,
      state: { links_at_start: active > 0 ? active : null },
    };
  }
  if (type === "live.stop")
    return { channel_status: CHANNEL.idle, state: { links_at_start: null } };
  if (type === "record.start") return { recorder_status: RECORDER.running };
  if (type === "record.stop") return { recorder_status: RECORDER.off };
  return {};
}

/** A queued command is due once it has waited the simulator's delay. */
export function isCommandDue(createdAt: number, now: number): boolean {
  return now - createdAt >= SIM_COMMAND_DELAY_MS;
}

/** The fake StreamHub sends a preview image only for inputs that are connected or on air. */
export function wantsPreview(input: { connection_status: number }): boolean {
  return input.connection_status === CONNECTION.connected;
}
