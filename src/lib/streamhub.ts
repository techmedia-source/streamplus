/** StreamHub codes, as documented by its API and stored as-is in `inputs`. */
export const CHANNEL = { free: 0, idle: 1, running: 2, error: 3 } as const;
export const CONNECTION = {
  disconnected: 0,
  connected: 1,
  connecting: 2,
  disconnecting: 3,
} as const;
export const RECORDER = { disabled: 0, off: 1, on: 2, error: 3, running: 4 } as const;
