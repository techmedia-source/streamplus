import { Backoff } from "./backoff.js";
import { CommandExecutor, DEFAULT_EXECUTOR } from "./commands.js";
import type { Config } from "./config.js";
import {
  EVENTS,
  LIMITS,
  type Command,
  type HeartbeatRequest,
  type HubInfo,
  type HubStatus,
  type InputState,
  type LinkSample,
  type OutputState,
} from "./contract.js";
import { EventQueue } from "./events.js";
import { fitJpeg } from "./jpeg.js";
import type { Logger } from "./log.js";
import { DEFAULT_THRESHOLDS, thresholdsFrom, type Thresholds } from "./quality.js";
import { ShapeError } from "./shapes.js";
import {
  CHANNEL_RUNNING,
  EventDetector,
  StateTracker,
  isActive,
  outputKey,
  withinLimits,
  type InputDetail,
} from "./state.js";
import type { Store } from "./store.js";
import { HubError, StreamHubClient, type HubInput } from "./streamhub.js";
import { ApiError, type StreamPlusClient } from "./streamplus.js";
import { AGENT_VERSION } from "./version.js";
import type { WakeChannel } from "./wake.js";

export interface Timings {
  heartbeatMs: number;
  /** Revoked: one check every 10 minutes, nothing else. */
  revokedCheckMs: number;
  /** Suspended organization: only the heartbeat, every 5 minutes. */
  suspendedCheckMs: number;
  fullSyncMs: number;
  linksMs: number;
  thumbMs: number;
  liveMs: number;
  liveInfoMs: number;
  hubInfoMs: number;
  eventsMs: number;
  pollFailedSyncMs: number;
  backoffMinMs: number;
  backoffMaxMs: number;
  hubTimeoutMs: number;
  commandTimeoutMs: number;
  verifyMs: number;
  verifyPollMs: number;
  issueRepeatMs: number;
  /** Lower bounds for the frequencies the heartbeat brings. */
  minPollMs: number;
  minCommandPollMs: number;
}

export const DEFAULT_TIMINGS: Timings = {
  heartbeatMs: 5_000,
  revokedCheckMs: 600_000,
  suspendedCheckMs: 300_000,
  fullSyncMs: 60_000,
  linksMs: 5_000,
  thumbMs: 5_000,
  liveMs: 1_000,
  liveInfoMs: 5_000,
  hubInfoMs: 600_000,
  eventsMs: 2_000,
  pollFailedSyncMs: 5_000,
  backoffMinMs: 1_000,
  backoffMaxMs: 60_000,
  hubTimeoutMs: 3_000,
  commandTimeoutMs: DEFAULT_EXECUTOR.timeoutMs,
  verifyMs: DEFAULT_EXECUTOR.verifyMs,
  verifyPollMs: DEFAULT_EXECUTOR.verifyPollMs,
  issueRepeatMs: 600_000,
  minPollMs: 600,
  minCommandPollMs: 1_000,
};

export type Mode = "running" | "suspended" | "revoked";

export const REVOKED_MESSAGE = "Agent revocato: reinstallare dalla procedura guidata";

/** A cycle that never overlaps itself: `fn` returns the wait before its next run. */
class Loop {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private again = false;
  private stopped = true;

  constructor(private readonly name: string, private readonly fn: () => Promise<number>, private readonly log: Logger) {}

  start(delayMs = 0): void {
    this.stopped = false;
    this.schedule(delayMs);
  }
  /** Run now, or once more right after the run in progress. */
  trigger(): void {
    if (this.stopped) return;
    if (this.running) this.again = true;
    else this.schedule(0);
  }
  private schedule(ms: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), ms);
  }
  private async run(): Promise<void> {
    if (this.running || this.stopped) return;
    this.running = true;
    let next = 1_000;
    try {
      next = await this.fn();
    } catch (error) {
      // No unhandled error may stop the process.
      this.log.error("errore imprevisto in un ciclo", { loop: this.name, error });
    }
    this.running = false;
    if (this.again) {
      this.again = false;
      next = 0;
    }
    this.schedule(next);
  }
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    for (let waited = 0; this.running && waited < 5_000; waited += 20) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}

const clamp = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

export interface AgentDeps {
  config: Config;
  log: Logger;
  api: StreamPlusClient;
  wake: WakeChannel;
  store: Store;
  timings?: Partial<Timings>;
}

