import { describe, expect, it } from "vitest";

import {
  activeLinkCount,
  parseInputState,
  residualLossPct,
  STATE_WRITE_INTERVAL_MS,
  totalRxBitrate,
  type LossReading,
} from "@/contracts/agent-contract";

import {
  canUseSimulator,
  CHANNEL,
  commandEffect,
  CONNECTION,
  isCommandDue,
  RECORDER,
  seedInputs,
  seedOutputs,
  SIM_COMMAND_DELAY_MS,
  SIM_DROP_MESSAGE,
  SIM_TICK_MS,
  simulateTick,
  stepInput,
  type InputFaults,
  type SimInput,
  type SimMemory,
  type SimRow,
} from "@/lib/simulator";

const preview = "id-preview--cf2a9577-ab92-489b-accd-60bfa3b5d037.lovable.app";

describe("Simulator access", () => {
  it("is for owner and admin, in development only", () => {
    expect(canUseSimulator({ isDev: false, hostname: preview, role: "owner" })).toBe(true);
    expect(canUseSimulator({ isDev: true, hostname: "localhost", role: "admin" })).toBe(true);
    for (const role of ["regia", "operatore", "viewer"] as const) {
      expect(canUseSimulator({ isDev: true, hostname: "localhost", role })).toBe(false);
    }
    expect(canUseSimulator({ isDev: true, hostname: "localhost" })).toBe(false);
  });

  it("is never available on the published site, even to an owner", () => {
    const published = { isDev: false, hostname: "streamplus.example.com" };
    expect(canUseSimulator({ ...published, role: "owner" })).toBe(false);
    expect(canUseSimulator({ ...published, role: "admin" })).toBe(false);
  });
});

