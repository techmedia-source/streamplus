import { describe, expect, it } from "vitest";

import { Backoff } from "../src/backoff.js";
import { ConfigError, isServiceRoleKey, loadConfig, parseHub } from "../src/config.js";
import { isAdmittedCommandType } from "../src/contract.js";
import { EventQueue } from "../src/events.js";
import { fitJpeg, isJpeg } from "../src/jpeg.js";
import { Logger } from "../src/log.js";
import { inputQuality, qualityReason, residualLossPct, DEFAULT_THRESHOLDS } from "../src/quality.js";
import { Redactor } from "../src/redact.js";
import { ENDPOINTS } from "../src/streamhub.js";
import { makeJpeg } from "./fake-streamhub.js";

const jwt = (role: string) =>
  `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.firma`;

const env = (extra: Record<string, string> = {}) => ({
  STREAMPLUS_URL: "https://progetto.supabase.co",
  STREAMPLUS_KEY: "sb_publishable_abc",
  STREAMHUB_HOST: "192.168.1.20",
  STREAMHUB_API_KEY: "chiave-streamhub",
  ...extra,
});

describe("configurazione", () => {
  it("la modalità prova è attiva se non si scrive 0", () => {
    expect(loadConfig(env()).dryRun).toBe(true);
    expect(loadConfig(env({ STREAMPLUS_DRY_RUN: "1" })).dryRun).toBe(true);
    expect(loadConfig(env({ STREAMPLUS_DRY_RUN: "false" })).dryRun).toBe(true);
    expect(loadConfig(env({ STREAMPLUS_DRY_RUN: "0" })).dryRun).toBe(false);
  });

  it("non parte con una chiave di servizio", () => {
    expect(isServiceRoleKey(jwt("service_role"))).toBe(true);
    expect(isServiceRoleKey("sb_secret_abc")).toBe(true);
    expect(isServiceRoleKey(jwt("anon"))).toBe(false);
    expect(isServiceRoleKey("sb_publishable_abc")).toBe(false);
    expect(() => loadConfig(env({ STREAMPLUS_KEY: jwt("service_role") }))).toThrow(ConfigError);
    expect(() => loadConfig(env({ STREAMPLUS_KEY: "sb_secret_abc" }))).toThrow(/chiave di servizio/);
  });

  it("chiede le variabili obbligatorie e un indirizzo https", () => {
    expect(() => loadConfig({ ...env(), STREAMPLUS_KEY: "" })).toThrow(/STREAMPLUS_KEY/);
    expect(() => loadConfig(env({ STREAMPLUS_URL: "http://progetto.supabase.co" }))).toThrow(/https/);
  });

  it("HTTP 8893 senza impronta, HTTPS 8896 con l'impronta", () => {
    expect(parseHub("192.168.1.20", "k", undefined)).toMatchObject({ protocol: "http", port: 8893, fingerprint: null });
    const pinned = parseHub("192.168.1.20", "k", "AB:".repeat(31) + "AB");
    expect(pinned).toMatchObject({ protocol: "https", port: 8896, fingerprint: "ab".repeat(32) });
    expect(parseHub("hub.local:9000", "k", undefined).port).toBe(9000);
    expect(() => parseHub("192.168.1.20", "k", "abc")).toThrow(ConfigError);
    expect(() => parseHub("http://192.168.1.20", "k", "ab".repeat(32))).toThrow(/HTTPS/);
    expect(() => parseHub("192.168.1.20/percorso?api_key=x", "k", undefined)).toThrow(ConfigError);
  });
});

describe("filtro dei segreti", () => {
  it("toglie token, api key e URL complete di StreamHub da ogni riga", () => {
    const redactor = new Redactor();
    redactor.addSecret("chiave-streamhub-123");
    redactor.addSecret("token+con/simboli=");
    redactor.addHost("192.168.1.20");
    const lines: string[] = [];
    const log = new Logger(redactor, "debug", (line) => lines.push(line));
    log.error("richiesta fallita http://192.168.1.20:8893/inputs/3/live/start?api_key=chiave-streamhub-123", {
      error: new Error("GET https://altro.host/x?api_key=chiave-streamhub-123 token+con/simboli="),
      token: "token+con/simboli=",
      encoded: encodeURIComponent("token+con/simboli="),
    });
    const line = lines.join("\n");
    expect(line).not.toContain("chiave-streamhub-123");
    expect(line).not.toContain("token+con/simboli=");
    expect(line).not.toContain(encodeURIComponent("token+con/simboli="));
    expect(line).not.toContain("192.168.1.20");
    expect(line).not.toMatch(/api_key=(?!\[REDACTED\])/);
    expect(JSON.parse(line)).toMatchObject({ level: "error", component: "agent" });
  });

  it("ogni riga è un JSON con ora, livello, componente e messaggio", () => {
    const lines: string[] = [];
    new Logger(new Redactor(), "info", (line) => lines.push(line)).child("stato").info("inviato", { duration_ms: 12, outcome: "ok" });
    const entry = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(Object.keys(entry)).toEqual(["ts", "level", "component", "msg", "duration_ms", "outcome"]);
    expect(entry["component"]).toBe("stato");
  });
});

