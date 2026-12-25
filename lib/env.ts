import { z } from 'zod';

/**
 * Validated once, on first use. Next loads .env.local automatically; scripts get it via
 * `tsx --env-file=.env.local`. Validation is deferred rather than run at import because
 * `next build` evaluates every route module and would otherwise need a DATABASE_URL just
 * to compile — nothing here is read until the first query or upload.
 */
const envSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required (cp env.example .env.local)'),
  UPLOADS_DIR: z.string().min(1).default('./data/uploads'),
  APP_BASE_URL: z
    .string()
    .default('http://127.0.0.1:3000')
    .refine((value) => {
      try {
        const { hostname } = new URL(value);
        return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
      } catch {
        return false;
      }
    }, 'APP_BASE_URL must stay on loopback — PDF export refuses non-local origins'),
  ASSESSOR_NAME: z.string().default(''),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment:\n${issues}`);
  }
  return parsed.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= loadEnv();
  return cached;
}
