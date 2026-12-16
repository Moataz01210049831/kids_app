/** Too many images are waiting: the client should retry later (503 + Retry-After). */
export class ProcessingBusyError extends Error {
  constructor() {
    super('server_busy');
  }
}

/**
 * Limits how many images are processed at once (shared hosting: CPU and memory are capped per account)
 * and how many may wait. Requests beyond that are refused straight away instead of piling up in memory.
 */
export class ProcessingQueue {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly concurrency: number,
    private readonly maxWaiting: number,
  ) {}

  get pending(): number {
    return this.active + this.waiting.length;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.concurrency) {
      if (this.waiting.length >= this.maxWaiting) throw new ProcessingBusyError();
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.active++;
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      // Hand the slot straight to the next task (active stays the same), or free it.
      if (next) next();
      else this.active--;
    }
  }
}
