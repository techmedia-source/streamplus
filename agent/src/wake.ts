import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import WebSocket from "ws";

import { WAKE_EVENT } from "./contract.js";

/**
 * The wake channel only makes commands arrive sooner: when it is down, the 5-second poll of
 * `agent_fetch_commands` goes on unchanged.
 */
export interface WakeChannel {
  /** Replaces any earlier subscription. `onStatus(false)` when the channel is not usable. */
  subscribe(topic: string, onWake: () => void, onStatus: (connected: boolean) => void): void;
  close(): Promise<void>;
}

const RESUBSCRIBE_MS = 5_000;

/** Supabase Realtime Broadcast with the publishable key: the only use of supabase-js. */
export class SupabaseWake implements WakeChannel {
  private readonly client: SupabaseClient;
  private channel: RealtimeChannel | null = null;
  private retry: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(url: string, key: string) {
    this.client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      // The `ws` transport: one implementation whatever the Node release.
      realtime: { transport: WebSocket as never },
    });
  }

  subscribe(topic: string, onWake: () => void, onStatus: (connected: boolean) => void): void {
    if (this.closed) return;
    if (this.retry) clearTimeout(this.retry);
    const previous = this.channel;
    this.channel = null;
    if (previous) void this.client.removeChannel(previous);

    const channel = this.client.channel(topic, { config: { broadcast: { self: false } } });
    this.channel = channel;
    channel.on("broadcast", { event: WAKE_EVENT }, () => onWake());
    channel.subscribe((status) => {
      if (this.closed || this.channel !== channel) return;
      onStatus(status === "SUBSCRIBED");
      if (status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        if (this.retry) clearTimeout(this.retry);
        this.retry = setTimeout(() => this.subscribe(topic, onWake, onStatus), RESUBSCRIBE_MS);
      }
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.retry) clearTimeout(this.retry);
    try {
      await this.client.removeAllChannels();
      this.client.realtime.disconnect();
    } catch {
      // Closing anyway.
    }
  }
}
