/**
 * Contract between the StreamPlus Agent and the app for `inputs.state`.
 *
 * The Agent copies three StreamHub REST API 3.3.0 responses into `inputs.state` without renaming
 * a field, and adds its own section (`agent`) for what StreamHub does not report:
 *
 *   liveInfo     GET /inputs/{id}/live/info      -> liveInfo
 *   links        GET /inputs/{id}/linkStats      -> links_stats
 *   streamStats  GET /inputs/{id}/streamStats    -> ip, video, audio, mpegts-down, mpegts-up
 *
 * The simulator writes this shape and the input detail reads it; neither uses any other.
 */
export const STREAMHUB_API_VERSION = "3.3.0";

/** `liveInfo` of GET /inputs/{id}/live/info. */
export interface LiveInfo {
  /** 'CBR' | 'VBR' | 'CAPPED_VBR' */
  videoBitrateMode?: string;
  /** e.g. 'HDTV_1080I', 'HDTV_720P', 'FHD', 'SD'. */
  resolution?: string;
  /** 'MONO' | 'DUAL MONO' | 'STEREO' */
  audioChannelMode?: string;
  /** Live latency in ms. */
  delay?: number;
  /** Capped video bitrate in kbit/s. */
  videoCappedBitrate?: number;
  videoMinBitrate?: number;
  videoMaxBitrate?: number;
  /** Minimum and maximum live latency in ms. */
  liveMinLatency?: number;
  liveMaxLatency?: number;
  liveProfileID?: string;
  /** 'PATTERN' | 'ANALOG' | 'SDI' | 'HDMI' */
  videoInput?: string;
  /** 'FR_50_HZ' | 'FR_59_94_HZ' | 'FR_60_HZ' */
  videoFrequency?: string;
}

/** One entry of `links_stats` of GET /inputs/{id}/linkStats. */
export interface LinkStatistic {
  /** Name of the network interface. */
  name: string;
  itf_name?: string;
  /** Input bitrate in kbit/s. */
  rx_bitrate: number;
  /** Output bitrate in kbit/s. */
  tx_bitrate: number;
  /** Network latency in ms. */
  rtt: number;
  /** One-way delay in ms. */
  owdR: number;
  /** Whole percent, as StreamHub reports it. */
  rx_percent_lost: number;
  rx_lost_nb_packets: number;
  tx_percent_lost: number;
  tx_lost_nb_packets: number;
  recv_packets: number;
  recv_bytes: number;
  send_packets: number;
  send_bytes: number;
}

/** One entry of a group of GET /inputs/{id}/streamStats. Counters are cumulative. */
export interface StreamStatsEntry {
  name: string;
  rx_bitrate: number;
  rx_fec_bitrate: number;
  rx_fec_corrected: number;
  rx_fec_corr_percent: number;
  rx_packets: number;
  rx_bytes: number;
  /** Input dropped packets. */
  rx_drop_packets: number;
  /** Output lost packets: what recovery could not repair. */
  rx_lost_packets: number;
  rx_retrans_packets: number;
  tx_bitrate: number;
  tx_packets: number;
  tx_bytes: number;
  tx_drop_packets: number;
  tx_lost_packets: number;
  tx_retrans_packets: number;
}

export const STREAM_STATS_GROUPS = ["ip", "video", "audio", "mpegts-down", "mpegts-up"] as const;
export type StreamStatsGroup = (typeof STREAM_STATS_GROUPS)[number];
export type StreamStats = Partial<Record<StreamStatsGroup, StreamStatsEntry[]>>;

/** Residual loss is computed on this group of `streamStats`. */
export const RESIDUAL_LOSS_GROUP: StreamStatsGroup = "ip";
/** Residual loss is the mean of the intervals that fall in this window. */
export const RESIDUAL_LOSS_WINDOW_MS = 10_000;

/** The cumulative counters of the `ip` group at one poll. */
export interface LossReading {
  /** Time of the poll, epoch milliseconds. */
  ts: number;
  rx_packets: number;
  rx_lost_packets: number;
}