describe("attese crescenti", () => {
  it("crescono da 1 s a 60 s con variazione casuale", () => {
    const backoff = new Backoff(1_000, 60_000, () => 0.5);
    const waits = Array.from({ length: 9 }, () => backoff.next());
    expect(waits.slice(0, 7)).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000]);
    expect(Math.max(...waits)).toBe(60_000);
    const random = new Backoff();
    for (let index = 0; index < 50; index += 1) {
      const wait = random.next();
      expect(wait).toBeGreaterThanOrEqual(1_000);
      expect(wait).toBeLessThanOrEqual(60_000);
    }
    backoff.reset();
    expect(backoff.next()).toBe(1_000);
  });
});

describe("coda degli eventi", () => {
  it("tiene 500 eventi, scarta i più vecchi e li conta", () => {
    const queue = new EventQueue();
    for (let index = 0; index < 620; index += 1) queue.push({ event: "live.dropped", inputId: String(index), payload: {} });
    expect(queue.size).toBe(500);
    expect(queue.dropped).toBe(120);
    expect(queue.peek()?.inputId).toBe("120");
  });
});

describe("anteprime", () => {
  it("un JPEG oltre 150 KB viene ridotto, uno piccolo resta com'è", () => {
    const small = makeJpeg(160, 90, false);
    expect(fitJpeg(small, 150 * 1024)).toBe(small);
    const big = makeJpeg(1280, 720, true);
    expect(big.length).toBeGreaterThan(150 * 1024);
    const reduced = fitJpeg(big, 150 * 1024);
    expect(reduced).not.toBeNull();
    expect(reduced?.length ?? 0).toBeLessThanOrEqual(150 * 1024);
    expect(isJpeg(reduced ?? new Uint8Array())).toBe(true);
    expect(fitJpeg(Buffer.from("non è un jpeg"), 150 * 1024)).toBeNull();
  });
});

describe("qualità", () => {
  it("perdita residua come media degli intervalli, scartando i contatori che scendono", () => {
    const now = 10_000;
    expect(
      residualLossPct(
        [
          { ts: 7_000, rx_packets: 1_000, rx_lost_packets: 0 },
          { ts: 8_000, rx_packets: 2_000, rx_lost_packets: 10 },
          { ts: 9_000, rx_packets: 500, rx_lost_packets: 0 },
          { ts: 10_000, rx_packets: 1_500, rx_lost_packets: 30 },
        ],
        now,
      ),
    ).toBe(2);
    expect(residualLossPct([{ ts: 10_000, rx_packets: 1, rx_lost_packets: 0 }], now)).toBeNull();
  });

  it("classe e motivo seguono la stessa regola dell'app", () => {
    const grade = (loss: number, active: number, start: number | null) => {
      const health = { residualLossPct: loss, activeLinks: active, linksAtStart: start };
      return [inputQuality(health, DEFAULT_THRESHOLDS), qualityReason(health, DEFAULT_THRESHOLDS)];
    };
    expect(grade(0, 3, 3)).toEqual(["good", null]);
    expect(grade(0, 0, 3)).toEqual(["bad", "no_links"]);
    expect(grade(1, 3, 3)).toEqual(["bad", "residual_loss"]);
    expect(grade(0, 1, 3)).toEqual(["bad", "links_lost"]);
    expect(grade(0.1, 3, 3)).toEqual(["warn", "residual_loss"]);
    expect(grade(0, 2, 3)).toEqual(["warn", "links_lost"]);
    expect(grade(0, 1, 1)).toEqual(["good", null]);
  });
});

describe("contratto", () => {
  it("i tipi di comando ammessi sono quelli del documento", () => {
    for (const type of ["live.start", "record.streamhub_stop", "mojo.set_camera", "forward.start", "route.sdi", "route.ip", "files.list"]) {
      expect(isAdmittedCommandType(type)).toBe(true);
    }
    for (const type of ["route.ndi", "system.reboot", "org.rename", "files.delete", "config.set"]) {
      expect(isAdmittedCommandType(type)).toBe(false);
    }
  });

  it("nessun endpoint di configurazione o riavvio di StreamHub è previsto", () => {
    const paths = Object.values(ENDPOINTS).map((endpoint) => `${endpoint.method} ${endpoint.path}`);
    expect(paths).not.toContain("POST /config");
    expect(paths.some((path) => path.includes("restartService") || path.includes("/config/"))).toBe(false);
    // forward.* and files.list are not executed: their endpoints are not even declared.
    expect(paths.some((path) => path.includes("/forward") || path.includes("/files"))).toBe(false);
    expect(Object.values(ENDPOINTS).filter((endpoint) => endpoint.method === "POST").every((endpoint) => endpoint.mutating)).toBe(true);
  });
});
