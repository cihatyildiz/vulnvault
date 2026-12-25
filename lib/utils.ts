export { cn } from 'cn';

/** Drizzle treats an explicit `undefined` as "set to default", so strip those keys. */
export function stripUndefined<T extends Record<string, unknown>>(value: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) out[key as keyof T] = item as T[keyof T];
  }
  return out;
}
