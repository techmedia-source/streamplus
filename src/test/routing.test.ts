import { describe, expect, it } from "vitest";

import { COMMAND, parseRouteParams } from "@/contracts/agent-contract";
import { canSendCommand } from "@/lib/commands";
import { navItemsFor } from "@/components/shell/nav-items";
import { canDirect, ORG_ROLES } from "@/lib/roles";
import {
  groupOutputs,
  outputState,
  pendingRoutes,
  routableInputs,
  routeCell,
  routeCommandType,
} from "@/lib/routing";
import { CHANNEL, CONNECTION } from "@/lib/streamhub";

const input = (hub_index: number, connection_status: number, channel_status: number) => ({
  hub_index,
  connection_status,
  channel_status,
  custom_name: null,
  display_name: `Unit ${hub_index}`,
});

describe("Regia access", () => {
  it("is for owner, admin and regia only", () => {
    expect(ORG_ROLES.filter(canDirect)).toEqual(["owner", "admin", "regia"]);
    expect(canDirect(undefined)).toBe(false);
  });

  it("shows the Regia section only to those roles", () => {
    for (const role of ORG_ROLES) {
      const sections = navItemsFor(role).map((item) => item.to);
      expect(sections.includes("/regia")).toBe(canDirect(role));
      expect(sections).toEqual(expect.arrayContaining(["/dirette", "/mappa", "/allarmi", "/altro"]));
    }
  });

  it("never lets an operator or a viewer route, even on an assigned input", () => {
    for (const type of [COMMAND.routeSdi, COMMAND.routeIp]) {
      expect(canSendCommand("regia", type, false)).toBe(true);
      expect(canSendCommand("operatore", type, true)).toBe(false);
      expect(canSendCommand("viewer", type, true)).toBe(false);
    }
  });
});

describe("Routing commands", () => {
  it("sends route.sdi to SDI outputs and route.ip to IP outputs", () => {
    expect(routeCommandType("sdi")).toBe("route.sdi");
    expect(routeCommandType("ip")).toBe("route.ip");
  });

  it("has no command for NDI outputs: never route.ip", () => {
    expect(routeCommandType("ndi")).toBeNull();
  });

  it("names the output of a route command by its id", () => {
    expect(parseRouteParams({ output_id: "o1" })).toEqual({ output_id: "o1" });
    expect(parseRouteParams({ output: "o1" })).toBeNull();
    expect(parseRouteParams(null)).toBeNull();
  });
});

describe("Matrix rows and columns", () => {
  it("lists only active inputs: on air first, then connected", () => {
    const rows = routableInputs([
      input(1, CONNECTION.disconnected, CHANNEL.free),
      input(2, CONNECTION.connected, CHANNEL.idle),
      input(3, CONNECTION.connecting, CHANNEL.idle),
      input(4, CONNECTION.connected, CHANNEL.running),
    ]);
    expect(rows.map((row) => row.hub_index)).toEqual([4, 2]);
  });

  it("groups outputs as SDI, NDI, IP and leaves out kinds without outputs", () => {
    const outputs = [
      { id: "3", kind: "ip" as const, hub_key: "YT", name: "YouTube" },
      { id: "2", kind: "sdi" as const, hub_key: "10", name: "SDI 10" },
      { id: "1", kind: "sdi" as const, hub_key: "2", name: "SDI 2" },
    ];
    const groups = groupOutputs(outputs);
    expect(groups.map((group) => group.kind)).toEqual(["sdi", "ip"]);
    expect(groups[0]?.outputs.map((output) => output.name)).toEqual(["SDI 2", "SDI 10"]);
  });

  it("reads the state of an output from the StreamHub code of its kind", () => {
    expect(outputState({ kind: "sdi", status: 2 })).toBe("playing");
    expect(outputState({ kind: "ndi", status: 1 })).toBe("paused");
    expect(outputState({ kind: "sdi", status: 0 })).toBe("stopped");
    expect(outputState({ kind: "ip", status: 2 })).toBe("playing");
    expect(outputState({ kind: "ip", status: 1 })).toBe("stopped");
    expect(outputState({ kind: "ip", status: 3 })).toBe("error");
  });

  it("shows an output missing from the last full snapshot as absent, whatever its code", () => {
    expect(outputState({ kind: "sdi", status: 2, present: false })).toBe("absent");
    expect(outputState({ kind: "ip", status: 3, present: false })).toBe("absent");
    expect(outputState({ kind: "sdi", status: 2, present: true })).toBe("playing");
  });
});

describe("Matrix cells", () => {
  const none = new Map<string, string>();
  const sdi = { id: "o1", kind: "sdi" as const, input_id: "a", lockstate: false };

  it("marks the input an output carries now", () => {
    expect(routeCell(sdi, "a", none)).toBe("current");
    expect(routeCell(sdi, "b", none)).toBe("available");
  });

  it("offers no command on an output that is not present", () => {
    const absent = { ...sdi, input_id: null, present: false };
    expect(routeCell(absent, "a", none)).toBe("absent");
    expect(routeCell({ ...sdi, present: false }, "a", none)).toBe("absent");
    expect(routeCell(absent, "b", new Map([["o1", "b"]]))).toBe("absent");
  });

  it("disables a locked output for every other input", () => {
    const locked = { ...sdi, lockstate: true };
    expect(routeCell(locked, "b", none)).toBe("locked");
    expect(routeCell(locked, "a", none)).toBe("current");
  });

  it("keeps NDI outputs read only", () => {
    const ndi = { id: "n1", kind: "ndi" as const, input_id: "a", lockstate: false };
    expect(routeCell(ndi, "b", none)).toBe("readonly");
    expect(routeCell(ndi, "a", none)).toBe("current");
  });

  it("waits for the real data while a route command is on its way", () => {
    const now = Date.parse("2026-12-10T20:00:05Z");
    const command = {
      type: "route.sdi",
      status: "queued" as const,
      expires_at: "2026-12-10T20:00:15Z",
      input_id: "b",
      params: { output_id: "o1" },
    };
    const pending = pendingRoutes([command], now);
    // The output still shows its real input; nothing is anticipated.
    expect(routeCell(sdi, "a", pending)).toBe("current");
    expect(routeCell(sdi, "b", pending)).toBe("pending");
    expect(routeCell(sdi, "c", pending)).toBe("waiting");
    // Done, failed or expired commands free the column again.
    expect(pendingRoutes([{ ...command, status: "done" }], now).size).toBe(0);
    expect(pendingRoutes([command], now + 20_000).size).toBe(0);
    expect(pendingRoutes([{ ...command, type: "live.start" }], now).size).toBe(0);
  });
});
