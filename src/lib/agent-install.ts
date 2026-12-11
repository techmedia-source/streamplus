import {
  AGENT_ENV,
  AGENT_ENV_FILE,
  AGENT_ENV_FILE_MODE,
  ENROLLMENT_VALID_MINUTES,
} from "@/contracts/agent-contract";

import { hubLink, type AgentPulse, type StaleReason } from "./inputs";

/**
 * Value of the `AGENT_IMAGE` setting until the Agent's image is published. While the setting has
 * this value (or none), the install procedure warns that the command does not work yet.
 */
export const AGENT_IMAGE_PROVISIONAL = "ghcr.io/<organizzazione-github>/streamplus-agent:1";

/** Placeholders the installer replaces on the local machine: the app never asks for them. */
export const STREAMHUB_HOST_PLACEHOLDER = "<IP_STREAMHUB>";
export const STREAMHUB_API_KEY_PLACEHOLDER = "<API_KEY>";
export const STREAMHUB_TLS_FINGERPRINT_PLACEHOLDER = "<TLS_FINGERPRINT>";

export const HUB_NAME_MIN = 2;
export const HUB_NAME_MAX = 80;
export const HUB_LOCATION_MAX = 120;
/** Longest custom name of an input or output. */
export const CUSTOM_NAME_MAX = 80;

export interface AgentImage {
  image: string;
  /** The image is not published yet. */
  provisional: boolean;
}

export function resolveAgentImage(configured: string | undefined): AgentImage {
  const image = configured?.trim() || AGENT_IMAGE_PROVISIONAL;
  return { image, provisional: image === AGENT_IMAGE_PROVISIONAL };
}

export function isHubNameValid(name: string): boolean {
  const length = name.trim().length;
  return length >= HUB_NAME_MIN && length <= HUB_NAME_MAX;
}

/**
 * Creates the env file empty and already private, before anything secret is written in it. The
 * API key is then typed in an editor, so it never reaches the shell history.
 */
export function envFileCreateCommand(): string {
  return `install -m ${AGENT_ENV_FILE_MODE} /dev/null ${AGENT_ENV_FILE}`;
}

/** What the installer writes in the env file; the TLS fingerprint is optional, so commented out. */
export function envFileContents(): string {
  return [
    `${AGENT_ENV.hubHost}=${STREAMHUB_HOST_PLACEHOLDER}`,
    `${AGENT_ENV.hubApiKey}=${STREAMHUB_API_KEY_PLACEHOLDER}`,
    `# ${AGENT_ENV.hubTlsFingerprint}=${STREAMHUB_TLS_FINGERPRINT_PLACEHOLDER}`,
  ].join("\n");
}

/**
 * The `docker run` shown by the install procedure, with the one-time token already in it. The
 * StreamHub address and API key are not on this line: they come from the env file.
 */
export function dockerRunCommand({
  image,
  backendUrl,
  backendKey,
  token,
}: {
  image: string;
  backendUrl: string;
  /** The publishable key of the web app. */
  backendKey: string;
  token: string;
}): string {
  return [
    "docker run -d --name streamplus-agent",
    `--env-file ${AGENT_ENV_FILE}`,
    `-e ${AGENT_ENV.backendUrl}=${backendUrl}`,
    `-e ${AGENT_ENV.backendKey}=${backendKey}`,
    `-e ${AGENT_ENV.enrollToken}=${token}`,
    "-v streamplus-agent:/data",
    // Read-only file system except /data and a small in-memory /tmp; no added privileges.
    "--read-only --tmpfs /tmp:rw,size=16m --cap-drop ALL --security-opt no-new-privileges",
    "--restart unless-stopped",
    image,
  ].join(" \\\n  ");
}

/** Where the installation of a StreamHub's Agent stands. */
export type AgentSetupState = "not_installed" | "waiting" | "registered" | "revoked";

export function agentSetupState(
  agent: { revoked_at: string | null } | undefined,
  /** Expiry of the open one-time token, if any. */
  enrollmentExpiresAt: number | null,
  now: number,
): AgentSetupState {
  if (agent && agent.revoked_at === null) return "registered";
  if (enrollmentExpiresAt !== null && enrollmentExpiresAt > now) return "waiting";
  return agent ? "revoked" : "not_installed";
}

/** What the settings say about a StreamHub: the installation first, then how its data arrives. */
export type HubSettingsState = AgentSetupState | "ok" | Exclude<StaleReason, "not_installed">;

export function hubSettingsState(
  agent: (AgentPulse & { revoked_at: string | null }) | undefined,
  now: number,
): HubSettingsState {
  const setup = agentSetupState(agent, null, now);
  if (setup !== "registered") return setup;
  const link = hubLink(agent, now).state;
  // Registered but never heard from: the Agent has its token and has not reported yet.
  return link === "not_installed" ? "registered" : link;
}

/**
 * The Agent on record is the one this one-time token installed: it registered after the token
 * was created (both times come from the database).
 */
export function registeredWith(
  agent: { registered_at: string; revoked_at: string | null } | undefined,
  enrollmentExpiresAt: number | null,
): boolean {
  if (!agent || agent.revoked_at !== null) return false;
  if (enrollmentExpiresAt === null) return true;
  const createdAt = enrollmentExpiresAt - ENROLLMENT_VALID_MINUTES * 60_000;
  return new Date(agent.registered_at).getTime() >= createdAt;
}

/** Whole minutes a one-time token is still valid, never below zero. */
export function minutesLeft(expiresAt: number, now: number): number {
  return Math.max(0, Math.ceil((expiresAt - now) / 60_000));
}

interface Enrollment {
  token: string;
  expiresAt: number;
}

/**
 * The one-time token is returned once, when it is created: it lives only in this page's memory,
 * so it can be shown after moving from "Add StreamHub" to the install procedure.
 */
const enrollments = new Map<string, Enrollment>();

export function rememberEnrollment(hubId: string, enrollment: Enrollment) {
  enrollments.set(hubId, enrollment);
}
export function recallEnrollment(hubId: string, now: number): Enrollment | null {
  const found = enrollments.get(hubId);
  if (!found) return null;
  if (found.expiresAt <= now) {
    enrollments.delete(hubId);
    return null;
  }
  return found;
}
export function forgetEnrollment(hubId: string) {
  enrollments.delete(hubId);
}

/**
 * A real StreamHub takes no command until the firmware it reports has been approved by an owner
 * or admin (`approve_streamhub_firmware`); a new firmware asks again. Mirrors the database rule
 * (`private.hub_read_only`) only to show the notice: the database refuses and withholds commands.
 */
export function hubReadOnly(hub: {
  is_simulated: boolean;
  firmware_version: string | null;
  firmware_approved: string | null;
}): boolean {
  if (hub.is_simulated) return false;
  return hub.firmware_version === null || hub.firmware_approved !== hub.firmware_version;
}