interface Snapshot {
  at: number;
  inputs: HubInput[];
  details: Map<string, InputDetail>;
}

export class Agent {
  private readonly log: Logger;
  private readonly api: StreamPlusClient;
  private readonly hub: StreamHubClient;
  private readonly t: Timings;
  private readonly executor: CommandExecutor;
  private readonly tracker = new StateTracker();
  private readonly detector = new EventDetector();
  private readonly queue = new EventQueue();
  private readonly startedAt = new Date().toISOString();

  private readonly apiBackoff: Backoff;
  private readonly hubBackoff: Backoff;
  private readonly rateBackoff = new Backoff(1_000, LIMITS.rateLimitMaxWaitMs);

  private readonly loops: Loop[];
  private readonly heartbeatLoop: Loop;
  private readonly pollLoop: Loop;
  private readonly commandLoop: Loop;

  private currentMode: Mode = "running";
  private apiDown = false;
  private hubState: HubStatus = "unreachable";
  private hubLastError: string | null = "non ancora interrogato";
  private hubEverOk = false;
  private hubInfo: HubInfo | null = null;
  private hubInfoAt = 0;
  private hubInfoPending = false;
  private configChecked = false;

  private pollMs = 1_000;
  private commandPollMs = 5_000;
  private wakeTopic: string | null = null;
  private wakeConnected = false;
  private readOnly = false;
  private watched = new Set<string>();
  private thresholds: Thresholds = DEFAULT_THRESHOLDS;
  private serverOffsetMs = 0;

  private needFull = true;
  private lastFullAt = 0;
  private lastPollFailedSyncAt = 0;
  private snapshot: Snapshot | null = null;
  private readonly details = new Map<string, InputDetail>();
  private readonly liveInfoAt = new Map<string, number>();
  private readonly inputIds = new Map<string, string>();
  private readonly outputIds = new Map<string, string>();
  private readonly thumbAt = new Map<string, number>();
  private readonly issueAt = new Map<string, number>();
  private readonly warnedAt = new Map<string, number>();
  /** The first heartbeat waits for the first reading of StreamHub, so it reports its real state. */
  private firstPollDone: () => void = () => undefined;
  private readonly firstPoll = new Promise<void>((resolve) => {
    this.firstPollDone = resolve;
  });

  constructor(private readonly deps: AgentDeps) {
    this.log = deps.log;
    this.api = deps.api;
    this.t = { ...DEFAULT_TIMINGS, ...deps.timings };
    this.hub = new StreamHubClient(deps.config.hub, {
      dryRun: deps.config.dryRun,
      timeoutMs: this.t.hubTimeoutMs,
      onIssue: (issue) => this.reportIssue(issue),
    });
    this.executor = new CommandExecutor(
      this.hub,
      this.log.child("comandi"),
      {
        dryRun: deps.config.dryRun,
        timeoutMs: this.t.commandTimeoutMs,
        verifyMs: this.t.verifyMs,
        verifyPollMs: this.t.verifyPollMs,
        expiryGraceMs: DEFAULT_EXECUTOR.expiryGraceMs,
      },
      (issue) => this.reportIssue(issue),
    );
    this.apiBackoff = new Backoff(this.t.backoffMinMs, this.t.backoffMaxMs);
    this.hubBackoff = new Backoff(this.t.backoffMinMs, this.t.backoffMaxMs);

    this.heartbeatLoop = new Loop("battito", () => this.heartbeat(), this.log);
    this.pollLoop = new Loop("stato", () => this.poll(), this.log);
    this.commandLoop = new Loop("comandi", () => this.commands(), this.log);
    this.loops = [
      this.heartbeatLoop,
      this.pollLoop,
      this.commandLoop,
      new Loop("link", () => this.links(), this.log),
      new Loop("anteprime", () => this.previews(), this.log),
      new Loop("eventi", () => this.events(), this.log),
    ];
  }

  get mode(): Mode {
    return this.currentMode;
  }
  get hubStatus(): HubStatus {
    return this.hubState;
  }
  get wakeUp(): boolean {
    return this.wakeConnected;
  }

