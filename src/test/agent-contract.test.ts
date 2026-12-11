import { describe, expect, it } from "vitest";

import {
  EMPTY_INPUT_STATE,
  keepLossWindow,
  lossReading,
  parseInputState,
  parsePreviewFrame,
  previewTopic,
  RESIDUAL_LOSS_GROUP,
  RESIDUAL_LOSS_WINDOW_MS,
  residualLossPct,
  shouldWriteState,
  STATE_WRITE_INTERVAL_MS,
  videoFormatLabel,
  type LossReading,
  type StreamStatsEntry,
} from "@/contracts/agent-contract";

const reading = (ts: number, rx_packets: number, rx_lost_packets: number): LossReading => ({
  ts,
  rx_packets,
  rx_lost_packets,
});

const entry = (rx_packets: number, rx_lost_packets: number): StreamStatsEntry => ({
  name: "ip",
  rx_bitrate: 0,
  rx_fec_bitrate: 0,
  rx_fec_corrected: 0,
  rx_fec_corr_percent: 0,
  rx_packets,
  rx_bytes: 0,
  rx_drop_packets: 0,
  rx_lost_packets,
  rx_retrans_packets: 0,
  tx_bitrate: 0,
  tx_packets: 0,
  tx_bytes: 0,
  tx_drop_packets: 0,
  tx_lost_packets: 0,
  tx_retrans_packets: 0,
});

describe("Residual loss", () => {
  it("is computed on the ip group of streamStats, over a 10-second window", () => {
    expect(RESIDUAL_LOSS_GROUP).toBe("ip");
    expect(RESIDUAL_LOSS_WINDOW_MS).toBe(10_000);
    const stats = { ip: [entry(1000, 4), entry(500, 1)], video: [entry(9999, 999)] };
    expect(lossReading(stats, 7)).toEqual({ ts: 7, rx_packets: 1500, rx_lost_packets: 5 });
    expect(lossReading({ video: [entry(1, 1)] }, 7)).toBeNull();
    expect(lossReading(null, 7)).toBeNull();
  });

  it("is the difference of lost packets over the difference of received packets", () => {
    // 2 lost out of 1000 between the two polls: 0.2%, whatever the totals were before.
    expect(residualLossPct([reading(0, 50_000, 300), reading(2_000, 51_000, 302)], 2_000)).toBeCloseTo(
      0.2,
    );
  });

  it("is the mean of the intervals in the window", () => {
    const readings = [
      reading(0, 0, 0),
      reading(2_000, 1000, 0), // 0%
      reading(4_000, 2000, 10), // 1%
      reading(6_000, 3000, 30), // 2%
    ];
    expect(residualLossPct(readings, 6_000)).toBeCloseTo(1);
  });

  it("ignores readings older than 10 seconds", () => {
    const readings = [
      reading(0, 0, 0),
      reading(2_000, 1000, 500), // 50%, but out of the window at 12.5 s
      reading(10_000, 5000, 500), // 0%
      reading(12_000, 6000, 510), // 1%
    ];
    expect(keepLossWindow(readings, 12_500).map((item) => item.ts)).toEqual([10_000, 12_000]);
    expect(residualLossPct(readings, 12_500)).toBeCloseTo(1);
    expect(keepLossWindow(readings, 12_000).map((item) => item.ts)).toEqual([2_000, 10_000, 12_000]);
  });

  it("discards the interval in which a counter went down (restart)", () => {
    const readings = [
      reading(0, 9000, 90),
      reading(2_000, 10_000, 100), // 1%
      reading(4_000, 200, 0), // restart: discarded
      reading(6_000, 1200, 30), // 3%
    ];
    expect(residualLossPct(readings, 6_000)).toBeCloseTo(2);
    // Only the lost counter going down is a restart too.
    expect(residualLossPct([reading(0, 100, 50), reading(2_000, 200, 10)], 2_000)).toBeNull();
  });

  it("has no value without a usable interval", () => {
    expect(residualLossPct([], 0)).toBeNull();
    expect(residualLossPct([reading(0, 100, 1)], 0)).toBeNull();
    // No packet arrived between the two polls.
    expect(residualLossPct([reading(0, 100, 1), reading(2_000, 100, 1)], 2_000)).toBeNull();
  });
});

