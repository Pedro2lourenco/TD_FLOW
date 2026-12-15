import { NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';

const uuidSchema = z.string().uuid();

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && uuidSchema.safeParse(value).success;
}

/**
 * Envolve handlers async no Express 4 para garantir que qualquer rejeição
 * seja encaminhada ao error handler global sem derrubar o processo Node.
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
