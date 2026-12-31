export type PickSaveStatus = "saving" | "saved" | "error";
type Job = () => Promise<void>;

/**
 * Serialize writes for each owner/bracket. While a request is in flight,
 * replace queued work with the newest complete snapshot. A failed final
 * snapshot is retained for Retry; a newer snapshot supersedes it.
 */
export class PickAutosave {
  private pending = new Map<string, Job>();
  private running = new Map<string, Promise<boolean>>();
  constructor(private status: (key: string, state: PickSaveStatus) => void) {}

  enqueue(key: string, job: Job) {
    this.pending.set(key, job);
    return this.retry(key);
  }

  retry(key: string): Promise<boolean> {
    const active = this.running.get(key);
    if (active) return active;
    if (!this.pending.has(key)) return Promise.resolve(true);
    this.status(key, "saving");
    // Defer starting the drain until running is registered.
    const drain = Promise.resolve().then(async () => {
      while (this.pending.has(key)) {
        const job = this.pending.get(key)!;
        this.pending.delete(key);
        try {
          await job();
        } catch (error) {
          console.error("FatBrackets pick autosave failed:", error);
          // A replacement snapshot includes all the latest selections.
          if (this.pending.has(key)) continue;
          this.pending.set(key, job);
          this.status(key, "error");
          return false;
        }
      }
      this.status(key, "saved");
      return true;
    }).finally(() => {
      this.running.delete(key);
    });
    this.running.set(key, drain);
    return drain;
  }

  async wait(key: string) {
    const active = this.running.get(key);
    if (active) await active;
    return !this.pending.has(key) && !this.running.has(key);
  }

  dirty(key?: string) {
    return key ? this.pending.has(key) || this.running.has(key) : this.pending.size > 0 || this.running.size > 0;
  }
}
