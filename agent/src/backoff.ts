/** Growing waits with random variation, from `min` to `max`, for every network error. */
export class Backoff {
  private attempt = 0;

  constructor(
    private readonly min = 1_000,
    private readonly max = 60_000,
    private readonly random: () => number = Math.random,
  ) {}

  /** The next wait in ms: doubles each time, ±25 %, never outside [min, max]. */
  next(): number {
    const base = Math.min(this.max, this.min * 2 ** this.attempt);
    this.attempt = Math.min(this.attempt + 1, 30);
    const jittered = base * (0.75 + this.random() * 0.5);
    return Math.round(Math.min(this.max, Math.max(this.min, jittered)));
  }

  reset(): void {
    this.attempt = 0;
  }

  get failing(): boolean {
    return this.attempt > 0;
  }
}
