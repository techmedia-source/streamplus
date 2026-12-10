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

  it("is ready with nothing on air and on air as soon as one input is", () => {
    const ready = brandState(["h"], [input("h", "connected"), input("h", "free")], all);
    expect(ready).toEqual({ dot: "ready", degraded: false });
    expect(brandLabelKey(ready)).toBe("brand.state.ready");
    const onAir = brandState(["h"], [input("h", "connected"), input("h", "live")], all);
    expect(onAir).toEqual({ dot: "onair", degraded: false });
    expect(brandLabelKey(onAir)).toBe("brand.state.onair");
    expect(brandIconHref(onAir)).toBe("/favicon-onair.svg");
  });

  it("names a degraded link before on air and ready", () => {
    const state = brandState(["h"], [input("h", "live"), input("h", "connected", "warn")], all);
    expect(state).toEqual({ dot: "onair", degraded: true });
    expect(brandLabelKey(state)).toBe("brand.state.degraded");
    expect(brandIconHref(state)).toBe("/favicon-onair-degraded.svg");
    expect(brandState(["h"], [input("h", "connected", "bad")], all)).toEqual({ dot: "ready", degraded: true });
    // A free input has no link to degrade.
    expect(brandState(["h"], [input("h", "free", "bad")], all).degraded).toBe(false);
  });

  it("turns grey when no StreamHub has current data and ignores the stale ones", () => {
    const stale = brandState(["h"], [input("h", "live")], () => false);
    expect(stale).toEqual({ dot: "stale", degraded: false });
    expect(brandLabelKey(stale)).toBe("brand.state.stale");
    expect(brandIconHref(stale)).toBe("/favicon-stale.svg");
    const mixed = brandState(["a", "b"], [input("a", "live", "bad"), input("b", "connected")], (id) => id === "b");
    expect(mixed).toEqual({ dot: "ready", degraded: false });
  });
});
