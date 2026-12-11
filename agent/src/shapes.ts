/**
 * The shape the Agent expects from every StreamHub answer is written in code and checked here.
 * A required field that is missing or of another type makes the answer unusable (`ShapeError`
 * thrown); an optional one of another type is reported and read as absent. Either way the Agent
 * sends a "risposta StreamHub inattesa" event and never crashes.
 */
export class ShapeError extends Error {
  constructor(
    /** Generic path, such as `/inputs/{id}/live/info`: never a complete URL. */
    readonly endpoint: string,
    readonly field: string,
    readonly expected: string,
    readonly got: string,
  ) {
    super(`risposta inattesa da ${endpoint}: ${field} atteso ${expected}, ricevuto ${got}`);
    this.name = "ShapeError";
  }
}

export type IssueSink = (issue: ShapeError) => void;

export function typeName(value: unknown): string {
  if (value === undefined) return "missing";
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export class Reader {
  private constructor(
    readonly endpoint: string,
    private readonly raw: Record<string, unknown>,
    private readonly path: string,
    private readonly onIssue: IssueSink,
  ) {}

  static root(endpoint: string, value: unknown, onIssue: IssueSink): Reader {
    if (!isObject(value)) throw new ShapeError(endpoint, "(root)", "object", typeName(value));
    return new Reader(endpoint, value, "", onIssue);
  }

  private name(key: string): string {
    return this.path ? `${this.path}.${key}` : key;
  }
  private fail(key: string, expected: string): never {
    throw new ShapeError(this.endpoint, this.name(key), expected, typeName(this.raw[key]));
  }
  private issue(key: string, expected: string): null {
    this.onIssue(new ShapeError(this.endpoint, this.name(key), expected, typeName(this.raw[key])));
    return null;
  }
  private absent(key: string): boolean {
    return this.raw[key] === undefined || this.raw[key] === null;
  }

  reqString(key: string): string {
    const value = this.raw[key];
    return typeof value === "string" && value.length > 0 ? value : this.fail(key, "string");
  }
  reqInt(key: string): number {
    const value = this.raw[key];
    return typeof value === "number" && Number.isInteger(value) ? value : this.fail(key, "integer");
  }
  reqObject(key: string): Reader {
    const value = this.raw[key];
    return isObject(value) ? new Reader(this.endpoint, value, this.name(key), this.onIssue) : this.fail(key, "object");
  }
  reqArray(key: string): Reader[] {
    const value = this.raw[key];
    if (!Array.isArray(value)) return this.fail(key, "array");
    return this.items(key, value);
  }

  optString(key: string): string | null {
    if (this.absent(key)) return null;
    const value = this.raw[key];
    return typeof value === "string" ? value : this.issue(key, "string");
  }
  optNumber(key: string): number | null {
    if (this.absent(key)) return null;
    const value = this.raw[key];
    return typeof value === "number" && Number.isFinite(value) ? value : this.issue(key, "number");
  }
  optInt(key: string): number | null {
    if (this.absent(key)) return null;
    const value = this.raw[key];
    return typeof value === "number" && Number.isInteger(value) ? value : this.issue(key, "integer");
  }
  optBool(key: string): boolean | null {
    if (this.absent(key)) return null;
    const value = this.raw[key];
    if (typeof value === "boolean") return value;
    // StreamHub documents some flags as "0 / 1".
    if (value === 0 || value === 1) return value === 1;
    return this.issue(key, "boolean");
  }
  /** GPS coordinates arrive as text; empty text means no position. */
  optCoordinate(key: string): number | null {
    if (this.absent(key)) return null;
    const value = this.raw[key];
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value !== "string") return this.issue(key, "string");
    if (value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : this.issue(key, "numeric string");
  }
  /** Missing = empty. */
  optArray(key: string): Reader[] {
    if (this.absent(key)) return [];
    const value = this.raw[key];
    if (!Array.isArray(value)) {
      this.issue(key, "array");
      return [];
    }
    return this.items(key, value);
  }

  private items(key: string, value: unknown[]): Reader[] {
    return value.map((item, index) => {
      if (!isObject(item)) {
        throw new ShapeError(this.endpoint, `${this.name(key)}[${index}]`, "object", typeName(item));
      }
      return new Reader(this.endpoint, item, `${this.name(key)}[]`, this.onIssue);
    });
  }
}
