/**
 * Convex queues a call while it can't reach the backend and sends it once it
 * can, so a call made while the connection is down never fails on its own.
 * The public pages stop waiting after a while and tell the customer, rather
 * than spin forever.
 */

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`No answer after ${ms} ms`);
    this.name = "TimeoutError";
  }
}

/**
 * `promise`, or a TimeoutError after `ms`. The call itself goes on: it may
 * still succeed later.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