  start(): void {
    this.log.info("Agent avviato", {
      version: AGENT_VERSION,
      dry_run: this.deps.config.dryRun,
      streamhub: `${this.deps.config.hub.protocol}:${this.deps.config.hub.port}`,
      tls_pinning: this.deps.config.hub.fingerprint !== null,
    });
    if (this.deps.config.dryRun) {
      this.log.warn("Modalità prova attiva: nessun comando viene eseguito su StreamHub (STREAMPLUS_DRY_RUN=0 per attivarli)");
    }
    this.pollLoop.start(0);
    this.heartbeatLoop.start(0);
    this.commandLoop.start(500);
    this.loops[3]?.start(this.t.linksMs);
    this.loops[4]?.start(this.t.liveMs);
    this.loops[5]?.start(this.t.eventsMs);
  }

  async stop(): Promise<void> {
    await Promise.all(this.loops.map((loop) => loop.stop()));
    await this.deps.wake.close();
    this.hub.close();
  }

  private serverNow(): number {
    return Date.now() + this.serverOffsetMs;
  }

  /** Same warning at most once a minute. */
  private warnOnce(key: string, msg: string, fields?: Record<string, unknown>): void {
    const now = Date.now();
    if (now - (this.warnedAt.get(key) ?? 0) < 60_000) return;
    this.warnedAt.set(key, now);
    this.log.warn(msg, fields);
  }

  private setMode(mode: Mode): void {
    if (this.currentMode === mode) return;
    this.currentMode = mode;
    if (mode === "revoked") this.log.error(REVOKED_MESSAGE, { outcome: "unauthorized" });
    else if (mode === "suspended") {
      this.log.warn("Organizzazione sospesa: comandi, stato e anteprime fermi, resta solo il battito ogni 5 minuti", {
        outcome: "org_suspended",
      });
    } else this.log.info("Agent di nuovo attivo", { outcome: "ok" });
  }

  /** What a failed call to StreamPlus means for the rest of the Agent. */
  private apiFailure(call: string, error: unknown): void {
    if (error instanceof ApiError) {
      switch (error.code) {
        case "unauthorized":
          this.setMode("revoked");
          this.heartbeatLoop.trigger();
          return;
        case "org_suspended":
          this.setMode("suspended");
          this.heartbeatLoop.trigger();
          return;
        case "rate_limited":
          this.log.debug("troppe chiamate: attesa", { call, outcome: "rate_limited" });
          return;
        case "invalid_state":
          return;
        case "invalid_api_key":
          this.apiDown = true;
          this.warnOnce("key", "STREAMPLUS_KEY rifiutata: se la chiave pubblica di StreamPlus è cambiata va aggiornata su questo Agent", {
            call,
            outcome: "invalid_api_key",
          });
          return;
        default:
          // forbidden, invalid_payload, invalid_event, internal_error: this request is dropped.
          this.log.error("richiesta rifiutata da StreamPlus", { call, outcome: error.code });
          return;
      }
    }
    if (!this.apiDown) this.log.warn("StreamPlus non raggiungibile", { call, outcome: error instanceof Error ? error.message : "error" });
    this.apiDown = true;
  }

  /* ------------------------------------------------------------------ heartbeat */

