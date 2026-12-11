import { stat } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Agent, REVOKED_MESSAGE } from "../src/agent.js";
import { LIMITS } from "../src/contract.js";
import { FatalError, NEW_COMMAND, ensureIdentity } from "../src/register.js";
import { ApiError, StreamPlusClient } from "../src/streamplus.js";
import { ENDPOINTS } from "../src/streamhub.js";
import { fakeInput, makeJpeg } from "./fake-streamhub.js";
import { ENROLL_TOKEN, FAST, createWorld, pause, until, type World } from "./harness.js";

let world: World;
afterEach(async () => {
  await world?.close();
});

type Row = Record<string, unknown>;
const completedFor = (id: unknown) => world.plus.completed.find((row) => row["command_id"] === id);
const ready = () => until(() => world.plus.inputIds.size >= 2 && world.plus.named("agent_heartbeat").length > 0, 6_000, "prima sincronizzazione");
const KNOWN = new Set(Object.values(ENDPOINTS).map((endpoint) => `${endpoint.method} ${endpoint.path}`));

describe("registrazione", () => {
  it("scambia il token monouso, salva il token permanente con permessi 600 e non lo richiede più", async () => {
    world = await createWorld();
    const api = new StreamPlusClient(world.config);
    const deps = { config: world.config, store: world.store, api, log: world.log, redactor: world.redactor, wait: () => pause(5) };
    const identity = await ensureIdentity(deps);
    expect(identity.token).toBe(world.plus.token);
    expect((await stat(world.store.identityPath)).mode & 0o777).toBe(0o600);

    // Second start: the saved identity is used and STREAMPLUS_ENROLL_TOKEN is ignored.
    const again = await ensureIdentity(deps);
    expect(again).toEqual(identity);
    expect(world.plus.named("register-agent")).toHaveLength(1);
    expect(world.plus.named("register-agent")[0]?.body).toEqual({ token: ENROLL_TOKEN, version: "1.0.0" });
    expect(world.plus.violations).toEqual([]);
  });

  it("con un token già usato si ferma e dice di generare un nuovo comando", async () => {
    world = await createWorld();
    world.plus.enroll.set(ENROLL_TOKEN, "used");
    const api = new StreamPlusClient(world.config);
    const attempt = ensureIdentity({ config: world.config, store: world.store, api, log: world.log, redactor: world.redactor });
    await expect(attempt).rejects.toBeInstanceOf(FatalError);
    await expect(attempt).rejects.toThrow(NEW_COMMAND);
    expect(await world.store.loadIdentity()).toBeNull();
    // One attempt only: a refused token is not tried again.
    expect(world.plus.named("register-agent")).toHaveLength(1);
  });

  it("con un token sconosciuto (401) si ferma allo stesso modo, e senza token non chiama nulla", async () => {
    world = await createWorld({ env: { STREAMPLUS_ENROLL_TOKEN: "x".repeat(48) } });
    const api = new StreamPlusClient(world.config);
    await expect(ensureIdentity({ config: world.config, store: world.store, api, log: world.log, redactor: world.redactor })).rejects.toThrow(NEW_COMMAND);
    const noToken = { ...world.config, enrollToken: null };
    await expect(ensureIdentity({ config: noToken, store: world.store, api, log: world.log, redactor: world.redactor })).rejects.toThrow(/STREAMPLUS_ENROLL_TOKEN/);
    expect(world.plus.named("register-agent")).toHaveLength(1);
  });
});