describe("Fake StreamHub", () => {
  it("has 8 inputs and 4 SDI, 2 NDI and 2 IP outputs, one SDI locked on its input", () => {
    const inputs = seedInputs(() => 0.5);
    expect(inputs).toHaveLength(8);
    expect(new Set(inputs.map((input) => input.hub_index)).size).toBe(8);
    const outputs = seedOutputs();
    const count = (kind: string) => outputs.filter((output) => output.kind === kind).length;
    expect([count("sdi"), count("ndi"), count("ip")]).toEqual([4, 2, 2]);
    const locked = outputs.filter((output) => output.lockstate);
    expect(locked.map((output) => output.name)).toEqual(["SDI 4"]);
    expect(locked[0]?.inputIndex).not.toBeNull();
    // StreamHub knows an output by (kind, key): no two outputs share it.
    expect(new Set(outputs.map((output) => `${output.kind}:${output.hub_key}`)).size).toBe(8);
  });

  it("refreshes every 2 seconds and completes commands after 800 ms", () => {
    expect(SIM_TICK_MS).toBe(2000);
    expect(SIM_COMMAND_DELAY_MS).toBe(800);
    expect(isCommandDue(1_000, 1_799)).toBe(false);
    expect(isCommandDue(1_000, 1_800)).toBe(true);
  });

  it("moves a connected unit and refreshes its links, and silences a disconnected one", () => {
    const [live, , , , , , off] = seedInputs(() => 0.5);
    if (!live || !off) throw new Error("seed");
    const next = stepInput(live, () => 0.9).input;
    expect(next.connection_status).toBe(CONNECTION.connected);
    expect(next.lat).not.toBe(live.lat);
    expect(totalRxBitrate(next.state.links)).toBeGreaterThan(0);
    expect(next.state.liveInfo?.delay).toBe(1500);
    expect(next.quality).not.toBeNull();

    const still = stepInput(off, () => 0.9).input;
    expect(still.connection_status).toBe(CONNECTION.disconnected);
    expect(still.quality).toBeNull();
    expect(totalRxBitrate(still.state.links)).toBe(0);
    expect(still.state.liveInfo).toBeNull();
    expect(still.state.streamStats).toBeNull();
  });

  it("remembers the links a live started with and grades it on the links it lost", () => {
    const [live] = seedInputs(() => 0.5);
    if (!live) throw new Error("seed");
    expect(live.state.agent.links_at_start).toBe(4);
    // Two of four links gone: at least one lost, but not fewer than half.
    const two = {
      ...live,
      state: {
        ...live.state,
        links: live.state.links.map((link, index) =>
          index < 2 ? { ...link, rx_bitrate: 0, rtt: 0, rx_percent_lost: 0 } : link,
        ),
      },
    };
    const next = stepInput(two, () => 0.9).input;
    expect(activeLinkCount(next.state.links)).toBe(2);
    expect(next.state.agent.links_at_start).toBe(4);
    expect(next.quality).toBe("warn");
  });

  it("forgets the starting links when the live ends and sets them when one starts", () => {
    const [live, , , idle] = seedInputs(() => 0.5);
    if (!live || !idle) throw new Error("seed");
    expect(idle.state.agent.links_at_start).toBeNull();
    const stopped = stepInput({ ...live, channel_status: CHANNEL.idle }, () => 0.9).input;
    expect(stopped.state.agent.links_at_start).toBeNull();
    const started = stepInput({ ...idle, channel_status: CHANNEL.running }, () => 0.9).input;
    expect(started.state.agent.links_at_start).toBe(2);
    expect(started.quality).toBe("good");
  });

  it("applies live and record commands only to a connected unit", () => {
    const on = {
      connection_status: CONNECTION.connected,
      channel_status: CHANNEL.idle,
      recorder_status: RECORDER.off,
    };
    expect(commandEffect("live.start", { ...on, active_links: 3 })).toEqual({
      channel_status: CHANNEL.running,
      links_at_start: 3,
    });
    expect(commandEffect("live.stop", on)).toEqual({
      channel_status: CHANNEL.idle,
      links_at_start: null,
    });
    expect(commandEffect("record.streamhub_start", on)).toEqual({
      recorder_status: RECORDER.running,
    });
    expect(commandEffect("record.streamhub_stop", on)).toEqual({ recorder_status: RECORDER.off });
    // Recording on the unit changes nothing StreamHub reports.
    expect(commandEffect("record.start", on)).toEqual({});
    expect(commandEffect("live.set_latency", on, { value: 2000 })).toEqual({
      live_info: { delay: 2000 },
    });
    expect(commandEffect("live.set_bitrate", on, { value: 4000 })).toEqual({
      live_info: { videoCappedBitrate: 4000 },
    });
    expect(commandEffect("live.set_bitrate", on)).toEqual({});
    expect(
      commandEffect("live.start", { ...on, connection_status: CONNECTION.disconnected }),
    ).toEqual({});
  });

  it("writes inputs.state only in the shape of the Agent contract, without the readings", () => {
    const [live] = seedInputs(() => 0.5);
    if (!live) throw new Error("seed");
    const { input: next, readings } = stepInput(live, () => 0.9, undefined, 10_000);
    expect(Object.keys(next.state).sort()).toEqual(["agent", "links", "liveInfo", "streamStats"]);
    expect(Object.keys(next.state.agent).sort()).toEqual([
      "links_active",
      "links_at_start",
      "quality",
      "quality_reason",
      "residual_loss_pct",
    ]);
    expect(next.state.agent.quality).toBe(next.quality);
    expect(readings).toHaveLength(1);
    expect(JSON.stringify(next.state)).not.toContain("readings");
    // What the database stores reads back unchanged through the contract.
    expect(parseInputState(JSON.parse(JSON.stringify(next.state)))).toEqual(next.state);
  });

  it("computes the residual loss as the Agent does, from readings kept in memory", () => {
    const [live] = seedInputs(() => 0.5);
    if (!live) throw new Error("seed");
    let step = { input: live, readings: [] as LossReading[] };
    for (let tick = 1; tick <= 8; tick += 1) {
      step = stepInput(step.input, () => 0.9, undefined, tick * SIM_TICK_MS, {
        readings: step.readings,
      });
    }
    // Readings older than 10 seconds are dropped: 6 polls, 2 seconds apart.
    expect(step.readings).toHaveLength(6);
    expect(step.readings.at(-1)?.rx_packets).toBe(step.input.state.streamStats?.ip?.[0]?.rx_packets);
    expect(step.input.state.agent.residual_loss_pct).toBeCloseTo(
      residualLossPct(step.readings, 8 * SIM_TICK_MS) ?? Number.NaN,
      3,
    );
  });
});

