/** Also used by error reporting on pages that don't load the Effect runtime. */
export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`No answer after ${ms} ms`);
    this.name = "TimeoutError";
  }
}
