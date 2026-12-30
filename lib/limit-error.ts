/** The free limit is used up, or the service is busy or too slow. */
export class LimitError extends Error {
  /** True when trying again soon can help, false when the limit is used up. */
  constructor(message: string, readonly busy = false, /** Milliseconds until it works again, when the service says so. */ readonly wait = 0) {
    super(message);
  }
}