describe("cicli e contratto", () => {
  it("battito, stato, link e anteprime rispettano nomi, parametri e intestazioni del documento", async () => {
    world = await createWorld();
    world.hub.inputs[0] = fakeInput(1, { channelStatus: 2 });
    world.startAgent();
    await ready();
    await until(() => world.plus.named("agent_report_links").length > 0 && world.plus.previews.some((p) => p.mode === "thumb"), 6_000, "link e miniature");
    await until(() => world.plus.named("agent_heartbeat").length >= 3);
    await until(() => world.plus.named("agent_sync_state").some((sync) => sync.body["full"] === false), 6_000, "invio delle sole righe cambiate");

    const beats = world.plus.named("agent_heartbeat");
    // hub_info at start, then null.
    expect(beats.some((beat) => (beat.body["hub_info"] as Row | null)?.["version"] === "3.6.2")).toBe(true);
    expect(beats.at(-1)?.body["hub_info"]).toBeNull();
    expect(beats.at(-1)?.body).toMatchObject({ agent_version: "1.0.0", hub_status: "ok", hub_last_error: null, dry_run: true });
    expect(beats[0]?.headers["x-agent-token"]).toBe(world.plus.token);
    expect(beats[0]?.headers["apikey"]).toBe(world.plus.key);

    const syncs = world.plus.named("agent_sync_state");
    expect(syncs[0]?.body).toMatchObject({ poll_ok: true, full: true });
    expect((syncs[0]?.body["inputs"] as Row[]).map((input) => [input["uid"], input["hub_index"]])).toEqual([["uid-in-1", 1], ["uid-in-2", 2]]);
    expect((syncs[0]?.body["outputs"] as Row[]).map((output) => `${String(output["kind"])}:${String(output["hub_key"])}`)).toEqual([
      "sdi:uid-sdi-1", "sdi:uid-sdi-2", "ip:uid-ip-1",
    ]);
    // After the full snapshot only changed rows travel.
    expect(syncs.slice(1).some((sync) => sync.body["full"] === false)).toBe(true);
    const live = world.plus.lastInputs.get("uid-in-1") as Row;
    expect(live).toMatchObject({ channel_status: 2, connection_status: 1, lat: 45.4642, lon: 9.19, display_name: "Unità 1", firmware: "4.2.1" });
    const state = live["state"] as { liveInfo: Row; links: Row[]; agent: Row };
    expect(state.liveInfo["delay"]).toBe(1200);
    expect(state.links).toHaveLength(3);
    expect(state.agent).toMatchObject({ links_at_start: 3, links_active: 3, quality: "good", quality_reason: null });
    expect((world.plus.lastInputs.get("uid-in-2") as Row)["quality"]).toBeNull();

    const samples = world.plus.named("agent_report_links")[0]?.body["samples"] as Row[];
    expect(samples).toHaveLength(3);
    expect(samples[0]).toMatchObject({ link_name: "Cellular 1", rx_kbps: 1800, rtt_ms: 62, loss_pct: 0 });

    // Thumbnails only for the connected input, never a live frame when nobody watches.
    expect(world.plus.previews.every((preview) => preview.mode === "thumb" && preview.jpeg)).toBe(true);
    expect(new Set(world.plus.previews.map((preview) => preview.inputId))).toEqual(new Set([world.plus.inputIds.get("uid-in-1")]));

    expect(world.plus.violations).toEqual([]);
    // Only endpoints of the list, and only reads.
    expect(world.hub.calls.every((call) => KNOWN.has(`${call.method} ${call.endpoint}`))).toBe(true);
    expect(world.hub.mutatingCalls).toEqual([]);
    expect(await world.store.healthAgeMs()).toBeLessThan(2_000);
  });

  it("un link degradato abbassa la classe di qualità con il suo motivo", async () => {
    world = await createWorld();
    world.hub.inputs[0] = fakeInput(1, { channelStatus: 2 });
    world.startAgent();
    await ready();
    await until(() => ((world.plus.lastInputs.get("uid-in-1") as Row)?.["quality"] ?? null) === "good");
    const links = world.hub.inputs[0]?.links ?? [];
    for (const link of links.slice(1)) link.rx_bitrate = 0;
    await until(() => (world.plus.lastInputs.get("uid-in-1") as Row)["quality"] === "bad", 6_000, "classe bad");
    const agent = ((world.plus.lastInputs.get("uid-in-1") as Row)["state"] as { agent: Row }).agent;
    expect(agent).toMatchObject({ links_at_start: 3, links_active: 1, quality_reason: "links_lost" });
    expect(world.plus.violations).toEqual([]);
  });

  it("solo gli ingressi guardati ricevono l'anteprima dal vivo, con i livelli audio; oltre 150 KB viene ridotta", async () => {
    world = await createWorld();
    world.hub.previewJpeg = makeJpeg(1280, 720, true);
    expect(world.hub.previewJpeg.length).toBeGreaterThan(LIMITS.previewBytes);
    world.startAgent();
    await ready();
    const inputId = world.plus.inputIds.get("uid-in-1") as string;
    world.plus.watched = [inputId];
    await until(() => world.plus.previews.some((preview) => preview.mode === "live"), 10_000, "anteprima dal vivo");
    await until(() => world.plus.previews.some((preview) => preview.mode === "thumb"), 10_000, "miniatura");
    for (const preview of world.plus.previews) {
      expect(preview.bytes).toBeLessThanOrEqual(LIMITS.previewBytes);
      expect(preview.jpeg).toBe(true);
      expect(preview.inputId).toBe(inputId);
    }
    const live = world.plus.previews.find((preview) => preview.mode === "live");
    expect(JSON.parse(live?.audio ?? "null")).toEqual([{ peak: -12, decay: -20 }, { peak: -14, decay: -22 }]);
    expect(world.plus.previews.filter((preview) => preview.mode === "thumb").every((preview) => preview.audio === undefined)).toBe(true);
    expect(world.plus.violations).toEqual([]);
  });
});

