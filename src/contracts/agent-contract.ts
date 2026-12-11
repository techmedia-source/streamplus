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

/** Why the grade is not "good": no link carries data, loss left after recovery, links lost since the start. */
export type QualityReason = "no_links" | "residual_loss" | "links_lost";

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
  /** Links carrying data now; null while the unit is not connected. */
  links_active: number | null;
  /** Why the class is not "good"; null when it is, or while the unit is not connected. */
  quality_reason: QualityReason | null;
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

export interface InputStateJson {
  /** Null while the unit is not connected (StreamHub answers 404). */
  liveInfo: LiveInfo | null;
  links: LinkStatistic[];
  streamStats: StreamStats | null;
  agent: AgentState;
}

export const EMPTY_INPUT_STATE: InputStateJson = {
  liveInfo: null,
  links: [],
  streamStats: null,
  agent: {
    links_at_start: null,
    residual_loss_pct: null,
    quality: null,
    links_active: null,
    quality_reason: null,
  },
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
export function parseInputState(value: unknown): InputStateJson {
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
  const rawReason = rawAgent["quality_reason"];

  return {
    liveInfo,
    links,
    streamStats,
    agent: {
      links_at_start: num(rawAgent["links_at_start"]),
      residual_loss_pct: num(rawAgent["residual_loss_pct"]),
      quality: rawQuality === "good" || rawQuality === "warn" || rawQuality === "bad" ? rawQuality : null,
      links_active: num(rawAgent["links_active"]),
      quality_reason:
        rawReason === "no_links" || rawReason === "residual_loss" || rawReason === "links_lost"
          ? rawReason
          : null,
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
 * database function `agent_report_event` with the project's publishable key and its own token in
 * the `x-agent-token` header (compared through its SHA-256 hash, `agents.token_hash`; refused as
 * soon as `agents.revoked_at` is set). The function stores a row of `agent_events`, where the rule
 * is evaluated.
 *
 *   POST {SUPABASE_URL}/rest/v1/rpc/agent_report_event      x-agent-token: <token>
 *   { "_event": "loss.high", "_input": "<inputs.id>", "_payload": { ... } }
 *
 * The body field `_token` is still read when the header is missing, for compatibility only.
 * Answer: `{ ok: true, event_id, alert_id, resolved }` or `{ ok: false, error }` with
 * `unauthorized`, `org_suspended`, `rate_limited`, `invalid_event`, `invalid_payload` or
 * `forbidden` (an input or output of another StreamHub).
 */
export const AGENT_REPORT_EVENT_RPC = "agent_report_event";

/** Events the Agent may report; `agent.offline` and `command.no_response` come from the database. */
export const AGENT_EVENT_TYPES = ["live.dropped", "unit.disconnected", "loss.high", "output.error"] as const;
/**
 * Diagnostics of the Agent, recorded without opening an alert. `hub.unexpected_response`:
 * `{ endpoint, field, expected, got }`, where `endpoint` is the generic path (at most 80
 * characters; refused with `invalid_payload` when it holds `?`, `://` or `api_key`).
 * `agent.events_dropped`: `{ count }`.
 */
export const AGENT_DIAGNOSTIC_EVENT_TYPES = ["hub.unexpected_response", "agent.events_dropped"] as const;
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
 * only as its hash, never shown in the app), to be kept on the Agent's volume and sent in the
 * `x-agent-token` header of every other call. Errors: 401 `unauthorized`, 410 `token_used` / `token_expired` /
 * `token_revoked`, 403 `forbidden` / `organization_suspended`, 429 `rate_limited`.
 * The StreamHub API key never leaves the machine: it is only an environment variable there.
 */
export const REGISTER_AGENT_FUNCTION = "register-agent";

/**
 * Environment variables of the Agent container. The first three go on the `docker run` line; the
 * StreamHub ones live only in the env file on the local machine, never on the command line.
 */
export const AGENT_ENV = {
  backendUrl: "STREAMPLUS_URL",
  /** The publishable key of the web app, never the service role key: the Agent refuses that one. */
  backendKey: "STREAMPLUS_KEY",
  enrollToken: "STREAMPLUS_ENROLL_TOKEN",
  /** Default 1 (test mode: no command is executed on StreamHub); commands switch on only with 0. */
  dryRun: "STREAMPLUS_DRY_RUN",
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

/* ------------------------------------------------------------------------------------------------
 * Agent interface v1 ("StreamPlus — Interfaccia dell'Agent v1", 11 December 2026).
 *
 * After registration the Agent talks to StreamPlus only through the calls below, always with its
 * permanent token in the `x-agent-token` header and the project's publishable key (`apikey`).
 * The five database functions take the JSON body as it is:
 *
 *   POST {STREAMPLUS_URL}/rest/v1/rpc/<name>     x-agent-token: <token>     { ...body }
 *
 * and always answer 200 with `{ ok: true, ... }` or `{ ok: false, error }`. Names, fields and
 * error codes are the contract: app, simulator and Agent import them from this file.
 * ---------------------------------------------------------------------------------------------- */

export const AGENT_TOKEN_HEADER = "x-agent-token";

/** Any JSON value, as the database stores it in a `jsonb` column. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export const AGENT_RPC = {
  /** Every 5 s. */
  heartbeat: "agent_heartbeat",
  /** Every 1 s: changed rows; every 60 s a full snapshot. */
  syncState: "agent_sync_state",
  /** Every 5 s. */
  reportLinks: "agent_report_links",
  /** On a wake broadcast, and every 5 s anyway. */
  fetchCommands: "agent_fetch_commands",
  /** After every command. */
  completeCommand: "agent_complete_command",
  reportEvent: AGENT_REPORT_EVENT_RPC,
} as const;

/** Edge Function that stores thumbnails and broadcasts live previews. */
export const AGENT_PREVIEW_FUNCTION = "agent-preview";

export const AGENT_ERRORS = [
  /** Wrong or revoked token: the Agent stops, a new registration is needed. */
  "unauthorized",
  /** Suspended organization: the Agent stops writing and executing, and retries every 5 minutes. */
  "org_suspended",
  /** Too many calls: the Agent waits with a growing delay, up to 10 s. */
  "rate_limited",
  /** A reference to another StreamHub: the request is dropped and logged. */
  "forbidden",
  /** Data out of format: the request is dropped and logged. */
  "invalid_payload",
  /** Outcome for a command that was never taken: ignored. */
  "invalid_state",
  /** `agent_report_event` only: an event the Agent may not report. */
  "invalid_event",
  /** Unexpected failure inside the database: never an unhandled exception. */
  "internal_error",
] as const;
export type AgentError = (typeof AGENT_ERRORS)[number];

export type AgentResult<T> = ({ ok: true } & T) | { ok: false; error: AgentError };

/** Starting limits per Agent, per minute; to be tuned in the pilot. */
export const AGENT_LIMITS = {
  agent_heartbeat: { perMinute: 30, maxBytes: 16 * 1024 },
  agent_sync_state: { perMinute: 120, maxBytes: 256 * 1024, maxInputs: 64, maxOutputs: 64 },
  agent_report_links: { perMinute: 30, maxSamples: 64 },
  agent_fetch_commands: { perMinute: 240 },
  agent_complete_command: { perMinute: 120, maxBytes: 32 * 1024 },
  agent_report_event: { perMinute: AGENT_EVENTS_PER_MINUTE, maxBytes: 8 * 1024 },
} as const;

export type HubStatus = "ok" | "unreachable" | "auth_error";

/** What StreamHub says about itself (GET /main): sent at start and every 10 minutes. */
export interface HubInfo {
  version?: string;
  isoVersion?: string;
  abusAPIVersion?: string;
  capabilities?: Record<string, unknown>;
}

export interface HeartbeatRequest {
  agent_version: string;
  hub_status: HubStatus;
  hub_last_error: string | null;
  hub_info: HubInfo | null;
  /** The Agent executes no command: the database refuses commands for its StreamHub (`agent_dry_run`). */
  dry_run?: boolean;
  /** When this Agent process started, ISO 8601. */
  started_at?: string;
}

export interface AgentConfig {
  poll_ms: number;
  command_poll_ms: number;
  /** Realtime Broadcast channel on which a data-free `wake` event announces a new command. */
  wake_topic: string;
  /** Thresholds of `org_quality_settings`. */
  quality: Record<string, number>;
  /** The firmware is not approved yet: the Agent syncs state but receives no command. */
  read_only: boolean;
}

export interface HeartbeatResponse {
  server_time: string;
  /** Inputs with an open watch session: only these get a live preview every second. */
  watched_inputs: string[];
  config: AgentConfig;
}

/** Event of the wake broadcast; its payload is empty. */
export const WAKE_EVENT = "wake";

/**
 * One element of `inputs` in `agent_sync_state`. The database knows an input by `uid`, never by
 * its index. A field left out keeps the value the database has; `custom_name` is never sent.
 */
export interface InputState {
  /** `uid` of GET /inputs. */
  uid: string;
  /** Position in the list, from 1. */
  hub_index: number;
  hardware_id?: string | null;
  display_name?: string | null;
  /** 0-3 */
  channel_status?: number;
  /** 0-3 */
  connection_status?: number;
  /** 0-4 */
  recorder_status?: number;
  product?: string | null;
  firmware?: string | null;
  lat?: number | null;
  lon?: number | null;
  message?: string | null;
  mission_id?: string | null;
  /** Computed by the Agent. */
  quality?: QualityClass | null;
  /** The content of `inputs.state`. */
  state?: InputStateJson;
}

export type OutputKind = "sdi" | "ndi" | "ip";

/** One element of `outputs` in `agent_sync_state`, known by `kind` and `hub_key`. */
export interface OutputState {
  kind: OutputKind;
  /** `uid` of the output; for IP outputs `name` is only a label. */
  hub_key: string;
  name?: string | null;
  status?: number;
  /** `uid` of the input on this output; the database translates it to `input_id`. */
  input_uid?: string | null;
  lockstate?: boolean;
  /** IP outputs only. */
  mode?: string | null;
  message?: string | null;
}

export interface SyncStateRequest {
  /** The poll of StreamHub succeeded: `agents.last_poll_at` advances. */
  poll_ok: boolean;
  /**
   * Every 60 s: all rows. An input missing from a full snapshot becomes free, an output missing
   * from it is marked not present (`outputs.present`); neither is ever deleted.
   */
  full: boolean;
  inputs: InputState[];
  outputs: OutputState[];
}

export interface SyncStateResponse {
  inputs: { uid: string; id: string }[];
  outputs: { kind: OutputKind; hub_key: string; id: string }[];
}

export interface LinkSample {
  input_id: string;
  /** Not more than 60 s in the past or in the future. */
  ts: string;
  link_name: string;
  rx_kbps: number;
  rtt_ms: number;
  loss_pct: number;
}
export interface ReportLinksRequest {
  samples: LinkSample[];
}
export interface ReportLinksResponse {
  /** Samples of inputs that are not live are not stored. */
  inserted: number;
}

/** One element of `commands` in `agent_fetch_commands`: already `running` when it is returned. */
export interface Command {
  id: string;
  type: string;
  params: Record<string, JsonValue>;
  /** The Agent always finds the input by `uid` in the GET /inputs it just read. */
  input: { id: string; uid: string; hub_index: number } | null;
  /** Only for `route.*` and `distribute.*`. */
  output?: { kind: OutputKind; hub_key: string; name: string | null };
  expires_at: string;
}
export interface FetchCommandsRequest {
  /** Default 10. */
  max?: number;
}
export interface FetchCommandsResponse {
  commands: Command[];
}

/** Command types the database hands to an Agent; `route.ndi` stays out until verified on the unit. */
export function isAgentCommandType(type: string): boolean {
  return (
    /^(live|record|mojo|forward)\.[a-z0-9_.]+$/.test(type) ||
    type === "route.sdi" ||
    type === "route.ip" ||
    type === "files.list"
  );
}

/** `result` of `agent_complete_command`. */
export interface Esito {
  hub_status_code: number;
  hub_response: JsonValue;
  /** The Agent read the state again and confirmed the change. */
  verified: boolean;
  duration_ms: number;
}
export interface CompleteCommandRequest {
  command_id: string;
  status: "done" | "failed";
  result: Esito | null;
  error: string | null;
}
export interface CompleteCommandResponse {
  /** The one-minute check had already closed the command: the outcome is kept beside it. */
  late: boolean;
}

/** Errors the Agent writes in `error` of a failed command. */
export const COMMAND_ERROR = {
  /** StreamHub did not answer. */
  hubUnreachable: "hub_unreachable",
  /** StreamHub refused the Agent's API key. */
  hubAuthError: "hub_auth_error",
  /** The input's `uid` is no longer in GET /inputs: never executed on another input. */
  inputNotFound: "input_not_found",
  /** The output is no longer in GET /outputs. */
  outputNotFound: "output_not_found",
  invalidParams: "invalid_params",
  /** A type the Agent does not execute: `mojo.*`, `forward.*`, `files.list`, `route.ndi`. */
  unsupportedType: "unsupported_type",
  /** Received after its `expires_at`. */
  commandExpired: "command_expired",
  /** The Agent runs in test mode. */
  dryRun: "dry_run",
  /** StreamHub answered with an error. */
  hubError: "hub_error",
  /** No conclusion within 45 seconds. */
  hubTimeout: "hub_timeout",
  /** StreamHub accepted the call but its state did not confirm it within 10 s: not a success. */
  unverified: "unverified",
} as const;

/**
 * `agent-preview` Edge Function:
 *
 *   POST {STREAMPLUS_URL}/functions/v1/agent-preview?input_id=<uuid>&mode=thumb|live
 *   x-agent-token: <token>      content-type: image/jpeg      body: the JPEG
 *   x-audio-levels: [{"peak":-12,"decay":-20}]     (mode=live only)
 *
 * `thumb` replaces `previews/{org_id}/{input_id}.jpg`; `live` broadcasts a `PreviewFrame` on
 * `preview:{input_id}`, only while the input is watched.
 */
export const PREVIEW_MODES = ["thumb", "live"] as const;
export type PreviewMode = (typeof PREVIEW_MODES)[number];
export const PREVIEW_MAX_BYTES = 150 * 1024;
export const PREVIEW_AUDIO_HEADER = "x-audio-levels";
