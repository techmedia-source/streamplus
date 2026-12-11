import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandExecutor, DEFAULT_EXECUTOR } from "../src/commands.js";
import type { Command } from "../src/contract.js";
import { HubError, StreamHubClient } from "../src/streamhub.js";
import { createWorld, type World } from "./harness.js";

let world: World;
afterEach(async () => { vi.restoreAllMocks(); await world?.close(); });
async function setup() {
  world = await createWorld({ dryRun: false });
  const hub = new StreamHubClient(world.config.hub, { dryRun: false, onIssue: () => undefined });
  const executor = new CommandExecutor(hub, world.log, { ...DEFAULT_EXECUTOR, dryRun: false, timeoutMs: 50, verifyMs: 40, verifyPollMs: 5 });
  const command = (type: string) => world.command(type) as unknown as Command;
  return { hub, executor, command };
}

describe("stati intermedi e timeout", () => {
  it.each([0, 3, 4, 5])("stop durante avvio/connessione/errore (%s) chiama StreamHub", async (status) => {
    const { executor, command } = await setup();
    world.hub.inputs[0]!.channelStatus = status;
    const result = await executor.execute(command("live.stop"), Date.now());
    expect(result.status).toBe("done");
    expect(result.result?.verified).toBe(true);
    expect(world.hub.mutatingCalls.map((row) => row.path)).toEqual(["/inputs/1/live/stop"]);
  });
  it("solo idle rende stop già soddisfatto", async () => {
    const { executor, command } = await setup();
    world.hub.inputs[0]!.channelStatus = 1;
    const result = await executor.execute(command("live.stop"), Date.now());
    expect(result.result?.hub_response).toEqual({ already_satisfied: true });
    expect(world.hub.mutatingCalls).toEqual([]);
  });
  it("start durante arresto rilegge e invia a StreamHub", async () => {
    const { executor, command } = await setup();
    world.hub.inputs[0]!.channelStatus = 5; // Synthetic intermediate value: real values need the pilot.
    const result = await executor.execute(command("live.start"), Date.now());
    expect(result.result?.verified).toBe(true);
    expect(world.hub.mutatingCalls.map((row) => row.path)).toEqual(["/inputs/1/live/start"]);
  });
  it("timeout dopo invio: rilettura verificata, timeout conservato, nessun secondo invio", async () => {
    const { hub, executor, command } = await setup();
    const action = vi.spyOn(hub, "liveAction").mockImplementation(async () => {
      world.hub.inputs[0]!.channelStatus = 2;
      return new Promise(() => undefined); // StreamHub applied it but no response arrived.
    });
    const reads = vi.spyOn(hub, "inputs");
    const outcome = await executor.execute(command("live.start"), Date.now());
    expect(outcome).toMatchObject({ status: "failed", error: "hub_timeout", touchedHub: true });
    const before = reads.mock.calls.length;
    const late = await outcome.checkLate?.();
    expect(reads.mock.calls.length).toBe(before + 1);
    expect(late).toMatchObject({ status: "done", result: { verified: true } });
    expect(outcome.error).toBe("hub_timeout");
    expect(action).toHaveBeenCalledTimes(1);
  });
  it("timeout della richiesta dopo invio: controlla l'effetto", async () => {
    const { hub, executor, command } = await setup();
    vi.spyOn(hub, "liveAction").mockImplementation(async () => {
      world.hub.inputs[0]!.channelStatus = 2;
      throw new HubError("timeout", "/inputs/{id}/live/{action}", "timeout");
    });
    const outcome = await executor.execute(command("live.start"), Date.now());
    expect(outcome.error).toBe("hub_timeout");
    expect(await outcome.checkLate?.()).toMatchObject({ status: "done", result: { verified: true } });
  });
  it("timeout senza effetto verificato: nessun esito tardivo positivo", async () => {
    const { hub, executor, command } = await setup();
    vi.spyOn(hub, "liveAction").mockImplementation(async () => new Promise(() => undefined));
    const outcome = await executor.execute(command("live.start"), Date.now());
    expect(outcome.error).toBe("hub_timeout");
    expect(await outcome.checkLate?.()).toBeNull();
  });
  it("rilettura bloccata: si ferma al limite e non inventa un esito", async () => {
    const { hub, executor, command } = await setup();
    vi.spyOn(hub, "liveAction").mockImplementation(async () => new Promise(() => undefined));
    const outcome = await executor.execute(command("live.start"), Date.now());
    vi.spyOn(hub, "inputs").mockImplementation(async () => new Promise(() => undefined));
    expect(await outcome.checkLate?.()).toBeNull();
  });
  it("timeout prima dell'invio: nessuna verifica tardiva e nessuna azione", async () => {
    const { hub, executor, command } = await setup();
    vi.spyOn(hub, "inputs").mockImplementation(async () => new Promise(() => undefined));
    const outcome = await executor.execute(command("live.start"), Date.now());
    expect(outcome).toMatchObject({ error: "hub_timeout", touchedHub: false });
    expect(outcome.checkLate).toBeUndefined();
    expect(world.hub.mutatingCalls).toEqual([]);
  });
  it.each(["record.start", "record.stop"])("%s senza stato: nessun successo tardivo dedotto", async (type) => {
    const { hub, executor, command } = await setup();
    vi.spyOn(hub, "record").mockImplementation(async () => new Promise(() => undefined));
    const outcome = await executor.execute(command(type), Date.now());
    expect(outcome.error).toBe("hub_timeout");
    expect(outcome.checkLate).toBeUndefined();
  });
});
