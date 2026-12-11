import type { Level } from "./log.js";

export class ConfigError extends Error {}

export interface HubConfig {
  protocol: "http" | "https";
  host: string;
  port: number;
  apiKey: string;
  /** SHA-256 of the StreamHub certificate, 64 lowercase hex characters; null = no pinning. */
  fingerprint: string | null;
}

export interface Config {
  streamplusUrl: string;
  /** The same publishable key the web app uses. Never the service role key. */
  streamplusKey: string;
  /** Only used when there is no saved identity. */
  enrollToken: string | null;
  hub: HubConfig;
  /** Default true: commands are closed with `dry_run` and StreamHub is never changed. */
  dryRun: boolean;
  logLevel: Level;
  dataDir: string;
}

export const HUB_HTTP_PORT = 8893;
export const HUB_HTTPS_PORT = 8896;

const LEVELS: readonly Level[] = ["debug", "info", "warn", "error"];

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = (env[name] ?? "").trim();
  if (!value) throw new ConfigError(`Variabile mancante: ${name}`);
  return value;
}

/** True when the key is a Supabase service role (or secret) key: the Agent refuses to start. */
export function isServiceRoleKey(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length !== 3 || !parts[1]) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as unknown;
    return (
      payload !== null &&
      typeof payload === "object" &&
      (payload as { role?: unknown }).role === "service_role"
    );
  } catch {
    return false;
  }
}

export function normalizeFingerprint(value: string): string {
  const hex = value.replace(/^sha-?256[:=]/i, "").replace(/[:\s]/g, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hex)) {
    throw new ConfigError("STREAMHUB_TLS_FINGERPRINT non valida: servono 64 caratteri esadecimali (SHA-256)");
  }
  return hex;
}

export function parseHub(hostValue: string, apiKey: string, fingerprintValue: string | undefined): HubConfig {
  const fingerprint = fingerprintValue?.trim() ? normalizeFingerprint(fingerprintValue) : null;
  const withScheme = /^https?:\/\//i.test(hostValue);
  let url: URL;
  try {
    url = new URL(withScheme ? hostValue : `${fingerprint ? "https" : "http"}://${hostValue}`);
  } catch {
    throw new ConfigError("STREAMHUB_HOST non valido: indicare indirizzo o indirizzo:porta");
  }
  if (!url.hostname || (url.pathname !== "/" && url.pathname !== "") || url.search || url.username) {
    throw new ConfigError("STREAMHUB_HOST non valido: indicare solo indirizzo o indirizzo:porta");
  }
  const protocol = url.protocol === "https:" ? "https" : "http";
  if (protocol === "http" && fingerprint) {
    throw new ConfigError("STREAMHUB_TLS_FINGERPRINT richiede HTTPS: togliere http:// da STREAMHUB_HOST");
  }
  const port = url.port ? Number(url.port) : protocol === "https" ? HUB_HTTPS_PORT : HUB_HTTP_PORT;
  return { protocol, host: url.hostname, port, apiKey, fingerprint };
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const streamplusUrl = required(env, "STREAMPLUS_URL").replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(streamplusUrl);
  } catch {
    throw new ConfigError("STREAMPLUS_URL non valido");
  }
  const local = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (parsed.protocol !== "https:" && !local) throw new ConfigError("STREAMPLUS_URL deve iniziare con https://");

  const streamplusKey = required(env, "STREAMPLUS_KEY");
  if (isServiceRoleKey(streamplusKey)) {
    throw new ConfigError(
      "STREAMPLUS_KEY è una chiave di servizio: l'Agent usa solo la chiave pubblica dell'app e non parte",
    );
  }

  const level = (env["LOG_LEVEL"] ?? "info").trim().toLowerCase() as Level;
  if (!LEVELS.includes(level)) throw new ConfigError("LOG_LEVEL non valido: debug, info, warn o error");

  return {
    streamplusUrl,
    streamplusKey,
    enrollToken: (env["STREAMPLUS_ENROLL_TOKEN"] ?? "").trim() || null,
    hub: parseHub(required(env, "STREAMHUB_HOST"), required(env, "STREAMHUB_API_KEY"), env["STREAMHUB_TLS_FINGERPRINT"]),
    // Commands switch on only with an explicit 0.
    dryRun: (env["STREAMPLUS_DRY_RUN"] ?? "1").trim() !== "0",
    logLevel: level,
    dataDir: (env["STREAMPLUS_DATA_DIR"] ?? "/data").trim() || "/data",
  };
}