  private async heartbeat(): Promise<number> {
    await Promise.race([this.firstPoll, new Promise((resolve) => setTimeout(resolve, this.t.hubTimeoutMs * 2))]);
    const started = Date.now();
    const sendsInfo = this.hubInfoPending && this.hubInfo !== null;
    const body: HeartbeatRequest = {
      agent_version: AGENT_VERSION,
      hub_status: this.hubState,
      hub_last_error: this.hubState === "ok" ? null : (this.hubLastError ?? "").slice(0, 500),
      hub_info: sendsInfo ? this.hubInfo : null,
      dry_run: this.deps.config.dryRun,
      started_at: this.startedAt,
    };
    try {
      const answer = await this.api.heartbeat(body);
      if (sendsInfo) this.hubInfoPending = false;
      const wasDown = this.apiDown || this.currentMode !== "running";
      this.apiDown = false;
      this.apiBackoff.reset();
      this.rateBackoff.reset();
      this.setMode("running");
      if (wasDown) {
        // Back after a gap: the server may have missed anything, so everything is sent again.
        this.log.info("StreamPlus di nuovo raggiungibile: invio della fotografia completa", { outcome: "ok" });
        this.tracker.forget();
        this.needFull = true;
        this.pollLoop.trigger();
      }
      const serverTime = Date.parse(answer.server_time);
      if (Number.isFinite(serverTime)) this.serverOffsetMs = serverTime - Date.now();
      this.watched = new Set(Array.isArray(answer.watched_inputs) ? answer.watched_inputs.filter((id) => typeof id === "string") : []);
      const config = answer.config ?? ({} as Partial<typeof answer.config>);
      this.pollMs = clamp(config.poll_ms, this.t.minPollMs, 60_000, this.pollMs);
      this.commandPollMs = clamp(config.command_poll_ms, this.t.minCommandPollMs, 60_000, this.commandPollMs);
      this.thresholds = thresholdsFrom(config.quality);
      if (config.read_only === true && !this.readOnly) {
        this.log.warn("StreamHub in sola lettura: il firmware va approvato dalle Impostazioni di StreamPlus prima di ricevere comandi");
      }
      this.readOnly = config.read_only === true;
      if (typeof config.wake_topic === "string" && config.wake_topic !== "" && config.wake_topic !== this.wakeTopic) {
        this.wakeTopic = config.wake_topic;
        this.deps.wake.subscribe(
          config.wake_topic,
          () => this.commandLoop.trigger(),
          (connected) => {
            if (connected !== this.wakeConnected) {
              this.log.info(connected ? "canale di avviso collegato" : "canale di avviso non collegato: resta il controllo periodico dei comandi", {
                outcome: connected ? "ok" : "down",
              });
            }
            this.wakeConnected = connected;
          },
        );
      }
      await this.deps.store.touchHealth().catch(() => undefined);
      this.log.debug("battito", { duration_ms: Date.now() - started, outcome: "ok", hub_status: this.hubState });
      return this.t.heartbeatMs;
    } catch (error) {
      this.apiFailureFromHeartbeat(error);
      if (error instanceof ApiError) {
        if (error.code === "unauthorized") return this.t.revokedCheckMs;
        if (error.code === "org_suspended") return this.t.suspendedCheckMs;
        if (error.code === "rate_limited") return this.rateBackoff.next();
        if (error.code !== "invalid_api_key") return this.t.heartbeatMs;
      }
      return this.apiBackoff.next();
    }
  }

  private apiFailureFromHeartbeat(error: unknown): void {
    if (error instanceof ApiError && error.code === "unauthorized") this.setMode("revoked");
    else if (error instanceof ApiError && error.code === "org_suspended") this.setMode("suspended");
    else this.apiFailure("agent_heartbeat", error);
  }

  /* ------------------------------------------------------------------ StreamHub poll and state */

  private hubFailed(error: unknown): void {
    let status: HubStatus = "unreachable";
    let message = "errore imprevisto";
    if (error instanceof HubError) {
      status = error.kind === "auth" ? "auth_error" : "unreachable";
      message = error.message;
    } else if (error instanceof ShapeError) {
      this.reportIssue(error);
      message = error.message;
    } else {
      this.log.error("errore imprevisto nella lettura di StreamHub", { error });
    }
    const changed = this.hubState !== status || this.hubEverOk;
    if (this.hubState !== status || !this.hubBackoff.failing) {
      this.log.warn(status === "auth_error" ? "StreamHub rifiuta la api key" : "StreamHub non raggiungibile", {
        outcome: status,
        detail: message,
      });
    }
    this.hubState = status;
    this.hubLastError = message;
    this.hubEverOk = false;
    if (changed) this.heartbeatLoop.trigger();
  }

  private async readDetails(inputs: HubInput[], now: number): Promise<void> {
    const active = inputs.filter(isActive);
    for (const uid of [...this.details.keys()]) {
      if (!active.some((input) => input.uid === uid)) {
        this.details.delete(uid);
        this.liveInfoAt.delete(uid);
      }
    }
    await Promise.all(
      active.map(async (input) => {
        const before = this.details.get(input.uid);
        const infoDue = !before || now - (this.liveInfoAt.get(input.uid) ?? 0) >= this.t.liveInfoMs;
        try {
          const [links, streamStats, liveInfo] = await Promise.all([
            this.hub.linkStats(input.index),
            this.hub.streamStats(input.index),
            infoDue ? this.hub.liveInfo(input.index) : Promise.resolve(before?.liveInfo ?? null),
          ]);
          if (infoDue) this.liveInfoAt.set(input.uid, now);
          this.details.set(input.uid, { liveInfo, links: links ?? [], streamStats });
        } catch (error) {
          // One input's details failing does not stop the others: the last reading is kept.
          if (error instanceof ShapeError) this.reportIssue(error);
          else this.log.debug("dettagli di un ingresso non letti", { hub_index: input.index, error });
        }
      }),
    );
  }

