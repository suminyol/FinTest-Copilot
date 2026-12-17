/**
 * An error that is safe to show to API clients. Anything that is not an
 * AppError is reported to clients as a generic 500.
 */
export class AppError extends Error {
  override name = 'AppError';

  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}
