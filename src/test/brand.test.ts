import { describe, expect, it } from "vitest";

import { BRAND_DEFAULT, brandIconHref, brandLabelKey, brandState } from "@/lib/brand";
import { CHANNEL, CONNECTION } from "@/lib/streamhub";

const input = (hub: string, stage: "live" | "connected" | "free", quality: string | null = "good") => ({
  streamhub_id: hub,
  connection_status: stage === "free" ? CONNECTION.disconnected : CONNECTION.connected,
  channel_status: stage === "live" ? CHANNEL.running : CHANNEL.idle,
  quality,
});
const all = () => true;

describe("living logo", () => {
  it("stays the plain logo while the organization has no StreamHub", () => {
    expect(brandState([], [], all)).toEqual(BRAND_DEFAULT);
    expect(brandLabelKey(BRAND_DEFAULT)).toBeNull();
    expect(brandIconHref(BRAND_DEFAULT)).toBe("/favicon.svg");
  });

  it("follows the priority: stale data, degraded live feed, on air, ready", () => {
    // 4. An input connected and ready: green.
    const ready = brandState(["h"], [input("h", "connected"), input("h", "free")], all);
    expect(ready).toEqual({ dot: "ready", degraded: false });
    expect(brandLabelKey(ready)).toBe("brand.state.ready");
    // 3. A live feed on air wins over ready inputs.
    const onAir = brandState(["h"], [input("h", "connected"), input("h", "live")], all);
    expect(onAir).toEqual({ dot: "onair", degraded: false });
    expect(brandLabelKey(onAir)).toBe("brand.state.onair");
    expect(brandIconHref(onAir)).toBe("/favicon-onair.svg");
    // 2. A degraded live feed wins over a healthy one.
    const degraded = brandState(["h"], [input("h", "live"), input("h", "live", "warn")], all);
    expect(degraded).toEqual({ dot: "onair", degraded: true });
    expect(brandLabelKey(degraded)).toBe("brand.state.degraded");
    expect(brandIconHref(degraded)).toBe("/favicon-onair-degraded.svg");
    // 1. Stale data wins over everything.
    const stale = brandState(["h"], [input("h", "live", "bad")], () => false);
    expect(stale).toEqual({ dot: "stale", degraded: false });
    expect(brandLabelKey(stale)).toBe("brand.state.stale");
    expect(brandIconHref(stale)).toBe("/favicon-stale.svg");
  });

  it("shows the amber inner arc only for a feed that is on air", () => {
    expect(brandState(["h"], [input("h", "connected", "bad")], all)).toEqual({ dot: "ready", degraded: false });
    expect(brandState(["h"], [input("h", "live"), input("h", "connected", "warn")], all)).toEqual({
      dot: "onair",
      degraded: false,
    });
  });

  it("turns grey only when every StreamHub has stale data", () => {
    const inputs = [input("a", "live", "warn"), input("b", "connected")];
    expect(brandState(["a", "b"], inputs, () => false)).toEqual({ dot: "stale", degraded: false });
  });

  it("reads the state from the StreamHubs with current data when others are stale", () => {
    const inputs = [input("a", "live", "warn"), input("b", "connected")];
    // "a" is stale: its degraded live feed does not count, "b" has an input ready.
    expect(brandState(["a", "b"], inputs, (id) => id === "b")).toEqual({ dot: "ready", degraded: false });
    // "b" is stale: the live feed of "a" decides.
    expect(brandState(["a", "b"], inputs, (id) => id === "a")).toEqual({ dot: "onair", degraded: true });
    // The current StreamHub has nothing connected: plain logo, not grey.
    expect(brandState(["a", "b"], [input("a", "live")], (id) => id === "b")).toEqual(BRAND_DEFAULT);
  });

  it("stays plain with StreamHubs but nothing connected", () => {
    expect(brandState(["h"], [input("h", "free", "bad")], all)).toEqual(BRAND_DEFAULT);
    expect(brandState(["h"], [], all)).toEqual(BRAND_DEFAULT);
  });
});
