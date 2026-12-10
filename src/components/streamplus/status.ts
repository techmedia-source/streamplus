export type StreamStatus = "onair" | "ready" | "warn" | "error" | "offline";

/** Fill and text colour for the three kinds of confirm action. Red only concerns the broadcast. */
export type ActionTone = "info" | "onair" | "error";

export const actionToneClass: Record<ActionTone, string> = {
  info: "bg-info text-on-info",
  onair: "bg-onair-pill text-on-onair",
  error: "bg-error text-on-error",
};
