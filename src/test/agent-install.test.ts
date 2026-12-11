import { describe, expect, it } from "vitest";

import { ENROLLMENT_VALID_MINUTES } from "@/contracts/agent-contract";
import {
  AGENT_IMAGE_PROVISIONAL,
  agentSetupState,
  dockerRunCommand,
  envFileContents,
  envFileCreateCommand,
  forgetEnrollment,
  hubSettingsState,
  isHubNameValid,
  minutesLeft,
  recallEnrollment,
  registeredWith,
  rememberEnrollment,
  resolveAgentImage,
} from "@/lib/agent-install";
import { canAssignInputs, canManageSettings } from "@/lib/roles";

const NOW = Date.parse("2026-12-11T07:00:00Z");
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

describe("Agent image", () => {
  it.each(["0.1.0", "0.1.1"])("uses the exact configured release %s without enabling commands", (version) => {
    const image = `ghcr.io/techmedia-source/streamplus-agent:${version}`;
    expect(resolveAgentImage(image)).toEqual({ image, provisional: false });
    const command = dockerRunCommand({ image, backendUrl: "https://example.supabase.co", backendKey: "sb_publishable_abc", token: "tok123" });
    expect(command.trim().endsWith(image)).toBe(true);
    expect(command).not.toContain("STREAMPLUS_DRY_RUN=0");
  });

  it("is provisional until AGENT_IMAGE names a published image", () => {
    expect(resolveAgentImage(undefined)).toEqual({ image: AGENT_IMAGE_PROVISIONAL, provisional: true });
    expect(resolveAgentImage("  ")).toEqual({ image: AGENT_IMAGE_PROVISIONAL, provisional: true });
    expect(resolveAgentImage(AGENT_IMAGE_PROVISIONAL).provisional).toBe(true);
    expect(resolveAgentImage("ghcr.io/acme/streamplus-agent:1")).toEqual({
      image: "ghcr.io/acme/streamplus-agent:1",
      provisional: false,
    });
  });
});

describe("Install command", () => {
  const command = dockerRunCommand({
    image: "ghcr.io/acme/streamplus-agent:1",
    backendUrl: "https://example.supabase.co",
    backendKey: "sb_publishable_abc",
    token: "tok123",
  });

  it("carries the publishable key and runs the container read-only, without added privileges", () => {
    expect(command).toContain("STREAMPLUS_KEY=sb_publishable_abc");
    expect(command).toContain("--read-only --tmpfs /tmp:rw,size=16m --cap-drop ALL --security-opt no-new-privileges");
    // Test mode is the Agent's default: the command never switches commands on.
    expect(command).not.toContain("STREAMPLUS_DRY_RUN");
  });

  it("carries the one-time token and the image from the setting", () => {
    expect(command).toContain("STREAMPLUS_ENROLL_TOKEN=tok123");
    expect(command).toContain("STREAMPLUS_URL=https://example.supabase.co");
    expect(command.trim().endsWith("ghcr.io/acme/streamplus-agent:1")).toBe(true);
  });

  it("never carries the StreamHub API key or address: they come from the env file", () => {
    expect(command).not.toContain("STREAMHUB_");
    expect(command).toContain("--env-file streamplus.env");
  });

  it("keeps the Agent's data in a volume and restarts it unless stopped", () => {
    expect(command).toContain("-v streamplus-agent:/data");
    expect(command).toContain("--restart unless-stopped");
  });

  it("puts host, API key and the optional TLS fingerprint in streamplus.env, created with 600", () => {
    expect(envFileCreateCommand()).toBe("install -m 600 /dev/null streamplus.env");
    expect(envFileContents().split("\n")).toEqual([
      "STREAMHUB_HOST=<IP_STREAMHUB>",
      "STREAMHUB_API_KEY=<API_KEY>",
      "# STREAMHUB_TLS_FINGERPRINT=<TLS_FINGERPRINT>",
    ]);
  });
});

