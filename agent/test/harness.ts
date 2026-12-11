import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Agent, type Timings } from "../src/agent.js";
import { loadConfig, type Config } from "../src/config.js";
import { Logger } from "../src/log.js";
import { Redactor } from "../src/redact.js";
import { Store } from "../src/store.js";
import { StreamPlusClient } from "../src/streamplus.js";
import type { WakeChannel } from "../src/wake.js";
import { FakeStreamHub, fakeInput } from "./fake-streamhub.js";
import { FakeStreamPlus } from "./fake-streamplus.js";

export const ENROLL_TOKEN = "enroll-7c1d9e2f4a6b8c0d1e3f5a7b9c2d4e6f8a0b1c3d5e7f9a1b";

/** The real cycles, only faster. */
export const FAST: Partial<Timings> = {
  heartbeatMs: 100,
  revokedCheckMs: 600,
  suspendedCheckMs: 300,
  fullSyncMs: 3_000,
  linksMs: 150,
  thumbMs: 300,
  liveMs: 100,
  liveInfoMs: 150,
  eventsMs: 100,
  pollFailedSyncMs: 150,
  backoffMinMs: 50,
  backoffMaxMs: 200,
  hubTimeoutMs: 300,
  commandTimeoutMs: 2_500,
  verifyMs: 1_200,
  verifyPollMs: 40,
  minPollMs: 50,
  minCommandPollMs: 50,
};

export class FakeWake implements WakeChannel {
  topic: string | null = null;
  private onWake: () => void = () => undefined;
  private onStatus: (connected: boolean) => void = () => undefined;
  /** What the channel says when the Agent subscribes. */
  connected = true;

  subscribe(topic: string, onWake: () => void, onStatus: (connected: boolean) => void): void {
    this.topic = topic;
    this.onWake = onWake;
    this.onStatus = onStatus;
    onStatus(this.connected);
  }
  wake(): void {
    if (this.connected) this.onWake();
  }
  drop(): void {
    this.connected = false;
    this.onStatus(false);
  }
  async close(): Promise<void> {}
}

export async function until(check: () => boolean, timeoutMs = 6_000, what = "condizione"): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Tempo scaduto in attesa di: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface World {
  hub: FakeStreamHub;
  plus: FakeStreamPlus;
  wake: FakeWake;
  logs: string[];
  dir: string;
  config: Config;
  redactor: Redactor;
  log: Logger;
  store: Store;
  api: StreamPlusClient;
  agent: Agent | null;
  startAgent(): Agent;
  close(): Promise<void>;
  command(type: string, overrides?: Record<string, unknown>): Record<string, unknown>;
}

export async function createWorld(options: { dryRun?: boolean; env?: Record<string, string>; hub?: FakeStreamHub } = {}): Promise<World> {
  const hub = options.hub ?? new FakeStreamHub();
  if (hub.inputs.length === 0) {
    hub.inputs = [fakeInput(1), fakeInput(2, { connectionStatus: 0, channelStatus: 0, links: [] })];
    hub.sdi = [{ uid: "uid-sdi-1", name: "SDI 1", status: 0, input: "" }, { uid: "uid-sdi-2", name: "SDI 2", status: 0, input: "" }];
    hub.ip = [{ uid: "uid-ip-1", name: "SRT Milano", status: 1, input: "", mode: "SRT" }];
  }
  const plus = new FakeStreamPlus();
  plus.enroll.set(ENROLL_TOKEN, "valid");
  await hub.start();
  await plus.start();
  const dir = await mkdtemp(path.join(os.tmpdir(), "streamplus-agent-"));
  const config = loadConfig({
    STREAMPLUS_URL: plus.url,
    STREAMPLUS_KEY: plus.key,
    STREAMPLUS_ENROLL_TOKEN: ENROLL_TOKEN,
    STREAMHUB_HOST: `127.0.0.1:${hub.port}`,
    STREAMHUB_API_KEY: hub.apiKey,
    STREAMPLUS_DRY_RUN: options.dryRun === false ? "0" : "1",
    LOG_LEVEL: "debug",
    STREAMPLUS_DATA_DIR: dir,
    ...options.env,
  });
  const redactor = new Redactor();
  redactor.addSecret(config.hub.apiKey);
  redactor.addSecret(config.enrollToken);
  redactor.addSecret(plus.token);
  redactor.addHost(config.hub.host);
  const logs: string[] = [];
  const log = new Logger(redactor, "debug", (line) => logs.push(line));
  const store = new Store(dir);
  const api = new StreamPlusClient(config);
  api.setToken(plus.token);
  const wake = new FakeWake();
  const world: World = {
    hub, plus, wake, logs, dir, config, redactor, log, store, api,
    agent: null,
    startAgent() {
      world.agent = new Agent({ config, log, api, wake, store, timings: FAST });
      world.agent.start();
      return world.agent;
    },
    async close() {
      await world.agent?.stop();
      await hub.stop();
      await plus.stop();
      await rm(dir, { recursive: true, force: true });
    },
    command(type, overrides = {}) {
      const uid = hub.inputs[0]?.uid ?? "uid-in-1";
      return {
        id: crypto.randomUUID(),
        type,
        params: {},
        input: { id: plus.inputIds.get(uid) ?? crypto.randomUUID(), uid, hub_index: 1 },
        expires_at: new Date(Date.now() + 15_000).toISOString(),
        ...overrides,
      };
    },
  };
  return world;
}
