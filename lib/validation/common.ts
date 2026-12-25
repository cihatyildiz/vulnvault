import { z } from 'zod';

/** Bodies are Markdown; cap them so a pasted binary blob cannot bloat a row unbounded. */
export const MAX_MARKDOWN_LENGTH = 200_000;

/**
 * Only http(s) survives. Findings legitimately contain attacker-controlled URLs copied
 * from testing, and `javascript:` / `data:` in a rendered reference link is a live XSS
 * sink even after HTML sanitization.
 */
export const httpUrl = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (value) => {
      try {
        const { protocol } = new URL(value);
        return protocol === 'http:' || protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'Must be an absolute http:// or https:// URL' },
  );

export const referenceLink = z.object({
  title: z.string().trim().min(1).max(300),
  url: httpUrl,
});

export const referenceLinks = z.array(referenceLink).max(50);

export const markdownText = z.string().max(MAX_MARKDOWN_LENGTH);

/** CWE-79, CWE-1004 — normalized to uppercase with the prefix. */
export const cweId = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^CWE-\d{1,5}$/, 'Expected the form CWE-79');

export const uuidField = z.uuid();

/** ISO date (YYYY-MM-DD); Drizzle `date` columns round-trip as strings. */
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export type ReferenceLink = z.infer<typeof referenceLink>;
