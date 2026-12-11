/** The notification worker: it only shows notifications, it caches nothing. */
export const PUSH_WORKER_PATH = "/push-sw.js";
/** Web Push on iPhone and iPad needs at least this system version, from the Home Screen. */
export const IOS_PUSH_MIN_VERSION = "16.4";

export interface PushEnvironment {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  /** iPhone or iPad. */
  isIos: boolean;
  /** Opened from the Home Screen icon. */
  isStandalone: boolean;
  /** Inside another page, such as an editor preview: notifications cannot be asked there. */
  inFrame: boolean;
  permission: "default" | "granted" | "denied";
}

/**
 * What this device can do about notifications.
 * - `framed`: open the app in its own tab first.
 * - `needs-install`: on iPhone, add the app to the Home Screen and open it from there.
 * - `unsupported`: this browser has no notifications.
 * - `blocked`: the person refused; only the browser settings bring them back.
 * - `available`: they can be turned on (or already are).
 */
export type PushAvailability = "framed" | "needs-install" | "unsupported" | "blocked" | "available";

export function pushAvailability(env: PushEnvironment): PushAvailability {
  if (env.inFrame) return "framed";
  if (env.isIos && !env.isStandalone) return "needs-install";
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) return "unsupported";
  return env.permission === "denied" ? "blocked" : "available";
}

/** The server key as the browser wants it: base64url text to bytes. */
export function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/**
 * True when a subscription the browser already holds was made with this server key. One made with
 * another key (or with none) receives nothing from the sender and has to be replaced.
 */
export function subscribedWithKey(existing: ArrayBuffer | null | undefined, publicKey: string): boolean {
  if (!existing) return false;
  const held = new Uint8Array(existing);
  const wanted = applicationServerKey(publicKey);
  return held.length === wanted.length && held.every((byte, index) => byte === wanted[index]);
}