describe("Simulator refresh", () => {
  const rows = (): SimRow[] =>
    seedInputs(() => 0.5).map((input, index) => ({ ...input, id: `input-${index + 1}` }));
  // 0.9 never triggers a random event, so only faults change states.
  const calm = () => 0.9;

  it("writes inputs.state at once the first time, then at most every 5 seconds", () => {
    expect(STATE_WRITE_INTERVAL_MS).toBe(5_000);
    let memory: SimMemory = new Map();
    const wrote: boolean[] = [];
    for (let tick = 0; tick <= 4; tick += 1) {
      const plan = simulateTick(rows(), memory, { now: tick * SIM_TICK_MS, rand: calm });
      memory = plan.memory;
      wrote.push(plan.updates[0]?.state !== undefined);
      // The quality class is in every update, whatever the state does.
      expect(plan.updates[0]?.quality).toBe("good");
      // Link samples feed the chart at every refresh.
      expect(plan.samples.some((sample) => sample.input_id === "input-1")).toBe(true);
    }
    // t = 0 s, 2 s, 4 s, 6 s, 8 s.
    expect(wrote).toEqual([true, false, false, true, false]);
  });

  it("writes inputs.state at once when the quality class changes", () => {
    let memory: SimMemory = new Map();
    let plan = simulateTick(rows(), memory, { now: 0, rand: calm });
    memory = plan.memory;
    // High residual loss: the class turns bad as soon as an interval of the window shows it.
    plan = simulateTick(rows(), memory, {
      now: 2_000,
      rand: calm,
      faults: { "input-1": { highLoss: true } },
    });
    const update = plan.updates[0];
    expect(update?.quality).toBe("bad");
    expect(update?.state?.agent.quality).toBe("bad");
    expect(update?.state?.agent.residual_loss_pct).toBeGreaterThanOrEqual(1);
    // The other inputs were not due.
    expect(plan.updates[1]?.state).toBeUndefined();
  });

  it("keeps the readings in memory and takes live parameters from the database row", () => {
    const all = rows();
    const first = simulateTick(all, new Map(), { now: 0, rand: calm });
    const edited = all.map((row) =>
      row.id === "input-1"
        ? { ...row, state: { ...row.state, liveInfo: { ...row.state.liveInfo, delay: 2500 } } }
        : row,
    );
    const second = simulateTick(edited, first.memory, { now: 6_000, rand: calm });
    expect(second.memory.get("input-1")?.readings).toHaveLength(2);
    expect(second.updates[0]?.state?.liveInfo?.delay).toBe(2500);
    expect(JSON.stringify(second.updates)).not.toContain("readings");
  });

  it("provokes each input fault and undoes it on restore", () => {
    const [live] = rows();
    if (!live) throw new Error("seed");
    const step = (input: SimInput, faults: InputFaults) =>
      stepInput(input, calm, undefined, 0, { faults }).input;

    const degraded = step(live, { degradedLink: true });
    expect(degraded.state.links[0]).toMatchObject({ rtt: 600, rx_percent_lost: 8 });

    const dropped = step(live, { liveDrop: true });
    expect(dropped.channel_status).toBe(CHANNEL.error);
    expect(dropped.message).toBe(SIM_DROP_MESSAGE);
    const back = step(dropped, {});
    expect(back.channel_status).toBe(CHANNEL.running);
    expect(back.message).toBeNull();

    const gone = step(live, { disconnected: true });
    expect(gone.connection_status).toBe(CONNECTION.disconnected);
    expect(gone.quality).toBeNull();
    // Without the fault the unit would wait for chance; restoring brings it back at once.
    expect(step(gone, {}).connection_status).toBe(CONNECTION.disconnected);
    expect(step(gone, { reconnect: true }).connection_status).toBe(CONNECTION.connecting);
  });
});
