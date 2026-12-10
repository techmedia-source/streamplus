import { readFileSync } from "node:fs";
import path from "node:path";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FreshnessIndicator, HoldToConfirmButton } from "@/components/streamplus";
import { nextPeak, vuZone } from "@/lib/audio-levels";
import { canViewCatalog } from "@/lib/catalog-access";
import { isStale } from "@/lib/freshness";

const css = readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");

function tokens(selector: RegExp): Record<string, string> {
  const block = selector.exec(css)?.[1] ?? "";
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((match) => [
      match[1] ?? "",
      (match[2] ?? "").toLowerCase(),
    ]),
  );
}

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const dark = tokens(/:root,\s*\.theme-dark\s*\{([^}]*)\}/);
const light = tokens(/\.theme-light\s*\{([^}]*)\}/);

describe("colour tokens", () => {
  it("uses the approved dark values", () => {
    expect(dark).toMatchObject({
      bg: "#0b0d10",
      surface: "#161a20",
      "surface-raised": "#1e232b",
      text: "#f2f4f7",
      "text-muted": "#9aa3af",
      onair: "#ff3b30",
      "onair-pill": "#d92d20",
      ready: "#30d158",
      warn: "#ffb020",
      error: "#ff7a45",
      info: "#4c9aff",
      offline: "#6b7280",
    });
  });

  it("uses the approved light values", () => {
    expect(light).toMatchObject({
      bg: "#ffffff",
      surface: "#f4f5f7",
      text: "#0b0d10",
      "text-muted": "#535b66",
      onair: "#c4221a",
      "onair-pill": "#c4221a",
      ready: "#1a7f37",
      warn: "#8a5a00",
      error: "#b93d0a",
      info: "#1a5fd0",
      offline: "#7a828e",
    });
  });

  it.each([
    ["dark", dark],
    ["light", light],
  ])("meets WCAG AA in the %s theme", (_name, theme) => {
    const value = (name: string) => theme[name] ?? "";
    const surfaces = ["bg", "surface", "surface-raised"];
    for (const surface of surfaces) {
      for (const text of ["text", "text-muted", "ready", "warn", "error", "info"]) {
        expect(
          contrast(value(text), value(surface)),
          `${text} on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
      // offline is for icons and borders only: 3:1.
      expect(
        contrast(value("offline"), value(surface)),
        `offline on ${surface}`,
      ).toBeGreaterThanOrEqual(3);
    }
    // onair as text sits on bg or surface only; on fills the paired "on" colour is used.
    for (const surface of ["bg", "surface"]) {
      expect(contrast(value("onair"), value(surface))).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(value("on-onair"), value("onair-pill"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(value("on-error"), value("error"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(value("on-info"), value("info"))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("freshness", () => {
  it("turns stale only after more than 10 seconds", () => {
    expect(isStale(0, 10_000)).toBe(false);
    expect(isStale(0, 10_001)).toBe(true);
  });

  it("shows the time of the last update when stale", () => {
    const updatedAt = new Date(2026, 11, 10, 15, 12, 4).getTime();
    render(<FreshnessIndicator updatedAt={updatedAt} now={updatedAt + 11_000} />);
    expect(screen.getByText("Dati fermi alle 15:12:04")).toHaveAttribute("data-stale", "true");
  });
});

describe("audio levels", () => {
  it("places the thresholds at -18 and -6 dBFS", () => {
    expect(vuZone(-18.1)).toBe("nominal");
    expect(vuZone(-18)).toBe("hot");
    expect(vuZone(-6.1)).toBe("hot");
    expect(vuZone(-6)).toBe("peak");
  });

  it("holds the peak for 1.5 seconds", () => {
    const held = nextPeak(null, -4, 0);
    expect(nextPeak(held, -20, 1_499)).toEqual({ value: -4, at: 0 });
    expect(nextPeak(held, -20, 1_500)).toEqual({ value: -20, at: 1_500 });
    expect(nextPeak(held, -2, 500)).toEqual({ value: -2, at: 500 });
  });
});

describe("HoldToConfirmButton", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("confirms only after a full 2-second hold", () => {
    const onConfirm = vi.fn();
    render(<HoldToConfirmButton label="Ferma diretta" onConfirm={onConfirm} />);
    const button = screen.getByRole("button", { name: "Ferma diretta" });

    fireEvent.pointerDown(button);
    act(() => void vi.advanceTimersByTime(1_999));
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("cancels when released early, and a plain click does nothing", () => {
    const onConfirm = vi.fn();
    render(<HoldToConfirmButton label="Ferma diretta" onConfirm={onConfirm} />);
    const button = screen.getByRole("button", { name: "Ferma diretta" });

    fireEvent.pointerDown(button);
    act(() => void vi.advanceTimersByTime(1_500));
    fireEvent.pointerUp(button);
    fireEvent.click(button);
    act(() => void vi.advanceTimersByTime(5_000));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("works from the keyboard by holding Space", () => {
    const onConfirm = vi.fn();
    render(<HoldToConfirmButton label="Ferma diretta" onConfirm={onConfirm} />);
    const button = screen.getByRole("button", { name: "Ferma diretta" });

    fireEvent.keyDown(button, { key: " " });
    act(() => void vi.advanceTimersByTime(2_000));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("catalog access", () => {
  const published = "streamplus.lovable.app";

  it("is closed to normal users on the published site", () => {
    expect(canViewCatalog({ isDev: false, hostname: published })).toBe(false);
    expect(canViewCatalog({ isDev: false, hostname: published, role: "operatore" })).toBe(false);
    expect(
      canViewCatalog({ isDev: false, hostname: "streamplus.example.com", role: "regia" }),
    ).toBe(false);
  });

  it("is open to admins and in development environments", () => {
    expect(canViewCatalog({ isDev: false, hostname: published, role: "admin" })).toBe(true);
    expect(canViewCatalog({ isDev: true, hostname: published })).toBe(true);
    expect(
      canViewCatalog({
        isDev: false,
        hostname: "id-preview--cf2a9577-ab92-489b-accd-60bfa3b5d037.lovable.app",
      }),
    ).toBe(true);
  });
});