/** What the Agent adds to the StreamHub data. */
export interface AgentState {
  /** Links carrying data when the live started; null while there is no live. */
  links_at_start: number | null;
  /** Residual loss in percent over the last 10 seconds; null when no interval is usable. */
  residual_loss_pct: number | null;
  /** Readings of the current window. An Agent that keeps them in memory may omit this. */
  loss_readings?: LossReading[];
}

export interface InputState {
  /** Null while the unit is not connected (StreamHub answers 404). */
  liveInfo: LiveInfo | null;
  links: LinkStatistic[];
  streamStats: StreamStats | null;
  agent: AgentState;
}

export const EMPTY_INPUT_STATE: InputState = {
  liveInfo: null,
  links: [],
  streamStats: null,
  agent: { links_at_start: null, residual_loss_pct: null },
};

/** Sum of the `ip` group counters at one poll; null when StreamHub gave none. */
export function lossReading(stats: StreamStats | null, ts: number): LossReading | null {
  const entries = stats?.[RESIDUAL_LOSS_GROUP];
  if (!entries || entries.length === 0) return null;
  return {
    ts,
    rx_packets: entries.reduce((sum, entry) => sum + entry.rx_packets, 0),
    rx_lost_packets: entries.reduce((sum, entry) => sum + entry.rx_lost_packets, 0),
  };
}

/** Readings still inside the 10-second window, oldest first. */
export function keepLossWindow(readings: readonly LossReading[], now: number): LossReading[] {
  return readings
    .filter((reading) => reading.ts <= now && now - reading.ts <= RESIDUAL_LOSS_WINDOW_MS)
    .sort((a, b) => a.ts - b.ts);
}

/**
 * Residual loss in percent. For every pair of consecutive readings in the window: difference of
 * `rx_lost_packets` divided by difference of `rx_packets`. The result is the mean of those
 * intervals. An interval in which a counter went down (StreamHub or unit restarted) is discarded,
 * and so is one in which no packet arrived. Null when no interval is left.
 */
export function residualLossPct(readings: readonly LossReading[], now: number): number | null {
  const window = keepLossWindow(readings, now);
  const intervals: number[] = [];
  for (let index = 1; index < window.length; index += 1) {
    const previous = window[index - 1];
    const current = window[index];
    if (!previous || !current) continue;
    const packets = current.rx_packets - previous.rx_packets;
    const lost = current.rx_lost_packets - previous.rx_lost_packets;
    if (packets < 0 || lost < 0 || packets === 0) continue;
    intervals.push((lost / packets) * 100);
  }
  if (intervals.length === 0) return null;
  return intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
}

/** Links carrying data now. */
export function activeLinkCount(links: readonly LinkStatistic[]): number {
  return links.filter((link) => link.rx_bitrate > 0).length;
}

/** Bitrate received over all links, in kbit/s. */
export function totalRxBitrate(links: readonly LinkStatistic[]): number {
  return links.reduce((sum, link) => sum + link.rx_bitrate, 0);
}

