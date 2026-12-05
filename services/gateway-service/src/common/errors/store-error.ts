/**
 * Error carrying an HTTP status code for store-level failures.
 */
export class StoreError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
