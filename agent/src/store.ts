import { chmod, mkdir, readFile, rename, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";

/** What `register-agent` answers; the permanent token appears only there. */
export interface Identity {
  token: string;
  agent_id: string;
  streamhub_id: string;
  org_id: string;
}

export const IDENTITY_FILE = "agent.json";
export const HEALTH_FILE = "health";
/** The Docker HEALTHCHECK fails when the last successful heartbeat is older than this. */
export const HEALTH_MAX_AGE_MS = 60_000;

const isIdentity = (value: unknown): value is Identity => {
  if (value === null || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return ["token", "agent_id", "streamhub_id", "org_id"].every(
    (key) => typeof row[key] === "string" && (row[key] as string).length > 0,
  );
};

export class Store {
  constructor(private readonly dir: string) {}

  get identityPath(): string {
    return path.join(this.dir, IDENTITY_FILE);
  }
  get healthPath(): string {
    return path.join(this.dir, HEALTH_FILE);
  }

  /** Null when the Agent was never registered on this volume. */
  async loadIdentity(): Promise<Identity | null> {
    let text: string;
    try {
      text = await readFile(this.identityPath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    const parsed = JSON.parse(text) as unknown;
    if (!isIdentity(parsed)) throw new Error(`${IDENTITY_FILE} non valido: cancellarlo e registrare di nuovo l'Agent`);
    return { token: parsed.token, agent_id: parsed.agent_id, streamhub_id: parsed.streamhub_id, org_id: parsed.org_id };
  }

  /** Written whole and readable by its owner only (600). */
  async saveIdentity(identity: Identity): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const temporary = `${this.identityPath}.tmp`;
    await writeFile(temporary, `${JSON.stringify(identity)}\n`, { mode: 0o600 });
    await chmod(temporary, 0o600);
    await rename(temporary, this.identityPath);
  }

  /** Touched at every successful heartbeat. */
  async touchHealth(): Promise<void> {
    const now = new Date();
    try {
      await utimes(this.healthPath, now, now);
    } catch {
      await writeFile(this.healthPath, "", { mode: 0o600 });
    }
  }

  async healthAgeMs(now = Date.now()): Promise<number | null> {
    try {
      return now - (await stat(this.healthPath)).mtimeMs;
    } catch {
      return null;
    }
  }
}