/** "HDTV_1080I" + "FR_50_HZ" -> "1080i · 50 Hz"; null when StreamHub reports neither. */
export function videoFormatLabel(info: LiveInfo | null): string | null {
  if (!info) return null;
  const parts: string[] = [];
  if (info.resolution) {
    const scan = /^HDTV_(\d+)([IP])$/.exec(info.resolution);
    parts.push(
      scan ? `${scan[1]}${(scan[2] ?? "").toLowerCase()}` : info.resolution.replaceAll("_", " "),
    );
  }
  if (info.videoFrequency) {
    const rate = /^FR_(\d+)(?:_(\d+))?_HZ$/.exec(info.videoFrequency);
    parts.push(
      rate
        ? `${rate[1]}${rate[2] ? `.${rate[2]}` : ""} Hz`
        : info.videoFrequency.replaceAll("_", " "),
    );
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

type Raw = Record<string, unknown>;
const record = (value: unknown): Raw | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const list = (value: unknown): Raw[] =>
  Array.isArray(value)
    ? (value as unknown[]).flatMap((item): Raw[] => {
        const entry = record(item);
        return entry ? [entry] : [];
      })
    : [];

const LIVE_TEXT = [
  "videoBitrateMode",
  "resolution",
  "audioChannelMode",
  "liveProfileID",
  "videoInput",
  "videoFrequency",
] as const;
const LIVE_NUMBERS = [
  "delay",
  "videoCappedBitrate",
  "videoMinBitrate",
  "videoMaxBitrate",
  "liveMinLatency",
  "liveMaxLatency",
] as const;
const LINK_NUMBERS = [
  "rx_bitrate",
  "tx_bitrate",
  "rtt",
  "owdR",
  "rx_percent_lost",
  "rx_lost_nb_packets",
  "tx_percent_lost",
  "tx_lost_nb_packets",
  "recv_packets",
  "recv_bytes",
  "send_packets",
  "send_bytes",
] as const;
const STREAM_NUMBERS = [
  "rx_bitrate",
  "rx_fec_bitrate",
  "rx_fec_corrected",
  "rx_fec_corr_percent",
  "rx_packets",
  "rx_bytes",
  "rx_drop_packets",
  "rx_lost_packets",
  "rx_retrans_packets",
  "tx_bitrate",
  "tx_packets",
  "tx_bytes",
  "tx_drop_packets",
  "tx_lost_packets",
  "tx_retrans_packets",
] as const;

function numbers<K extends string>(source: Raw, keys: readonly K[]): Record<K, number> {
  const result = {} as Record<K, number>;
  for (const key of keys) result[key] = num(source[key]) ?? 0;
  return result;
}

/** Reads `inputs.state` as the contract; anything missing or malformed becomes empty. */
export function parseInputState(value: unknown): InputState {
  const source = record(value);
  if (!source) return EMPTY_INPUT_STATE;

  const rawLive = record(source["liveInfo"]);
  let liveInfo: LiveInfo | null = null;
  if (rawLive) {
    liveInfo = {};
    for (const key of LIVE_TEXT) {
      const text = rawLive[key];
      if (typeof text === "string") liveInfo[key] = text;
    }
    for (const key of LIVE_NUMBERS) {
      const number = num(rawLive[key]);
      if (number !== null) liveInfo[key] = number;
    }
  }

  const links = list(source["links"]).flatMap((raw): LinkStatistic[] =>
    typeof raw["name"] === "string" ? [{ name: raw["name"], ...numbers(raw, LINK_NUMBERS) }] : [],
  );

  const rawStats = record(source["streamStats"]);
  let streamStats: StreamStats | null = null;
  if (rawStats) {
    streamStats = {};
    for (const group of STREAM_STATS_GROUPS) {
      if (!Array.isArray(rawStats[group])) continue;
      streamStats[group] = list(rawStats[group]).map((raw) => ({
        name: typeof raw["name"] === "string" ? raw["name"] : "",
        ...numbers(raw, STREAM_NUMBERS),
      }));
    }
  }

  const rawAgent = record(source["agent"]) ?? {};
  const readings = list(rawAgent["loss_readings"]).flatMap((raw): LossReading[] => {
    const ts = num(raw["ts"]);
    const packets = num(raw["rx_packets"]);
    const lost = num(raw["rx_lost_packets"]);
    return ts === null || packets === null || lost === null
      ? []
      : [{ ts, rx_packets: packets, rx_lost_packets: lost }];
  });

  return {
    liveInfo,
    links,
    streamStats,
    agent: {
      links_at_start: num(rawAgent["links_at_start"]),
      residual_loss_pct: num(rawAgent["residual_loss_pct"]),
      ...(readings.length > 0 ? { loss_readings: readings } : {}),
    },
  };
}
