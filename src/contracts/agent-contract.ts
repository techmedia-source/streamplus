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

/** Grade of a contribution, also stored in the `inputs.quality` column. */
export type QualityClass = "good" | "warn" | "bad";

/**
 * What the Agent adds to the StreamHub data. The readings of the 10-second window stay in the
 * Agent's memory: only the computed residual loss and the quality class are written here.
 */
export interface AgentState {
  /** Links carrying data when the live started; null while there is no live. */
  links_at_start: number | null;
  /** Residual loss in percent over the last 10 seconds; null when no interval is usable. */
  residual_loss_pct: number | null;
  /** Quality class computed by the Agent; null while the unit is not connected. */
  quality: QualityClass | null;
}

/** `inputs.state` is written when the quality class changes, otherwise at most this often. */
export const STATE_WRITE_INTERVAL_MS = 5_000;

/** Whether `inputs.state` is due: the class changed, or the last write is at least 5 s old. */
export function shouldWriteState(
  written: { quality: QualityClass | null; at: number } | null,
  quality: QualityClass | null,
  now: number,
): boolean {
  if (!written) return true;
  return written.quality !== quality || now - written.at >= STATE_WRITE_INTERVAL_MS;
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
  agent: { links_at_start: null, residual_loss_pct: null, quality: null },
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
  const rawQuality = rawAgent["quality"];

  return {
    liveInfo,
    links,
    streamStats,
    agent: {
      links_at_start: num(rawAgent["links_at_start"]),
      residual_loss_pct: num(rawAgent["residual_loss_pct"]),
      quality: rawQuality === "good" || rawQuality === "warn" || rawQuality === "bad" ? rawQuality : null,
    },
  };
}

/**
 * Live preview of an input, sent by the Agent on the private Realtime Broadcast topic
 * `preview:{input_id}` while a watch session is open on that input.
 */
export const PREVIEW_EVENT = "frame";
export function previewTopic(inputId: string): string {
  return `preview:${inputId}`;
}

/** One entry of `audioLevels` of GET /inputs/{id}/preview: dB from 0 down to -50. */
export interface AudioLevel {
  peak: number;
  decay: number;
}

export interface PreviewFrame {
  /** JPEG image, base64 without the data-URL prefix (`thumbnail` of GET /inputs/{id}/preview). */
  jpeg_base64: string;
  /** One entry per audio channel. */
  audio_levels: AudioLevel[];
}

export function parsePreviewFrame(value: unknown): PreviewFrame | null {
  const source = record(value);
  if (!source || typeof source["jpeg_base64"] !== "string" || source["jpeg_base64"] === "") {
    return null;
  }
  const audio_levels = list(source["audio_levels"]).flatMap((raw): AudioLevel[] => {
    const peak = num(raw["peak"]);
    const decay = num(raw["decay"]);
    return peak === null || decay === null ? [] : [{ peak, decay }];
  });
  return { jpeg_base64: source["jpeg_base64"], audio_levels };
}

/**
 * Commands the app writes to `commands.type`, with the StreamHub call the Agent makes for each.
 * Latency and bitrate carry `params = { value }` (ms, kbit/s), as the API body does.
 */
export const COMMAND = {
  /** GET /inputs/{id}/live/start */
  liveStart: "live.start",
  /** GET /inputs/{id}/live/stop */
  liveStop: "live.stop",
  /** POST /inputs/{id}/live/latency */
  liveSetLatency: "live.set_latency",
  /** POST /inputs/{id}/live/bitrate */
  liveSetBitrate: "live.set_bitrate",
  /** GET /inputs/{id}/record/start: recording on the field unit. */
  recordUnitStart: "record.start",
  /** GET /inputs/{id}/record/stop */
  recordUnitStop: "record.stop",
  /** GET /inputs/{id}/streamhubRecord/start: recording on StreamHub. */
  recordHubStart: "record.streamhub_start",
  /** GET /inputs/{id}/streamhubRecord/stop */
  recordHubStop: "record.streamhub_stop",
  /** GET /inputs/{id}/playStream/{output}/enable: the input goes to an SDI output. */
  routeSdi: "route.sdi",
  /** GET /inputs/{id}/playIPStream/{output}/enable: the input goes to an IP output. */
  routeIp: "route.ip",
} as const;
export type CommandType = (typeof COMMAND)[keyof typeof COMMAND];

