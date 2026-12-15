/** An expected failure whose message is safe to show to the user. */
export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const badRequest = (m) => new AppError(400, m);
export const unauthorized = (m = 'Please log in.') => new AppError(401, m);
export const forbidden = (m = 'You are not allowed to do that.') => new AppError(403, m);
export const notFound = (m = 'Not found.') => new AppError(404, m);
export const conflict = (m) => new AppError(409, m);