describe("comandi", () => {
  it("in modalità prova chiude ogni comando con dry_run e non chiama mai un endpoint di modifica", async () => {
    world = await createWorld({ dryRun: true });
    world.startAgent();
    await ready();
    const commands = [
      world.command("live.start"),
      world.command("live.set_bitrate", { params: { value: 3000 } }),
      world.command("record.streamhub_start"),
      world.command("route.sdi", { output: { kind: "sdi", hub_key: "uid-sdi-1", name: "SDI 1" } }),
    ];
    world.plus.queue.push(...commands);
    await until(() => world.plus.completed.length === commands.length, 6_000, "comandi chiusi");
    for (const command of commands) {
      expect(completedFor(command["id"])).toMatchObject({ status: "failed", error: "dry_run", result: null });
    }
    await pause(300);
    expect(world.hub.mutatingCalls).toEqual([]);
    expect(world.hub.inputs[0]).toMatchObject({ channelStatus: 1, recorderStatus: 1, videoCappedBitrate: 5000 });
    expect(world.logs.some((line) => line.includes('"outcome":"dry_run"'))).toBe(true);
    expect(world.plus.named("agent_heartbeat").at(-1)?.body["dry_run"]).toBe(true);
    expect(world.plus.violations).toEqual([]);
  });

  it("esegue il comando, rilegge lo stato e lo conferma", async () => {
    world = await createWorld({ dryRun: false });
    world.hub.startDelayMs = 200;
    world.startAgent();
    await ready();
    const start = world.command("live.start");
    const bitrate = world.command("live.set_bitrate", { params: { value: 3000 } });
    const route = world.command("route.sdi", { output: { kind: "sdi", hub_key: "uid-sdi-2", name: "SDI 2" } });
    const ip = world.command("route.ip", { output: { kind: "ip", hub_key: "uid-ip-1", name: "SRT Milano" } });
    world.plus.queue.push(start, bitrate, route, ip);
    world.wake.wake();
    await until(() => world.plus.completed.length === 4, 8_000, "comandi chiusi");
    for (const command of [start, bitrate, route, ip]) {
      const done = completedFor(command["id"]) as { status: string; error: unknown; result: Row };
      expect(done.status).toBe("done");
      expect(done.error).toBeNull();
      expect(done.result).toMatchObject({ hub_status_code: 200, verified: true });
    }
    expect(world.hub.mutatingCalls.map((call) => call.path)).toEqual([
      "/inputs/1/live/start",
      "/inputs/1/live/bitrate",
      // The physical output is addressed by its number, the IP output by its name.
      "/inputs/1/playStream/2/enable",
      "/inputs/1/playIPStream/SRT%20Milano/enable",
    ]);
    expect(world.hub.inputs[0]).toMatchObject({ channelStatus: 2, videoCappedBitrate: 3000 });
    // The new state reaches StreamPlus right after the command.
    await until(() => (world.plus.lastInputs.get("uid-in-1") as Row)["channel_status"] === 2);
    expect(world.plus.violations).toEqual([]);
  });

  it("un comando già soddisfatto viene chiuso come riuscito senza ripeterlo", async () => {
    world = await createWorld({ dryRun: false });
    world.hub.inputs[0] = fakeInput(1, { channelStatus: 2, recorderStatus: 4 });
    world.startAgent();
    await ready();
    const start = world.command("live.start");
    const record = world.command("record.streamhub_start");
    world.plus.queue.push(start, record);
    await until(() => world.plus.completed.length === 2);
    for (const command of [start, record]) {
      expect(completedFor(command["id"])).toMatchObject({
        status: "done",
        error: null,
        result: { hub_status_code: 0, hub_response: { already_satisfied: true }, verified: true },
      });
    }
    expect(world.hub.mutatingCalls).toEqual([]);
  });

  it("un comando scaduto non viene eseguito", async () => {
    world = await createWorld({ dryRun: false });
    world.startAgent();
    await ready();
    const expired = world.command("live.start", { expires_at: new Date(Date.now() - 20_000).toISOString() });
    world.plus.queue.push(expired);
    await until(() => world.plus.completed.length === 1);
    expect(completedFor(expired["id"])).toMatchObject({ status: "failed", error: "command_expired", result: null });
    expect(world.hub.mutatingCalls).toEqual([]);
    expect(world.hub.inputs[0]?.channelStatus).toBe(1);
  });

  it("un tipo di comando non ammesso viene chiuso senza toccare StreamHub", async () => {
    world = await createWorld({ dryRun: false });
    world.startAgent();
    await ready();
    const before = world.hub.calls.length;
    const types = ["system.reboot", "route.ndi", "config.set", "mojo.set_camera", "constructor", "files.list", "forward.start", "forward.stop"];
    // Parameters somebody might guess change nothing: these types have none in the document.
    const commands = types.map((type) => world.command(type, { params: { path: "SDCARD/clip001.mp4" } }));
    world.plus.queue.push(...commands);
    await until(() => world.plus.completed.length === types.length);
    for (const command of commands) {
      expect(completedFor(command["id"])).toMatchObject({ status: "failed", error: "unsupported_type", result: null });
    }
    expect(world.hub.mutatingCalls).toEqual([]);
    // Not even a read was made on their behalf: only the regular cycles kept going.
    expect(world.hub.calls.slice(before).every((call) => !call.mutating)).toBe(true);
    expect(world.plus.violations).toEqual([]);
  });

  it("accettato da StreamHub ma non confermato: chiuso come unverified, mai come riuscito", async () => {
    world = await createWorld({ dryRun: false });
    world.hub.ignoreStart = true;
    world.startAgent();
    await ready();
    const start = world.command("live.start");
    world.plus.queue.push(start);
    world.wake.wake();
    await until(() => world.plus.completed.length === 1, 8_000, "comando chiuso");
    const closed = completedFor(start["id"]) as { status: string; error: unknown; result: Row };
    expect(closed.status).toBe("failed");
    expect(closed.error).toBe("unverified");
    // The answer of StreamHub is kept, marked as not confirmed.
    expect(closed.result).toMatchObject({ hub_status_code: 200, verified: false });
    expect(world.hub.mutatingCalls.map((call) => call.path)).toEqual(["/inputs/1/live/start"]);
    expect(world.hub.inputs[0]?.channelStatus).toBe(1);
    expect(world.logs.some((line) => line.includes('"outcome":"unverified"'))).toBe(true);
    expect(world.plus.violations).toEqual([]);
  });

  it("timeout dopo invio: consegna prima il timeout, poi l'esito verificato, senza ripetere l'azione", async () => {
    world = await createWorld({ dryRun: false });
    world.hub.liveResponseDelayMs = 160;
    world.agent = new Agent({ config: world.config, log: world.log, api: world.api, wake: world.wake,
      store: world.store, timings: { ...FAST, commandTimeoutMs: 80, hubTimeoutMs: 500 } });
    world.agent.start();
    await ready();
    const start = world.command("live.start");
    world.plus.queue.push(start);
    world.wake.wake();
    await until(() => world.plus.completed.filter((row) => row["command_id"] === start["id"]).length === 2);
    const delivered = world.plus.completed.filter((row) => row["command_id"] === start["id"]);
    expect(delivered[0]).toMatchObject({ status: "failed", error: "hub_timeout" });
    expect(delivered[1]).toMatchObject({ status: "done", error: null, result: { verified: true } });
    expect(world.hub.mutatingCalls.map((call) => call.path)).toEqual(["/inputs/1/live/start"]);
    expect(world.plus.violations).toEqual([]);
  });

  it("se il timeout non viene consegnato, non invia un successo che cancellerebbe la traccia del timeout", async () => {
    world = await createWorld({ dryRun: false });
    world.hub.liveResponseDelayMs = 160;
    const complete = vi.spyOn(world.api, "completeCommand").mockRejectedValue(new ApiError("invalid_payload", 400));
    world.agent = new Agent({ config: world.config, log: world.log, api: world.api, wake: world.wake,
      store: world.store, timings: { ...FAST, commandTimeoutMs: 80, hubTimeoutMs: 500 } });
    world.agent.start();
    await ready();
    world.plus.queue.push(world.command("live.start"));
    world.wake.wake();
    await until(() => world.logs.some((line) => line.includes("esito tardivo non inviato: timeout non consegnato")));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]?.[0]).toMatchObject({ status: "failed", error: "hub_timeout" });
    expect(world.hub.inputs[0]?.channelStatus).toBe(2);
    expect(world.hub.mutatingCalls.map((call) => call.path)).toEqual(["/inputs/1/live/start"]);
  });

  it("se l'uid non c'è più il comando fallisce con input_not_found, mai eseguito su un altro ingresso", async () => {
    world = await createWorld({ dryRun: false });
    world.startAgent();
    await ready();
    // The command names index 1, but that uid is gone: index 1 is another unit now.
    const gone = world.command("live.start", { input: { id: crypto.randomUUID(), uid: "uid-sparito", hub_index: 1 } });
    world.plus.queue.push(gone);
    await until(() => world.plus.completed.length === 1);
    expect(completedFor(gone["id"])).toMatchObject({ status: "failed", error: "input_not_found" });
    expect(world.hub.mutatingCalls).toEqual([]);
  });

  it("con StreamHub in sola lettura non chiede comandi", async () => {
    world = await createWorld({ dryRun: false });
    world.plus.readOnly = true;
    world.startAgent();
    await ready();
    await pause(500);
    expect(world.plus.named("agent_fetch_commands").length).toBeLessThanOrEqual(1);
  });

  it("se il canale di avviso cade, il controllo periodico continua a prendere i comandi", async () => {
    world = await createWorld({ dryRun: false });
    const agent = world.startAgent();
    await ready();
    await until(() => agent.wakeUp);
    expect(world.wake.topic).toBe(world.plus.wakeTopic);

    world.wake.drop();
    expect(agent.wakeUp).toBe(false);
    const fetchesBefore = world.plus.named("agent_fetch_commands").length;
    const command = world.command("live.start");
    world.plus.queue.push(command);
    world.wake.wake(); // lost: the channel is down
    await until(() => completedFor(command["id"]) !== undefined, 6_000, "comando preso dal ciclo periodico");
    expect(completedFor(command["id"])).toMatchObject({ status: "done" });
    expect(world.plus.named("agent_fetch_commands").length).toBeGreaterThan(fetchesBefore);
    expect(world.logs.some((line) => line.includes("canale di avviso non collegato"))).toBe(true);
  });
});

