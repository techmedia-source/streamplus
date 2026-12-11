import type { Redactor } from "./redact.js";

export type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface LogFields {
  duration_ms?: number;
  outcome?: string;
  [key: string]: unknown;
}

export type Sink = (line: string) => void;

const plain = (value: unknown): unknown =>
  value instanceof Error ? { name: value.name, message: value.message } : value;

/** One JSON line per event: time, level, component, message, duration, outcome. */
export class Logger {
  constructor(
    private readonly redactor: Redactor,
    private readonly level: Level,
    private readonly sink: Sink = (line) => void process.stdout.write(`${line}\n`),
    private readonly component = "agent",
  ) {}

  child(component: string): Logger {
    return new Logger(this.redactor, this.level, this.sink, component);
  }

  private write(level: Level, msg: string, fields?: LogFields): void {
    if (ORDER[level] < ORDER[this.level]) return;
    const entry: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      component: this.component,
      msg,
    };
    if (fields) for (const [key, value] of Object.entries(fields)) entry[key] = plain(value);
    let line: string;
    try {
      line = JSON.stringify(entry);
    } catch {
      line = JSON.stringify({ ts: entry["ts"], level, component: this.component, msg });
    }
    this.sink(this.redactor.redact(line));
  }

  debug(msg: string, fields?: LogFields): void {
    this.write("debug", msg, fields);
  }
  info(msg: string, fields?: LogFields): void {
    this.write("info", msg, fields);
  }
  warn(msg: string, fields?: LogFields): void {
    this.write("warn", msg, fields);
  }
  error(msg: string, fields?: LogFields): void {
    this.write("error", msg, fields);
  }
}