  private async poll(): Promise<number> {
    try {
      return await this.pollOnce();
    } finally {
      this.firstPollDone();
    }
  }

  private async pollOnce(): Promise<number> {
    const started = Date.now();
    let inputs: HubInput[];
    let states: InputState[];
    let outputStates: OutputState[];
    try {
      if (!this.configChecked) {
        // Startup check: GET / and GET /config.
        await this.hub.configCheck();
        this.configChecked = true;
      }
      if (this.hubInfo === null || started - this.hubInfoAt >= this.t.hubInfoMs) {
        this.hubInfo = await this.hub.main();
        this.hubInfoAt = started;
        this.hubInfoPending = true;
        this.log.info("StreamHub raggiunto", { firmware: this.hubInfo.version ?? null, outcome: "ok" });
        this.heartbeatLoop.trigger();
      }
      const [list, outputs] = await Promise.all([this.hub.inputs(), this.hub.outputs()]);
      inputs = list;
      await this.readDetails(inputs, started);
      states = inputs.map((input) => this.tracker.buildInput(input, this.details.get(input.uid), this.thresholds, started));
      outputStates = outputs.map((output) => this.tracker.buildOutput(output, inputs));
    } catch (error) {
      this.hubFailed(error);
      this.snapshot = null;
      if (this.currentMode === "running" && started - this.lastPollFailedSyncAt >= this.t.pollFailedSyncMs) {
        this.lastPollFailedSyncAt = started;
        try {
          await this.api.syncState({ poll_ok: false, full: false, inputs: [], outputs: [] });
        } catch (failure) {
          this.apiFailure("agent_sync_state", failure);
        }
      }
      return this.hubBackoff.next();
    }

    if (this.hubState !== "ok") {
      if (this.hubBackoff.failing) this.log.info("StreamHub di nuovo raggiungibile", { outcome: "ok" });
      this.hubState = "ok";
      this.hubLastError = null;
      this.needFull = true;
      this.heartbeatLoop.trigger();
    }
    this.hubEverOk = true;
    this.hubBackoff.reset();
    this.snapshot = { at: started, inputs, details: new Map(this.details) };

    for (const found of this.detector.detect(inputs, states, outputStates, this.thresholds, started)) {
      const inputId = found.uid ? (this.inputIds.get(found.uid) ?? null) : null;
      if (found.uid && !inputId && !found.output) continue;
      const payload = { ...found.payload };
      if (found.output) {
        const outputId = this.outputIds.get(found.output);
        if (!outputId) continue;
        payload["key"] = outputId;
      }
      this.queue.push({ event: found.event, inputId, payload });
    }

    if (this.currentMode !== "running") return this.pollMs;

    const full = this.needFull || started - this.lastFullAt >= this.t.fullSyncMs;
    const inputRows = withinLimits(full ? states : this.tracker.changedInputs(states, started), LIMITS.maxInputs);
    const outputRows = withinLimits(full ? outputStates : this.tracker.changedOutputs(outputStates), LIMITS.maxOutputs);
    if (inputRows.cut > 0 || outputRows.cut > 0) {
      this.warnOnce("limits", "più di 64 ingressi o uscite: quelli in eccesso non vengono inviati", {
        inputs_cut: inputRows.cut,
        outputs_cut: outputRows.cut,
      });
    }
    try {
      const answer = await this.api.syncState({ poll_ok: true, full, inputs: inputRows.rows, outputs: outputRows.rows });
      this.tracker.commit(inputRows.rows, outputRows.rows, started);
      if (full) {
        this.needFull = false;
        this.lastFullAt = started;
      }
      for (const row of answer.inputs ?? []) this.inputIds.set(row.uid, row.id);
      for (const row of answer.outputs ?? []) this.outputIds.set(outputKey(row), row.id);
      this.log.debug("stato inviato", {
        duration_ms: Date.now() - started,
        outcome: "ok",
        full,
        inputs: inputRows.rows.length,
        outputs: outputRows.rows.length,
      });
    } catch (error) {
      this.apiFailure("agent_sync_state", error);
      if (error instanceof ApiError && (error.code === "invalid_payload" || error.code === "forbidden")) {
        // Sending the same rows again would fail again: they are treated as sent.
        this.tracker.commit(inputRows.rows, outputRows.rows, started);
        if (full) {
          this.needFull = false;
          this.lastFullAt = started;
        }
      } else if (!(error instanceof ApiError)) {
        this.needFull = true;
      }
    }
    return this.pollMs;
  }

