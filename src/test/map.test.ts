import { describe, expect, it } from "vitest";
import { canPlaceUnit, canViewMap, isCurrentPosition, mapInputs, mapTone, POSITION_MAX_AGE_MS, type PositionRow } from "@/lib/map";
import type { InputRow } from "@/lib/live-data";
const now = Date.parse("2026-12-11T12:00:00Z");
const p: PositionRow = { input_id: "a", org_id: "o", lat: 41.9, lon: 12.5, updated_at: new Date(now).toISOString() };
const input = { id: "a", connection_status: 1, channel_status: 2, quality: "good" } as InputRow;
describe("Mappa", () => {
  it("owner, admin e regia vedono tutte le unità; operatore solo le assegnate; viewer nessuna", () => {
    const rows = [input, { ...input, id: "b" }];
    for (const role of ["owner", "admin", "regia"] as const) expect(mapInputs(rows, role, new Set(["a"]))).toHaveLength(2);
    expect(mapInputs(rows, "operatore", new Set(["a"])).map((i) => i.id)).toEqual(["a"]);
    expect(mapInputs(rows, "viewer", new Set(["a"]))).toEqual([]);
    expect(canViewMap("viewer")).toBe(false);
  });
  it("nessuna posizione per ingresso scollegato", () => {
    expect(canPlaceUnit({ connection_status: 0 }, p, now)).toBe(false);
    expect(canPlaceUnit(input, p, now)).toBe(true);
  });
  it("posizione nascosta oltre dieci minuti; confine esatto ancora visibile", () => {
    expect(isCurrentPosition(p, now + POSITION_MAX_AGE_MS)).toBe(true);
    expect(isCurrentPosition(p, now + POSITION_MAX_AGE_MS + 1)).toBe(false);
  });
  it("unità senza posizione o coordinate non valide vanno nell'elenco", () => {
    expect(canPlaceUnit(input, undefined, now)).toBe(false);
    expect(canPlaceUnit(input, { ...p, lat: 91 }, now)).toBe(false);
  });
  it("stato in onda rosso, pronta verde, degradata ambra, dati fermi grigi", () => {
    expect(mapTone(input, false)).toBe("onair");
    expect(mapTone({ ...input, channel_status: 1 }, false)).toBe("ready");
    expect(mapTone({ ...input, quality: "warn" }, false)).toBe("warn");
    expect(mapTone(input, true)).toBe("offline");
  });
});
