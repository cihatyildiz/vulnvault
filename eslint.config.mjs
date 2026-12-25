import coreWebVitals from 'eslint-config-next/core-web-vitals';
import typescript from 'eslint-config-next/typescript';

const config = [
  ...coreWebVitals,
  ...typescript,
  {
    rules: {
      // Hard guardrail, not a preference: finding bodies contain live XSS payloads
      // captured during testing. All rich text must go through the sanitized
      // Markdown renderer (lib/markdown.ts), never raw HTML injection.
      'react/no-danger': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
    },
  },
  {
    ignores: ['.next/**', 'node_modules/**', 'data/**', 'drizzle/**', 'playwright-report/**', 'next-env.d.ts'],
  },
];

export default config;