  /* ------------------------------------------------------------------ links */

  private async links(): Promise<number> {
    const snapshot = this.snapshot;
    if (this.currentMode !== "running" || this.apiDown || !snapshot) return this.t.linksMs;
    const ts = new Date(this.serverNow()).toISOString();
    const samples: LinkSample[] = [];
    for (const input of snapshot.inputs) {
      // Only for inputs that are live.
      if (input.channelStatus !== CHANNEL_RUNNING) continue;
      const inputId = this.inputIds.get(input.uid);
      if (!inputId) continue;
      for (const link of snapshot.details.get(input.uid)?.links ?? []) {
        samples.push({
          input_id: inputId,
          ts,
          link_name: link.name.slice(0, 80),
          rx_kbps: Math.round(link.rx_bitrate),
          rtt_ms: Math.round(link.rtt),
          loss_pct: link.rx_percent_lost,
        });
      }
    }
    // 64 samples per call, 30 calls a minute: two calls per round at most.
    const chunks = [samples.slice(0, LIMITS.maxSamples), samples.slice(LIMITS.maxSamples, LIMITS.maxSamples * 2)];
    if (samples.length > LIMITS.maxSamples * 2) {
      this.warnOnce("samples", "troppi link in diretta: alcuni campioni non vengono inviati", {
        cut: samples.length - LIMITS.maxSamples * 2,
      });
    }
    for (const chunk of chunks) {
      if (chunk.length === 0) continue;
      try {
        await this.api.reportLinks(chunk);
      } catch (error) {
        this.apiFailure("agent_report_links", error);
        break;
      }
    }
    return this.t.linksMs;
  }

  /* ------------------------------------------------------------------ commands */

  private async commands(): Promise<number> {
    if (this.currentMode !== "running" || this.apiDown || this.readOnly) return this.commandPollMs;
    let list: Command[];
    try {
      list = (await this.api.fetchCommands(10)).commands ?? [];
    } catch (error) {
      this.apiFailure("agent_fetch_commands", error);
      return error instanceof ApiError && error.code === "rate_limited" ? this.rateBackoff.next() : this.commandPollMs;
    }
    let touched = false;
    for (const command of list) {
      if (!command || typeof command.id !== "string" || typeof command.type !== "string") {
        this.log.error("comando non leggibile ricevuto da StreamPlus: ignorato");
        continue;
      }
      const outcome = await this.executor.execute(
        { ...command, params: command.params && typeof command.params === "object" ? command.params : {} },
        this.serverNow(),
      );
      touched ||= outcome.touchedHub;
      // Start the bounded read immediately, even if reporting the timeout needs a retry.
      const lateCheck = outcome.checkLate?.();
      const reported = await this.complete(command.id, outcome);
      if (lateCheck) {
        const late = await lateCheck;
        if (late && reported) await this.complete(command.id, late);
        else if (late) this.log.warn("esito tardivo non inviato: timeout non consegnato", { command_id: command.id });
      }
    }
    // The new state reaches the app at once, not at the next cycle.
    if (touched) this.pollLoop.trigger();
    return this.commandPollMs;
  }