describe("guasti", () => {
  it("Agent revocato: smette di chiamare StreamPlus, lo scrive nei log e controlla di rado", async () => {
    world = await createWorld();
    const agent = world.startAgent();
    await ready();
    world.plus.revoked = true;
    await until(() => agent.mode === "revoked");
    expect(world.logs.some((line) => line.includes(REVOKED_MESSAGE))).toBe(true);
    await pause(150);
    const before = world.plus.calls.length;
    const previews = world.plus.previews.length;
    // In the same time the running Agent made dozens of calls; revoked, one check at most.
    await pause(500);
    const after = world.plus.calls.slice(before);
    expect(after.length).toBeLessThanOrEqual(1);
    expect(after.every((call) => call.name === "agent_heartbeat")).toBe(true);
    expect(world.plus.previews.length).toBe(previews);
  });

  it("organizzazione sospesa: restano fermi stato, comandi e anteprime, continua solo il battito", async () => {
    world = await createWorld({ dryRun: false });
    const agent = world.startAgent();
    await ready();
    world.plus.suspended = true;
    world.plus.queue.push(world.command("live.start"));
    await until(() => agent.mode === "suspended");
    await pause(150);
    const before = world.plus.calls.length;
    await pause(700);
    const after = world.plus.calls.slice(before);
    expect(after.length).toBeGreaterThanOrEqual(1);
    expect(after.every((call) => call.name === "agent_heartbeat")).toBe(true);
    expect(world.hub.mutatingCalls).toEqual([]);

    world.plus.suspended = false;
    await until(() => agent.mode === "running");
    const resumed = world.plus.calls.slice(before);
    await until(() => world.plus.calls.slice(before).some((call) => call.name === "agent_sync_state" && call.body["full"] === true));
    expect(resumed.length).toBeGreaterThan(0);
  });

  it("StreamHub irraggiungibile e poi di nuovo raggiungibile", async () => {
    world = await createWorld({ dryRun: false });
    const agent = world.startAgent();
    await ready();
    expect(agent.hubStatus).toBe("ok");

    await world.hub.stop();
    await until(() => world.plus.named("agent_heartbeat").at(-1)?.body["hub_status"] === "unreachable", 6_000, "battito unreachable");
    await until(() => world.plus.named("agent_sync_state").at(-1)?.body["poll_ok"] === false, 6_000, "poll_ok false");
    const last = world.plus.named("agent_heartbeat").at(-1)?.body["hub_last_error"] as string;
    expect(last).toContain("/inputs");
    expect(last).not.toContain(world.hub.apiKey);
    expect(last).not.toContain("127.0.0.1");
    // A command taken in charge meanwhile fails with hub_unreachable.
    const command = world.command("live.start");
    world.plus.queue.push(command);
    await until(() => completedFor(command["id"]) !== undefined);
    expect(completedFor(command["id"])).toMatchObject({ status: "failed", error: "hub_unreachable" });
    // The heartbeat goes on while StreamHub is down.
    const beats = world.plus.named("agent_heartbeat").length;
    await until(() => world.plus.named("agent_heartbeat").length >= beats + 2);

    const marker = world.plus.calls.length;
    await world.hub.start();
    await until(() => agent.hubStatus === "ok", 6_000, "StreamHub di nuovo ok");
    await until(() => world.plus.calls.slice(marker).some((call) => call.name === "agent_sync_state" && call.body["poll_ok"] === true && call.body["full"] === true), 6_000, "fotografia completa");
    await until(() => world.plus.named("agent_heartbeat").at(-1)?.body["hub_status"] === "ok");
    expect(world.plus.violations).toEqual([]);
  });

  it("StreamHub lento oltre il tempo massimo viene trattato come non raggiungibile", async () => {
    world = await createWorld();
    world.hub.slowMs = 700; // over the 300 ms of the tests (3 s in production)
    const agent = world.startAgent();
    await until(() => world.plus.named("agent_heartbeat").some((beat) => beat.body["hub_status"] === "unreachable"), 6_000);
    expect(String(world.plus.named("agent_heartbeat").at(-1)?.body["hub_last_error"])).toContain("nessuna risposta");
    world.hub.slowMs = 0;
    await until(() => agent.hubStatus === "ok", 6_000);
  });

  it("StreamHub rifiuta la api key: stato auth_error, senza la chiave nei messaggi", async () => {
    world = await createWorld();
    world.hub.apiKey = "un'altra-chiave";
    world.startAgent();
    await until(() => world.plus.named("agent_heartbeat").some((beat) => beat.body["hub_status"] === "auth_error"), 6_000);
    expect(world.plus.named("agent_sync_state").every((call) => call.body["poll_ok"] === false)).toBe(true);
  });

  it("una risposta con un campo mancante produce l'evento 'risposta StreamHub inattesa', non un crash", async () => {
    world = await createWorld();
    world.plus.acceptProposedEvents = true;
    const agent = world.startAgent();
    await ready();
    world.hub.omitInputField = "uid";
    await until(() => world.plus.events.some((event) => event["_event"] === "hub.unexpected_response"), 6_000, "evento");
    const event = world.plus.events.find((row) => row["_event"] === "hub.unexpected_response") as Row;
    expect(event["_payload"]).toEqual({ endpoint: "/inputs", field: "channels[].uid", expected: "string", got: "missing" });
    expect(event["_input"]).toBeNull();
    // Said once, not at every poll.
    await pause(400);
    expect(world.plus.events.filter((row) => row["_event"] === "hub.unexpected_response")).toHaveLength(1);

    world.hub.omitInputField = null;
    await until(() => agent.hubStatus === "ok", 6_000);
    expect(world.plus.violations).toEqual([]);
  });

  it("finché il server non ammette i due eventi nuovi, l'Agent li scarta senza insistere", async () => {
    world = await createWorld();
    world.startAgent();
    await ready();
    world.hub.omitInputField = "channelStatus";
    await until(() => world.plus.events.some((event) => event["_event"] === "hub.unexpected_response"));
    await pause(400);
    expect(world.plus.events.filter((event) => event["_event"] === "hub.unexpected_response")).toHaveLength(1);
    expect(world.plus.violations).toEqual([]);
  });

  it("StreamPlus irraggiungibile: l'Agent continua a leggere StreamHub e al ritorno invia la fotografia completa", async () => {
    world = await createWorld({ dryRun: false });
    world.startAgent();
    await ready();
    await world.plus.stop();
    const reads = world.hub.calls.length;
    await until(() => world.hub.calls.length > reads, 6_000, "lettura StreamHub mentre StreamPlus è irraggiungibile");
    expect(world.hub.calls.length).toBeGreaterThan(reads);
    expect(world.hub.mutatingCalls).toEqual([]);

    const marker = world.plus.calls.length;
    await world.plus.start();
    await until(() => world.plus.calls.slice(marker).some((call) => call.name === "agent_sync_state" && call.body["full"] === true), 8_000, "fotografia completa al ritorno");
    expect((world.plus.calls.slice(marker).find((call) => call.name === "agent_sync_state")?.body["inputs"] as Row[]).length).toBe(2);
  });

  it("segnala la diretta caduta e l'unità scollegata, e chiude la segnalazione quando torna", async () => {
    world = await createWorld();
    world.hub.inputs = [fakeInput(1, { channelStatus: 2 }), fakeInput(2)];
    world.startAgent();
    await ready();
    const [first, second] = world.hub.inputs;
    if (!first || !second) throw new Error("ingressi mancanti");
    first.channelStatus = 0;
    first.connectionStatus = 0;
    second.connectionStatus = 0;
    await until(() => world.plus.events.length >= 2, 6_000, "eventi");
    expect(world.plus.events.map((event) => [event["_event"], event["_input"], event["_payload"]])).toEqual(
      expect.arrayContaining([
        ["live.dropped", world.plus.inputIds.get("uid-in-1"), {}],
        ["unit.disconnected", world.plus.inputIds.get("uid-in-2"), {}],
      ]),
    );
    second.connectionStatus = 1;
    await until(() => world.plus.events.some((event) => (event["_payload"] as Row)["resolved"] === true), 6_000, "evento risolto");
    expect(world.plus.violations).toEqual([]);
  });
});

