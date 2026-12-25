import { ZodError } from 'zod';
import { UserFacingError } from '@/lib/errors';

/**
 * Server actions never throw into the client. They return this envelope so form code
 * can render field-level errors without a try/catch, and so an unexpected internal
 * error message is logged rather than leaked into the UI.
 */
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}

export function fail(error: string, fieldErrors?: Record<string, string[]>): ActionResult<never> {
  return { ok: false, error, fieldErrors };
}

export function fromZodError(error: ZodError): ActionResult<never> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return { ok: false, error: 'Validation failed', fieldErrors };
}

/**
 * Validation failures and `UserFacingError`s carry a message written for the assessor and
 * are surfaced verbatim. Anything else is a bug: logged with its context, reported
 * generically.
 */
export function toActionError(error: unknown, context: string): ActionResult<never> {
  if (error instanceof ZodError) return fromZodError(error);
  if (error instanceof UserFacingError) {
    return fail(error.message, error.field ? { [error.field]: [error.message] } : undefined);
  }
  console.error(`[${context}]`, error);
  return fail('Something went wrong. Check the server log for details.');
}
