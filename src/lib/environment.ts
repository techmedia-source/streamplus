const PREVIEW_SUFFIXES = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];
const LIVE_PREVIEW_SUFFIXES = [".lovableproject.com", ".lovableproject-dev.com"];
const STATIC_PREVIEW = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;
const BRANDED_LIVE_PREVIEW = /^live--[0-9a-f-]{36}(?:-thr[_-][a-z0-9]+)?$/;
const DEV_PROJECT = /^project--[0-9a-f-]{36}-dev$/;

/**
 * True for development hosts (localhost and Lovable previews), false for the published site
 * and custom domains. Selects behaviour only: it never authorises a user.
 */
export function isPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1") return true;
  if (LIVE_PREVIEW_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;

  const suffix = PREVIEW_SUFFIXES.find((candidate) => host.endsWith(candidate));
  if (!suffix) return false;
  const labels = host.slice(0, -suffix.length).split(".");
  const first = labels[0] ?? "";
  if (STATIC_PREVIEW.test(first)) return labels.length <= 2;
  if (BRANDED_LIVE_PREVIEW.test(first)) return labels.length === 2;
  if (DEV_PROJECT.test(first)) return labels.length === 1;
  return false;
}
