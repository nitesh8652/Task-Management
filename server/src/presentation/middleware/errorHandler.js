import { ZodError } from 'zod';
import { AppError } from '../../business/errors.js';

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0].message });
  if (err instanceof AppError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request is not valid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large.' });
  console.error(err);
  return res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
}
