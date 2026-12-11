import type { JsonValue } from "./contract.js";

export interface AgentEvent {
  event: string;
  inputId: string | null;
  payload: Record<string, JsonValue>;
}

export const EVENT_QUEUE_MAX = 500;

/**
 * Events waiting while StreamPlus cannot be reached: kept in memory, at most 500. The oldest are
 * dropped, and their count is sent once the connection is back.
 */
export class EventQueue {
  private items: AgentEvent[] = [];
  private droppedCount = 0;

  constructor(private readonly max = EVENT_QUEUE_MAX) {}

  push(event: AgentEvent): void {
    this.items.push(event);
    while (this.items.length > this.max) {
      this.items.shift();
      this.droppedCount += 1;
    }
  }
  peek(): AgentEvent | undefined {
    return this.items[0];
  }
  shift(): void {
    this.items.shift();
  }
  get size(): number {
    return this.items.length;
  }
  get dropped(): number {
    return this.droppedCount;
  }
  clearDropped(count: number): void {
    this.droppedCount = Math.max(0, this.droppedCount - count);
  }
}
