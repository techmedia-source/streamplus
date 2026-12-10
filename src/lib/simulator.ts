import { isPreviewHost } from "./environment";
import type { OrgRole } from "./roles";

/** The simulator refreshes the fake StreamHub this often. */
export const SIM_TICK_MS = 2_000;
/** A queued command is completed this long after it was sent. */
export const SIM_COMMAND_DELAY_MS = 800;
export const SIM_INPUT_COUNT = 8;
export const SIM_OUTPUT_COUNT = 4;
/** Link samples of the fake StreamHub older than this are deleted at each refresh. */
export const SIM_SAMPLE_RETENTION_MS = 10 * 60_000;
/** Marker stored in `streamhubs.capabilities`: the simulator only ever touches hubs carrying it. */
export const SIM_CAPABILITIES = { simulated: true } as const;

/** StreamHub codes, as documented by its API. */
export const CHANNEL = { free: 0, idle: 1, running: 2, error: 3 } as const;
export const CONNECTION = {
  disconnected: 0,
  connected: 1,
  connecting: 2,
  disconnecting: 3,
} as const;
export const RECORDER = { disabled: 0, off: 1, on: 2, error: 3, running: 4 } as const;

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

export type SimQuality = "good" | "warn" | "bad";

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

/** Thresholds the simulator uses to grade a contribution from its links. */
export const SIM_LOSS_WARN_PCT = 1;
export const SIM_LOSS_BAD_PCT = 5;
export const SIM_RTT_WARN_MS = 150;
export const SIM_RTT_BAD_MS = 400;

export function qualityFor(links: SimLink[]): SimQuality {
  const active = links.filter((link) => link.rx_kbps > 0);
  if (active.length === 0) return "bad";
  const total = active.reduce((sum, link) => sum + link.rx_kbps, 0);
  const loss = active.reduce((sum, link) => sum + link.loss_pct * link.rx_kbps, 0) / total;
  const rtt = Math.max(...active.map((link) => link.rtt_ms));
  if (loss >= SIM_LOSS_BAD_PCT || rtt >= SIM_RTT_BAD_MS) return "bad";
  if (loss >= SIM_LOSS_WARN_PCT || rtt >= SIM_RTT_WARN_MS) return "warn";
  return "good";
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
      quality: connected ? qualityFor(links) : null,
      state: {
        simulated: true,
        video: "1080i50",
        bitrate_kbps: connected ? links.reduce((sum, link) => sum + link.rx_kbps, 0) : 0,
        latency_ms: 1500,
        battery_pct: Math.round(55 + rand() * 45),
        links,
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

function stepLink(link: SimLink, rand: () => number): SimLink {
  if (link.rx_kbps === 0) return freshLink(link.name, rand);
  // Now and then a cellular link degrades for a while, then recovers.
  const degraded = link.loss_pct >= SIM_LOSS_WARN_PCT || link.rtt_ms >= SIM_RTT_WARN_MS;
  const spike = !degraded && link.name !== "Ethernet" && rand() < 0.04;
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
export function stepInput(input: SimInput, rand: () => number = Math.random): SimInput {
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
        links: input.state.links.map((link) => ({ ...link, rx_kbps: 0, rtt_ms: 0, loss_pct: 0 })),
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

  const links = input.state.links.map((link) => stepLink(link, rand));
  next.quality = qualityFor(links);
  next.lat = round(input.lat + (rand() - 0.5) * 0.0004, 6);
  next.lon = round(input.lon + (rand() - 0.5) * 0.0004, 6);
  next.state = {
    ...input.state,
    links,
    bitrate_kbps: links.reduce((sum, link) => sum + link.rx_kbps, 0),
    battery_pct: round(clamp(input.state.battery_pct - rand() * 0.05, 5, 100), 1),
  };
  return next;
}

/** What a completed command changes on its input; other commands only report done. */
export function commandEffect(
  type: string,
  input: Pick<SimInput, "channel_status" | "connection_status" | "recorder_status">,
): Partial<Pick<SimInput, "channel_status" | "recorder_status">> {
  if (input.connection_status !== CONNECTION.connected) return {};
  if (type === "live.start") return { channel_status: CHANNEL.running };
  if (type === "live.stop") return { channel_status: CHANNEL.idle };
  if (type === "record.start") return { recorder_status: RECORDER.running };
  if (type === "record.stop") return { recorder_status: RECORDER.off };
  return {};
}

/** A queued command is due once it has waited the simulator's delay. */
export function isCommandDue(createdAt: number, now: number): boolean {
  return now - createdAt >= SIM_COMMAND_DELAY_MS;
}
