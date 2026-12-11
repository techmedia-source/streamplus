import { describe, expect, it } from "vitest";

import {
  csvDelimiter,
  formatDuration,
  isDay,
  LOG_EXPORT_MAX_ROWS,
  LOG_PAGE_SIZE,
  logFileName,
  logCommandPhase,
  logRange,
  toCsv,
} from "@/lib/command-log";
import { commandLabelKey, lateResultKey } from "@/lib/command-text";
import { COMMAND } from "@/contracts/agent-contract";
import { commandLogScope, ORG_ROLES } from "@/lib/roles";

describe("Who reads the command log", () => {
  it("shows everything to owner, admin and regia, their own commands to an operator, nothing to a viewer", () => {
    expect(ORG_ROLES.map(commandLogScope)).toEqual(["all", "all", "all", "own", "none"]);
    expect(commandLogScope(undefined)).toBe("none");
  });
});

describe("Log period", () => {
  it("includes the whole last day", () => {
    const range = logRange("2026-12-09", "2026-12-10");
    expect(range.from).toBe(new Date(2026, 11, 9).toISOString());
    expect(range.to).toBe(new Date(2026, 11, 11).toISOString());
  });

  it("leaves a side open when its day is missing or not a day", () => {
    expect(logRange(undefined, undefined)).toEqual({ from: null, to: null });
    expect(logRange("2026-02-31", "ieri")).toEqual({ from: null, to: null });
    expect(isDay("2026-12-10")).toBe(true);
    expect(isDay("10/12/2026")).toBe(false);
  });
});

describe("Log values", () => {
  it("keeps sent-but-unverifiable distinct on screen and in CSV, including late outcomes", () => {
    expect(logCommandPhase({ phase: "sent_unverifiable", error: null })).toBe("sent_unverifiable");
    expect(logCommandPhase({ phase: "done", error: null })).toBe("done");
    expect(logCommandPhase({ phase: "failed", error: "unverified" })).toBe("unverified");
    expect(lateResultKey("sent_unverifiable")).toBe("cmd.late.sentUnverifiable");
    expect(logCommandPhase({ phase: "failed", error: "hub_timeout", late_status: "done" })).toBe("done_late");
    expect(lateResultKey("done")).toBe("cmd.late.done");
  });
  it("shows the duration in milliseconds under a second, in seconds above", () => {
    expect(formatDuration(820, "it-IT")).toBe("820 ms");
    expect(formatDuration(1500, "it-IT")).toBe("1,5 s");
    expect(formatDuration(1500, "en-GB")).toBe("1.5 s");
    expect(formatDuration(null, "it-IT")).toBeNull();
  });

  it("has words for every command the app sends", () => {
    for (const type of Object.values(COMMAND)) expect(commandLabelKey(type)).toBeDefined();
    expect(commandLabelKey("mojo.custom")).toBeUndefined();
  });

  it("reads pages of 50 rows and exports at most 20,000", () => {
    expect(LOG_PAGE_SIZE).toBe(50);
    expect(LOG_EXPORT_MAX_ROWS).toBe(20_000);
  });
});

describe("CSV export", () => {
  it("uses the separator spreadsheets expect in each language", () => {
    expect(csvDelimiter("it")).toBe(";");
    expect(csvDelimiter("en")).toBe(",");
  });

  it("writes a header, one line per command and empty cells for missing values", () => {
    const csv = toCsv(["Ora", "Utente", "Durata (ms)"], [["2026-12-10T19:41:07Z", "Rita", 820], ["x", null, null]], ";");
    expect(csv).toBe("\uFEFFOra;Utente;Durata (ms)\r\n2026-12-10T19:41:07Z;Rita;820\r\nx;;\r\n");
  });

  it("quotes cells holding the separator, quotes or line breaks", () => {
    const csv = toCsv(["a"], [['dice "ciao"; poi'], ["due\nrighe"]], ";");
    expect(csv).toContain('"dice ""ciao""; poi"');
    expect(csv).toContain('"due\nrighe"');
  });

  it("never lets a text run as a spreadsheet formula", () => {
    const csv = toCsv(["a"], [["=HYPERLINK(1)"], ["+39 06"], ["@x"], ["-1"]], ",");
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).toContain("'+39 06");
    expect(csv).toContain("'@x");
    expect(csv).toContain("'-1");
  });

  it("names the file with the time of the export", () => {
    expect(logFileName(new Date(2026, 11, 10, 20, 41))).toBe("streamplus-registro-20261210-2041.csv");
  });
});
