import { describe, expect, it } from "vitest";

import { canInstallAgent } from "@/lib/roles";

import { STALE_AFTER_MS } from "@/lib/freshness";
import {
  AGENT_OFFLINE_AFTER_MS,
  filterInputs,
  GRID_SIZES,
  inputName,
  inputStage,
  agentOfHub,
  hubLink,
  isAgentUnreachable,
  isPreviewFresh,
  moveInGrid,
  PREVIEW_MAX_AGE_MS,
  previewPath,
  recordingState,
  sortInputs,
} from "@/lib/inputs";
import { SIM_PREVIEW_MS, wantsPreview } from "@/lib/simulator";
import { CHANNEL, CONNECTION, RECORDER } from "@/lib/streamhub";

const input = (
  id: string,
  connection: number,
  channel: number,
  name: string,
  hub = "hub-1",
  index = 1,
) => ({
  id,
  streamhub_id: hub,
  connection_status: connection,
  channel_status: channel,
  custom_name: null,
  display_name: name,
  hub_index: index,
});

describe("Dirette list", () => {
  it("orders live first, then connected, connecting and free", () => {
    const sorted = sortInputs([
      input("free", CONNECTION.disconnected, CHANNEL.free, "A"),
      input("connecting", CONNECTION.connecting, CHANNEL.free, "B"),
      input("connected", CONNECTION.connected, CHANNEL.idle, "C"),
      input("live", CONNECTION.connected, CHANNEL.running, "D"),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["live", "connected", "connecting", "free"]);
  });

  it("keeps a live with a channel error among the lives, and orders a group by name", () => {
    const sorted = sortInputs([
      input("z", CONNECTION.connected, CHANNEL.running, "Zeta"),
      input("a", CONNECTION.connected, CHANNEL.error, "Alfa"),
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["a", "z"]);
    expect(inputStage(sorted[0]!)).toBe("live");
  });

  it("shows the custom name when there is one, else the name the unit reports", () => {
    expect(inputName({ custom_name: "Troupe 1", display_name: "PRO460", hub_index: 3 })).toBe(
      "Troupe 1",
    );
    expect(inputName({ custom_name: " ", display_name: "PRO460", hub_index: 3 })).toBe("PRO460");
    expect(inputName({ custom_name: null, display_name: null, hub_index: 3 })).toBe("IN 3");
  });

  it("filters by StreamHub, by state and by the inputs assigned to me", () => {
    const all = [
      input("a", CONNECTION.connected, CHANNEL.running, "A", "hub-1"),
      input("b", CONNECTION.connected, CHANNEL.idle, "B", "hub-2"),
      input("c", CONNECTION.disconnected, CHANNEL.free, "C", "hub-2"),
    ];
    const mine = new Set(["b"]);
    expect(filterInputs(all, { hubId: "hub-2" }, mine).map((item) => item.id)).toEqual(["b", "c"]);
    expect(filterInputs(all, { stage: "live" }, mine).map((item) => item.id)).toEqual(["a"]);
    expect(filterInputs(all, { mineOnly: true }, mine).map((item) => item.id)).toEqual(["b"]);
    expect(filterInputs(all, {}, mine)).toHaveLength(3);
  });

  it("marks recording only while the recorder runs", () => {
    expect(recordingState(RECORDER.running)).toBe("on");
    expect(recordingState(RECORDER.on)).toBe("on");
    expect(recordingState(RECORDER.off)).toBe("off");
    expect(recordingState(RECORDER.error)).toBe("error");
  });
});

describe("Agent and data age", () => {
  it("greys data after 10 seconds and raises the Agent alarm after 15", () => {
    expect(STALE_AFTER_MS).toBe(10_000);
    expect(AGENT_OFFLINE_AFTER_MS).toBe(15_000);
    const now = 1_000_000;
    expect(isAgentUnreachable(now - 15_000, now)).toBe(false);
    expect(isAgentUnreachable(now - 15_001, now)).toBe(true);
    // Never seen is "not installed yet", not an alarm.
    expect(isAgentUnreachable(null, now)).toBe(false);
  });

  const now = 1_000_000;
  const at = (ago: number) => new Date(now - ago).toISOString();
  const agent = (seenAgo: number | null, pollAgo: number | null, hub_status: string | null = "ok") => ({
    streamhub_id: "hub",
    last_seen_at: seenAgo === null ? null : at(seenAgo),
    last_poll_at: pollAgo === null ? null : at(pollAgo),
    hub_status,
  });

  it("takes the freshness of an input from the last successful poll of its StreamHub", () => {
    expect(hubLink(agent(1_000, 10_000), now)).toMatchObject({ state: "ok", dataAt: now - 10_000 });
    expect(hubLink(agent(1_000, 10_001), now).state).not.toBe("ok");
  });

  it("says StreamHub is not responding when the Agent is alive but its polls fail", () => {
    expect(hubLink(agent(1_000, 30_000, "unreachable"), now).state).toBe("hub_unreachable");
    expect(hubLink(agent(1_000, 30_000, "auth_error"), now).state).toBe("hub_auth_error");
    expect(hubLink(agent(1_000, null, "unreachable"), now).state).toBe("hub_unreachable");
  });

  it("says the Agent is starting when it reported but has not polled StreamHub yet", () => {
    expect(hubLink(agent(1_000, null, null), now).state).toBe("agent_starting");
    // Silent before its first poll: it is unreachable, not starting.
    expect(hubLink(agent(30_000, null, null), now).state).toBe("agent_unreachable");
  });

  it("says the Agent is unreachable when the Agent itself went silent", () => {
    expect(hubLink(agent(30_000, 30_000), now).state).toBe("agent_unreachable");
    expect(hubLink(agent(30_000, 30_000, "unreachable"), now).state).toBe("agent_unreachable");
  });

  it("says the Agent is not installed yet when it never reported", () => {
    expect(hubLink(undefined, now)).toEqual({ state: "not_installed", dataAt: null, lastSeenAt: null });
    expect(hubLink(agent(null, null, null), now).state).toBe("not_installed");
  });

  it("uses the Agent that reported last when a StreamHub has several", () => {
    const old = { ...agent(60_000, 60_000), id: "old" };
    const fresh = { ...agent(1_000, 1_000), id: "fresh" };
    const other = { ...agent(0, 0), id: "other", streamhub_id: "hub-2" };
    expect(agentOfHub([old, fresh, other], "hub")?.id).toBe("fresh");
    expect(agentOfHub([other], "hub")).toBeUndefined();
  });

  it("lets only owner and admin install the Agent", () => {
    expect(canInstallAgent("owner")).toBe(true);
    expect(canInstallAgent("admin")).toBe(true);
    for (const role of ["regia", "operatore", "viewer"] as const) {
      expect(canInstallAgent(role)).toBe(false);
    }
    expect(canInstallAgent(undefined)).toBe(false);
  });
});

describe("Preview images", () => {
  it("live at {org_id}/{input_id}.jpg", () => {
    expect(previewPath("org", "input")).toBe("org/input.jpg");
  });

  it("fall back to the placeholder when missing or older than 15 seconds", () => {
    const now = 1_000_000;
    expect(PREVIEW_MAX_AGE_MS).toBe(15_000);
    expect(isPreviewFresh(now - 15_000, now)).toBe(true);
    expect(isPreviewFresh(now - 15_001, now)).toBe(false);
    expect(isPreviewFresh(null, now)).toBe(false);
  });

  it("are drawn by the simulator every 5 seconds, only for connected or on-air inputs", () => {
    expect(SIM_PREVIEW_MS).toBe(5_000);
    expect(wantsPreview({ connection_status: CONNECTION.connected })).toBe(true);
    expect(wantsPreview({ connection_status: CONNECTION.connecting })).toBe(false);
    expect(wantsPreview({ connection_status: CONNECTION.disconnected })).toBe(false);
  });
});

describe("Multiviewer", () => {
  it("offers 2x2, 3x3 and 4x4", () => {
    expect([...GRID_SIZES]).toEqual([2, 3, 4]);
  });

  it("moves between tiles with the arrow keys, row by row", () => {
    // 3 columns, 8 tiles: indexes 0..7.
    expect(moveInGrid(0, "ArrowRight", 3, 8)).toBe(1);
    expect(moveInGrid(1, "ArrowLeft", 3, 8)).toBe(0);
    expect(moveInGrid(1, "ArrowDown", 3, 8)).toBe(4);
    expect(moveInGrid(4, "ArrowUp", 3, 8)).toBe(1);
    expect(moveInGrid(3, "Home", 3, 8)).toBe(0);
    expect(moveInGrid(3, "End", 3, 8)).toBe(7);
  });

  it("stays on the tile at the edges of the grid", () => {
    expect(moveInGrid(0, "ArrowLeft", 3, 8)).toBe(0);
    expect(moveInGrid(7, "ArrowRight", 3, 8)).toBe(7);
    expect(moveInGrid(1, "ArrowUp", 3, 8)).toBe(1);
    expect(moveInGrid(5, "ArrowDown", 3, 8)).toBe(5);
  });
});

describe("commands with a silent Agent", () => {
  it("are off when the Agent never reported or has been silent for more than 15 seconds", async () => {
    const { isAgentOffline } = await import("@/lib/inputs");
    const now = 1_000_000;
    expect(isAgentOffline(null, now)).toBe(true);
    expect(isAgentOffline(now - 15_000, now)).toBe(false);
    expect(isAgentOffline(now - 15_001, now)).toBe(true);
    expect(isAgentOffline(now - 2_000, now)).toBe(false);
  });
});