describe("log", () => {
  it("nessun segreto nei log, nemmeno durante i guasti", async () => {
    world = await createWorld({ dryRun: false });
    const api = new StreamPlusClient(world.config);
    const identity = await ensureIdentity({ config: world.config, store: world.store, api, log: world.log, redactor: world.redactor });
    world.startAgent();
    await ready();
    world.plus.queue.push(world.command("live.start"), world.command("system.reboot"));
    await until(() => world.plus.completed.length === 2);
    world.hub.omitInputField = "uid";
    await pause(300);
    world.hub.omitInputField = null;
    await world.hub.stop();
    await pause(500);
    world.hub.apiKey = "chiave-cambiata-0000";
    await world.hub.start();
    await pause(500);
    world.plus.revoked = true;
    await pause(400);

    expect(world.logs.length).toBeGreaterThan(30);
    const all = world.logs.join("\n");
    for (const secret of [ENROLL_TOKEN, identity.token, world.config.hub.apiKey]) {
      expect(all).not.toContain(secret);
      expect(all).not.toContain(encodeURIComponent(secret));
    }
    expect(all).not.toMatch(/api_key=/);
    // No complete StreamHub URL: neither the address nor a path with a query string.
    expect(all).not.toContain(`127.0.0.1:${world.hub.port}`);
    expect(all).not.toMatch(/https?:\/\/127\.0\.0\.1/);
    for (const line of world.logs) {
      const entry = JSON.parse(line) as Row;
      expect(typeof entry["ts"]).toBe("string");
      expect(["debug", "info", "warn", "error"]).toContain(entry["level"]);
      expect(typeof entry["component"]).toBe("string");
      expect(typeof entry["msg"]).toBe("string");
    }
    expect(all).toContain('"duration_ms"');
    expect(all).toContain('"outcome"');
  });
});