describe("inputs.state", () => {
  it("reads what the Agent wrote and nothing else", () => {
    const state = parseInputState({
      liveInfo: { delay: 1200, resolution: "HDTV_720P", videoFrequency: "FR_59_94_HZ", extra: 1 },
      links: [{ name: "5G-1", rx_bitrate: 2500, rtt: 40, rx_percent_lost: 1 }, { rtt: 3 }],
      streamStats: { ip: [{ name: "ip", rx_packets: 10, rx_lost_packets: 1 }], other: [] },
      agent: { links_at_start: 3, residual_loss_pct: 0.4, quality: "warn", loss_readings: [{ ts: 1 }] },
      battery_pct: 80,
    });
    expect(state.liveInfo).toEqual({
      delay: 1200,
      resolution: "HDTV_720P",
      videoFrequency: "FR_59_94_HZ",
    });
    expect(state.links).toHaveLength(1);
    expect(state.links[0]).toMatchObject({ name: "5G-1", rx_bitrate: 2500, rtt: 40, tx_bitrate: 0 });
    expect(Object.keys(state.streamStats ?? {})).toEqual(["ip"]);
    expect(state.agent).toEqual({
      links_at_start: 3,
      residual_loss_pct: 0.4,
      quality: "warn",
      links_active: null,
      quality_reason: null,
    });
    expect(Object.keys(state).sort()).toEqual(["agent", "links", "liveInfo", "streamStats"]);
  });

  it("is empty when the Agent has written nothing yet", () => {
    expect(parseInputState(null)).toEqual(EMPTY_INPUT_STATE);
    expect(parseInputState({})).toEqual(EMPTY_INPUT_STATE);
    expect(parseInputState("x")).toEqual(EMPTY_INPUT_STATE);
  });

  it("names the video format from resolution and frequency", () => {
    expect(videoFormatLabel({ resolution: "HDTV_1080I", videoFrequency: "FR_50_HZ" })).toBe(
      "1080i · 50 Hz",
    );
    expect(videoFormatLabel({ resolution: "HDTV_720P", videoFrequency: "FR_59_94_HZ" })).toBe(
      "720p · 59.94 Hz",
    );
    expect(videoFormatLabel({ resolution: "FHD" })).toBe("FHD");
    expect(videoFormatLabel({})).toBeNull();
    expect(videoFormatLabel(null)).toBeNull();
  });

  it("is written when the quality class changes, otherwise at most every 5 seconds", () => {
    expect(STATE_WRITE_INTERVAL_MS).toBe(5_000);
    expect(shouldWriteState(null, "good", 0)).toBe(true);
    const written = { quality: "good" as const, at: 10_000 };
    expect(shouldWriteState(written, "good", 12_000)).toBe(false);
    expect(shouldWriteState(written, "good", 14_999)).toBe(false);
    expect(shouldWriteState(written, "good", 15_000)).toBe(true);
    expect(shouldWriteState(written, "warn", 10_500)).toBe(true);
    expect(shouldWriteState(written, null, 10_500)).toBe(true);
  });
});

describe("Live preview", () => {
  it("travels on the topic preview:{input_id}", () => {
    expect(previewTopic("abc")).toBe("preview:abc");
  });

  it("carries a JPEG and one audio level per channel", () => {
    expect(
      parsePreviewFrame({
        jpeg_base64: "AAAA",
        audio_levels: [{ peak: -12, decay: -20 }, { peak: "x" }, { peak: -3, decay: -9 }],
      }),
    ).toEqual({
      jpeg_base64: "AAAA",
      audio_levels: [
        { peak: -12, decay: -20 },
        { peak: -3, decay: -9 },
      ],
    });
    expect(parsePreviewFrame({ jpeg_base64: "AAAA" })).toEqual({ jpeg_base64: "AAAA", audio_levels: [] });
    expect(parsePreviewFrame({ audio_levels: [] })).toBeNull();
    expect(parsePreviewFrame(null)).toBeNull();
  });
});