describe("One-time token", () => {
  it("is valid for 30 minutes", () => {
    expect(ENROLLMENT_VALID_MINUTES).toBe(30);
    expect(minutesLeft(NOW + 30 * 60_000, NOW)).toBe(30);
    expect(minutesLeft(NOW + 61_000, NOW)).toBe(2);
    expect(minutesLeft(NOW - 1, NOW)).toBe(0);
  });

  it("is kept in memory only until it expires", () => {
    rememberEnrollment("hub-1", { token: "abc", expiresAt: NOW + 1_000 });
    expect(recallEnrollment("hub-1", NOW)?.token).toBe("abc");
    expect(recallEnrollment("hub-1", NOW + 1_000)).toBeNull();
    expect(recallEnrollment("hub-1", NOW)).toBeNull();
    rememberEnrollment("hub-2", { token: "def", expiresAt: NOW + 1_000 });
    forgetEnrollment("hub-2");
    expect(recallEnrollment("hub-2", NOW)).toBeNull();
  });
});

describe("Installation state", () => {
  it("goes from not installed, to waiting, to registered, to revoked", () => {
    expect(agentSetupState(undefined, null, NOW)).toBe("not_installed");
    expect(agentSetupState(undefined, NOW + 1, NOW)).toBe("waiting");
    expect(agentSetupState(undefined, NOW - 1, NOW)).toBe("not_installed");
    expect(agentSetupState({ revoked_at: null }, null, NOW)).toBe("registered");
    expect(agentSetupState({ revoked_at: iso(-1) }, null, NOW)).toBe("revoked");
    expect(agentSetupState({ revoked_at: iso(-1) }, NOW + 1, NOW)).toBe("waiting");
  });

  it("turns green only for an Agent registered after the token was created", () => {
    const expiresAt = NOW + 20 * 60_000; // created 10 minutes ago
    expect(registeredWith(undefined, expiresAt)).toBe(false);
    expect(registeredWith({ registered_at: iso(-60 * 60_000), revoked_at: null }, expiresAt)).toBe(false);
    expect(registeredWith({ registered_at: iso(-60_000), revoked_at: null }, expiresAt)).toBe(true);
    expect(registeredWith({ registered_at: iso(-60_000), revoked_at: iso(-1) }, expiresAt)).toBe(false);
    expect(registeredWith({ registered_at: iso(-60 * 60_000), revoked_at: null }, null)).toBe(true);
  });

  it("shows a revoked Agent as revoked, whatever it last reported", () => {
    const base = { streamhub_id: "h", last_seen_at: iso(-1_000), last_poll_at: iso(-1_000), hub_status: "ok" };
    expect(hubSettingsState({ ...base, revoked_at: null }, NOW)).toBe("ok");
    expect(hubSettingsState({ ...base, revoked_at: iso(-500) }, NOW)).toBe("revoked");
    expect(
      hubSettingsState({ ...base, last_seen_at: null, last_poll_at: null, hub_status: null, revoked_at: null }, NOW),
    ).toBe("registered");
    expect(hubSettingsState(undefined, NOW)).toBe("not_installed");
  });
});

describe("Settings access", () => {
  it("only owner and admin manage the settings", () => {
    expect(canManageSettings("owner")).toBe(true);
    expect(canManageSettings("admin")).toBe(true);
    expect(canManageSettings("regia")).toBe(false);
    expect(canManageSettings("operatore")).toBe(false);
    expect(canManageSettings("viewer")).toBe(false);
  });

  it("owner, admin and regia assign inputs", () => {
    expect(canAssignInputs("owner")).toBe(true);
    expect(canAssignInputs("admin")).toBe(true);
    expect(canAssignInputs("regia")).toBe(true);
    expect(canAssignInputs("operatore")).toBe(false);
    expect(canAssignInputs("viewer")).toBe(false);
  });

  it("a StreamHub name has 2 to 80 characters", () => {
    expect(isHubNameValid(" a ")).toBe(false);
    expect(isHubNameValid("Hub")).toBe(true);
    expect(isHubNameValid("x".repeat(81))).toBe(false);
  });
});
