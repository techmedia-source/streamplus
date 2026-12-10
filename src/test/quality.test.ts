import { describe, expect, it } from "vitest";

import {
  DEFAULT_QUALITY_THRESHOLDS,
  inputQuality,
  linkQuality,
  residualLossPct,
  thresholdsFrom,
} from "@/lib/quality";
import { isWatching, WATCH_SESSION_RENEW_MS, WATCH_SESSION_TTL_MS } from "@/lib/watch-sessions";

const health = (residualLoss: number, activeLinks: number, linksAtStart: number | null) => ({
  residualLossPct: residualLoss,
  activeLinks,
  linksAtStart,
});

describe("Input quality", () => {
  it("starts from 0.1% and 1% of residual loss", () => {
    expect(DEFAULT_QUALITY_THRESHOLDS.residual_loss_warn_pct).toBe(0.1);
    expect(DEFAULT_QUALITY_THRESHOLDS.residual_loss_bad_pct).toBe(1);
  });

  it("does not call a live on a single link uncertain", () => {
    expect(inputQuality(health(0, 1, 1))).toBe("good");
    expect(inputQuality(health(0, 1, null))).toBe("good");
  });

  it("is uncertain once the live has lost at least one link", () => {
    expect(inputQuality(health(0, 4, 4))).toBe("good");
    expect(inputQuality(health(0, 3, 4))).toBe("warn");
    expect(inputQuality(health(0, 2, 4))).toBe("warn");
    expect(inputQuality(health(0, 1, 2))).toBe("warn");
  });

  it("is poor with fewer than half of the starting links, or with none", () => {
    expect(inputQuality(health(0, 1, 4))).toBe("bad");
    expect(inputQuality(health(0, 1, 3))).toBe("bad");
    expect(inputQuality(health(0, 0, 1))).toBe("bad");
    expect(inputQuality(health(0, 0, null))).toBe("bad");
  });

  it("grades on the residual loss of the stream", () => {
    expect(inputQuality(health(0.09, 3, 3))).toBe("good");
    expect(inputQuality(health(0.1, 3, 3))).toBe("warn");
    expect(inputQuality(health(0.99, 3, 3))).toBe("warn");
    expect(inputQuality(health(1, 3, 3))).toBe("bad");
  });

  it("uses the thresholds of the organization", () => {
    const tuned = thresholdsFrom({ residual_loss_warn_pct: 0.5, residual_loss_bad_pct: 2 });
    expect(inputQuality(health(0.3, 2, 2), tuned)).toBe("good");
    expect(inputQuality(health(1.5, 2, 2), tuned)).toBe("warn");
    expect(tuned.link_rtt_bad_ms).toBe(400);
    expect(thresholdsFrom(null)).toEqual(DEFAULT_QUALITY_THRESHOLDS);
  });

  it("computes residual loss from lost and received packets", () => {
    expect(residualLossPct(0, 1000)).toBe(0);
    expect(residualLossPct(1, 999)).toBeCloseTo(0.1);
    expect(residualLossPct(5, 0)).toBe(100);
    expect(residualLossPct(0, 0)).toBe(0);
  });
});

describe("Single link colour", () => {
  it("uses loss and round-trip time of that link only", () => {
    const link = { rx_kbps: 2000, rtt_ms: 50, loss_pct: 0.2 };
    expect(linkQuality(link)).toBe("good");
    expect(linkQuality({ ...link, loss_pct: 1 })).toBe("warn");
    expect(linkQuality({ ...link, rtt_ms: 150 })).toBe("warn");
    expect(linkQuality({ ...link, loss_pct: 5 })).toBe("bad");
    expect(linkQuality({ ...link, rtt_ms: 400 })).toBe("bad");
    expect(linkQuality({ ...link, rx_kbps: 0 })).toBeNull();
  });

  it("never changes the grade of the whole contribution", () => {
    // A badly degraded link, but the stream arrives whole and no link was lost.
    expect(inputQuality(health(0, 3, 3))).toBe("good");
  });
});

describe("Watch sessions", () => {
  it("last 20 seconds and are renewed every 10", () => {
    expect(WATCH_SESSION_TTL_MS).toBe(20_000);
    expect(WATCH_SESSION_RENEW_MS).toBe(10_000);
    expect(isWatching(20_000, 19_999)).toBe(true);
    expect(isWatching(20_000, 20_000)).toBe(false);
  });
});
