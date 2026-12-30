// Bounds media/model subprocess operations in this single-user process.
export class SubprocessGate {
  constructor({ maxActive = 1, maxWaiting = 8, waitMs = 30_000 } = {}) {
    this.maxActive = maxActive;
    this.maxWaiting = maxWaiting;
    this.waitMs = waitMs;
    this.active = 0;
    this.waiting = [];
    this.closed = false;
  }

  acquire() {
    if (this.closed) {
      const error = new Error("Media processing is shutting down.");
      error.status = 503;
      return Promise.reject(error);
    }
    if (this.active < this.maxActive) {
      this.active++;
      return Promise.resolve(this.releaseOnce());
    }
    if (this.waiting.length >= this.maxWaiting) {
      const error = new Error("Media processing is busy. Please try again later.");
      error.status = 503;
      return Promise.reject(error);
    }
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, timer: null };
      entry.timer = setTimeout(() => {
        const index = this.waiting.indexOf(entry);
        if (index !== -1) this.waiting.splice(index, 1);
        const error = new Error("Timed out waiting for media processing capacity.");
        error.status = 503;
        reject(error);
      }, this.waitMs);
      this.waiting.push(entry);
    });
  }

  close() {
    this.closed = true;
    for (const entry of this.waiting.splice(0)) {
      clearTimeout(entry.timer);
      const error = new Error("Media processing is shutting down.");
      error.status = 503;
      entry.reject(error);
    }
  }

  releaseOnce() {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiting.shift();
      if (next) {
        clearTimeout(next.timer);
        next.resolve(this.releaseOnce());
      } else {
        this.active--;
      }
    };
  }

  async run(task) {
    const release = await this.acquire();
    try { return await task(); } finally { release(); }
  }
}

export const subprocessGate = new SubprocessGate();
