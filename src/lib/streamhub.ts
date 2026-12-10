/** StreamHub codes, as documented by its API and stored as-is in `inputs`. */
export const CHANNEL = { free: 0, idle: 1, running: 2, error: 3 } as const;
export const CONNECTION = {
  disconnected: 0,
  connected: 1,
  connecting: 2,
  disconnecting: 3,
} as const;
export const RECORDER = { disabled: 0, off: 1, on: 2, error: 3, running: 4 } as const;
/** Play state of an SDI or NDI output. */
export const OUTPUT_PLAY = { stop: 0, pause: 1, play: 2 } as const;
/** State of an IP output. */
export const IP_OUTPUT = { free: 0, idle: 1, running: 2, error: 3 } as const;