  private async complete(commandId: string, outcome: { status: "done" | "failed"; result: unknown; error: string | null }): Promise<boolean> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const answer = await this.api.completeCommand({
          command_id: commandId,
          status: outcome.status,
          result: outcome.result as never,
          error: outcome.error,
        });
        if (answer.late) this.log.warn("esito arrivato dopo la chiusura del comando: conservato come esito in ritardo", { command_id: commandId, outcome: "late" });
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.code !== "rate_limited") {
          this.apiFailure("agent_complete_command", error);
          return false;
        }
        if (attempt === 3) {
          this.apiFailure("agent_complete_command", error);
          this.log.error("esito di un comando non consegnato", { command_id: commandId });
          return false;
        }
        await new Promise((resolve) => setTimeout(resolve, Math.min(this.t.backoffMinMs * 2 ** attempt, 8_000)));
      }
    }
    return false;
  }

  /* ------------------------------------------------------------------ previews */

  private async previews(): Promise<number> {
    const snapshot = this.snapshot;
    if (this.currentMode !== "running" || this.apiDown || !snapshot || this.hubState !== "ok") return this.t.liveMs;
    const now = Date.now();
    await Promise.all(
      snapshot.inputs.map(async (input) => {
        const inputId = this.inputIds.get(input.uid);
        if (!inputId || !isActive(input)) return;
        const live = this.watched.has(inputId);
        const thumb = now - (this.thumbAt.get(input.uid) ?? 0) >= this.t.thumbMs;
        if (!live && !thumb) return;
        try {
          const preview = await this.hub.preview(input.index);
          if (!preview) return;
          const jpeg = fitJpeg(preview.jpeg, LIMITS.previewBytes);
          if (!jpeg) {
            this.warnOnce(`jpeg:${input.uid}`, "anteprima non inviata: non è un JPEG o non si riesce a ridurla sotto 150 KB", {
              hub_index: input.index,
            });
            return;
          }
          if (jpeg !== preview.jpeg) {
            this.log.debug("anteprima ridotta", { hub_index: input.index, from_bytes: preview.jpeg.length, to_bytes: jpeg.length });
          }
          if (live) await this.api.preview(inputId, "live", jpeg, preview.audioLevels);
          if (thumb) {
            this.thumbAt.set(input.uid, now);
            await this.api.preview(inputId, "thumb", jpeg);
          }
        } catch (error) {
          if (error instanceof ShapeError) this.reportIssue(error);
          else if (error instanceof HubError) this.log.debug("anteprima non letta", { hub_index: input.index, error });
          else if (error instanceof ApiError && (error.code === "rate_limited" || error.code === "invalid_payload" || error.code === "forbidden")) {
            this.log.debug("anteprima rifiutata", { hub_index: input.index, outcome: error.code });
          } else this.apiFailure("agent-preview", error);
        }
      }),
    );
    return this.t.liveMs;
  }

  /* ------------------------------------------------------------------ events */

  /** "Risposta StreamHub inattesa": once per endpoint and field every 10 minutes. */
  reportIssue(issue: ShapeError): void {
    const key = `${issue.endpoint}|${issue.field}`;
    const now = Date.now();
    if (now - (this.issueAt.get(key) ?? 0) < this.t.issueRepeatMs) return;
    this.issueAt.set(key, now);
    this.log.warn("risposta StreamHub inattesa", {
      endpoint: issue.endpoint,
      field: issue.field,
      expected: issue.expected,
      got: issue.got,
    });
    // No secret and no StreamHub URL: only the generic path and the name of the field.
    this.queue.push({
      event: EVENTS.unexpectedResponse,
      inputId: null,
      payload: {
        endpoint: issue.endpoint.slice(0, 80),
        field: issue.field.slice(0, 80),
        expected: issue.expected.slice(0, 20),
        got: issue.got.slice(0, 20),
      },
    });
  }

  private async events(): Promise<number> {
    if (this.currentMode !== "running" || this.apiDown) return this.t.eventsMs;
    for (let sent = 0; sent < 20; sent += 1) {
      const next = this.queue.peek();
      if (!next) break;
      try {
        await this.api.reportEvent(next.event, next.inputId, next.payload);
        this.queue.shift();
      } catch (error) {
        if (error instanceof ApiError && !["rate_limited", "unauthorized", "org_suspended", "invalid_api_key"].includes(error.code)) {
          // Refused for good (an event the server does not admit yet, for example): dropped.
          this.log.debug("evento rifiutato da StreamPlus", { event: next.event, outcome: error.code });
          this.queue.shift();
          continue;
        }
        this.apiFailure("agent_report_event", error);
        return this.t.eventsMs;
      }
    }
    const dropped = this.queue.dropped;
    if (dropped > 0) {
      try {
        await this.api.reportEvent(EVENTS.eventsDropped, null, { count: dropped });
        this.queue.clearDropped(dropped);
      } catch (error) {
        if (error instanceof ApiError && !["rate_limited", "unauthorized", "org_suspended", "invalid_api_key"].includes(error.code)) {
          this.queue.clearDropped(dropped);
        } else this.apiFailure("agent_report_event", error);
      }
      this.log.warn("eventi scartati mentre StreamPlus non era raggiungibile", { count: dropped });
    }
    return this.t.eventsMs;
  }

  /** For tests: an event as if it had been detected. */
  enqueueEvent(event: string, inputId: string | null, payload: Record<string, never> = {}): void {
    this.queue.push({ event, inputId, payload });
  }
}