/**
 * `params` of a route command: the row of `outputs` that receives the input of the command. The
 * Agent calls StreamHub with that row's `hub_key` (output identifier for SDI, output name for IP).
 * NDI outputs have no command yet: it will be `route.ndi`, never `route.ip`.
 */
export interface RouteParams {
  output_id: string;
}

export function parseRouteParams(value: unknown): RouteParams | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const id = (value as Record<string, unknown>)["output_id"];
  return typeof id === "string" && id.length > 0 ? { output_id: id } : null;
}

/**
 * How the Agent reports an alert event. It never holds the service role key: it calls the
 * database function `agent_report_event` with the project's publishable key and its own token
 * (compared through its SHA-256 hash, `agents.token_hash`; refused as soon as `agents.revoked_at`
 * is set). The function stores a row of `agent_events`, where the rule is evaluated.
 *
 *   POST {SUPABASE_URL}/rest/v1/rpc/agent_report_event
 *   { "_token": "...", "_event": "loss.high", "_input": "<inputs.id>", "_payload": { ... } }
 *
 * Answer: `{ ok: true, event_id, alert_id, resolved }` or `{ ok: false, error }` with
 * `unauthorized`, `rate_limited`, `invalid_event`, `invalid_payload` or `forbidden` (an input or
 * output of another StreamHub).
 */
export const AGENT_REPORT_EVENT_RPC = "agent_report_event";

/** Events the Agent may report; `agent.offline` and `command.no_response` come from the database. */
export const AGENT_EVENT_TYPES = ["live.dropped", "unit.disconnected", "loss.high", "output.error"] as const;
export type AgentEventType = (typeof AGENT_EVENT_TYPES)[number];

/** Frequency limits of `agent_report_event`, per minute. To be tuned in the pilot. */
export const AGENT_EVENTS_PER_MINUTE = 120;
export const AGENT_WRONG_TOKENS_PER_MINUTE = 10;

export interface AgentEventPayload {
  /** The condition ended: the open alert of that subject closes. */
  resolved?: true;
  /** Subject when it is not an input: the id of an output of the Agent's StreamHub. */
  key?: string;
  /** What the rule's threshold reads, e.g. the loss in percent. */
  value?: number;
  /** What the rule's duration reads: seconds the condition has lasted. */
  duration_s?: number;
}

/**
 * How the Agent gets its token. The install command carries a one-time enrollment token (valid
 * 30 minutes, stored only as its hash). At first start the Agent exchanges it once:
 *
 *   POST {STREAMPLUS_URL}/functions/v1/register-agent
 *   { "token": "<enrollment token>", "version": "1.0.0" }
 *
 * Answer 200 `{ token, agent_id, streamhub_id, org_id }`: `token` is the permanent token (stored
 * only as its hash, never shown in the app), to be kept on the Agent's volume and sent as `_token`
 * to `agent_report_event`. Errors: 401 `unauthorized`, 410 `token_used` / `token_expired` /
 * `token_revoked`, 403 `forbidden` / `organization_suspended`, 429 `rate_limited`.
 * The StreamHub API key never leaves the machine: it is only an environment variable there.
 */
export const REGISTER_AGENT_FUNCTION = "register-agent";

/**
 * Environment variables of the Agent container. The first two go on the `docker run` line; the
 * StreamHub ones live only in the env file on the local machine, never on the command line.
 */
export const AGENT_ENV = {
  backendUrl: "STREAMPLUS_URL",
  enrollToken: "STREAMPLUS_ENROLL_TOKEN",
  hubHost: "STREAMHUB_HOST",
  hubApiKey: "STREAMHUB_API_KEY",
  /** Optional: pins the StreamHub's TLS certificate. */
  hubTlsFingerprint: "STREAMHUB_TLS_FINGERPRINT",
} as const;

/** The env file with the StreamHub variables, created by hand next to the StreamHub. */
export const AGENT_ENV_FILE = "streamplus.env";
/** Permissions of the env file: readable by its owner only. */
export const AGENT_ENV_FILE_MODE = "600";

/** A one-time enrollment token stays valid this long (database rule). */
export const ENROLLMENT_VALID_MINUTES = 30;
