import { describe, expect, it } from "vitest";

import { ADMIN_ACTIONS, ADMIN_FIELDS, adminActionKey, adminChanges } from "@/lib/admin-log";
import { logFileName } from "@/lib/command-log";
import { outputName } from "@/lib/routing";

describe("Administration log", () => {
  it("records every kind of change the owner listed", () => {
    for (const action of [
      "streamhub.added",
      "streamhub.updated",
      "streamhub.removed",
      "agent.registered",
      "agent.revoked",
      "input.renamed",
      "output.renamed",
      "member.role_changed",
      "member.invited",
      "member.removed",
      "member.mfa_reset",
      "assignment.added",
      "assignment.removed",
      "org.deletion_requested",
      "org.deletion_cancelled",
    ]) {
      expect(ADMIN_ACTIONS).toContain(action);
      expect(adminActionKey(action)).not.toBeNull();
    }
    expect(adminActionKey("something.else")).toBeNull();
  });

  it("shows value before and after for a change", () => {
    expect(adminChanges({ name: "Regia 1" }, { name: "Regia A" })).toEqual([
      { field: "name", before: "Regia 1", after: "Regia A" },
    ]);
    // A cleared or first-time name has an empty side.
    expect(adminChanges({}, { name: "Regia A" })).toEqual([
      { field: "name", before: null, after: "Regia A" },
    ]);
    expect(adminChanges({ name: "Hub", location: "Rack 2" }, { name: "Hub" })).toEqual([
      { field: "location", before: "Rack 2", after: null },
    ]);
  });

  it("shows one side when something was added or removed", () => {
    expect(adminChanges(null, { name: "Hub", location: "Rack 2" })).toEqual([
      { field: "name", after: "Hub" },
      { field: "location", after: "Rack 2" },
    ]);
    expect(adminChanges({ role: "regia", email: "a@b.it" }, null)).toEqual([
      { field: "role", before: "regia" },
      { field: "email", before: "a@b.it" },
    ]);
    expect(adminChanges({ role: "operatore" }, { role: "regia", email: "a@b.it" })).toEqual([
      { field: "role", before: "operatore", after: "regia" },
      { field: "email", after: "a@b.it" },
    ]);
  });

  it("never shows a token, key or code, even if a row carried one", () => {
    expect(ADMIN_FIELDS.some((field) => /token|key|code|secret|hash/i.test(field))).toBe(false);
    expect(adminChanges(null, { token: "abc", api_key: "x", code: "123456", version: "1.0" })).toEqual([
      { field: "version", after: "1.0" },
    ]);
  });

  it("exports to its own file name", () => {
    const at = new Date(2026, 11, 11, 7, 5);
    expect(logFileName(at)).toBe("streamplus-registro-20261211-0705.csv");
    expect(logFileName(at, "amministrazione")).toBe(
      "streamplus-registro-amministrazione-20261211-0705.csv",
    );
  });
});

describe("Output names", () => {
  it("the custom name comes before the StreamHub one, then the slot", () => {
    expect(outputName({ custom_name: "Regia 1", name: "SDI 1", kind: "sdi", hub_key: "1" })).toBe("Regia 1");
    expect(outputName({ custom_name: "  ", name: "SDI 1", kind: "sdi", hub_key: "1" })).toBe("SDI 1");
    expect(outputName({ name: null, kind: "ip", hub_key: "out2" })).toBe("IP out2");
  });
});
