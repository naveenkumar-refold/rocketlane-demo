/** Rocketlane error envelope: { errors: [{ errorCode, errorMessage, field? }] } (API reference Part 1). */
export type ErrorCode = 'BAD_REQUEST' | 'NOT_AUTHORIZED' | 'NOT_FOUND' | 'SERVER_ERROR' | 'TOO_MANY_REQUESTS' | 'NOT_IMPLEMENTED'
  | 'UPSTREAM_TIMEOUT' | 'UPSTREAM_UNAVAILABLE' | 'UPSTREAM_ERROR'
  /** Rocketlane app, per-project Jira: the project has no config yet / per-project setup is off. */
  | 'PROJECT_NOT_LINKED' | 'PER_PROJECT_OFF'
  /** Something to set up first (a missing field, a setting), or a choice that doesn't allow the request. */
  | 'CONFLICT';

export class RlError extends Error {
  constructor(
    public statusCode: number,
    public errorCode: ErrorCode,
    message: string,
    public field?: string,
  ) { super(message); }

  toBody() {
    return { errors: [{ errorCode: this.errorCode, errorMessage: this.message, ...(this.field ? { field: this.field } : {}) }] };
  }
}

export const badRequest = (detail: string, field?: string) =>
  new RlError(400, 'BAD_REQUEST', `Bad Request: ${detail}`, field);
export const notAuthorized = () => new RlError(401, 'NOT_AUTHORIZED', 'Not Authorized: User not authorized');
export const notFound = () => new RlError(404, 'NOT_FOUND', 'Not Found: Resource not found for given ID');
export const serverError = () =>
  new RlError(500, 'SERVER_ERROR', 'Server Error: Something went wrong on our end. Could not perform the requested action.');
export const notImplemented = (op: string) => new RlError(501, 'NOT_IMPLEMENTED', `Not Implemented: ${op} is not implemented in the mock yet`);
