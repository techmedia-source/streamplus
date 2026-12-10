/** Elapsed time as HH:MM:SS. */
export function formatTimecode(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

/** Wall-clock time as HH:MM:SS in the device's time zone. */
export function formatClock(timestamp: number, localeTag: string): string {
  return new Intl.DateTimeFormat(localeTag, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(timestamp);
}

export function formatBitrate(kbps: number, localeTag: string): string {
  const value = new Intl.NumberFormat(localeTag, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(kbps / 1000);
  return `${value} Mb/s`;
}

export function formatDb(db: number, localeTag: string): string {
  const value = new Intl.NumberFormat(localeTag, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(db);
  return `${value} dB`;
}
