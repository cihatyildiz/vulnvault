import { defaultSchema } from 'rehype-sanitize';
import type { Options as SanitizeSchema } from 'rehype-sanitize';

/**
 * Sanitization allowlist for every rendered Markdown surface.
 *
 * Finding bodies contain live payloads captured during testing — `<img src=x
 * onerror=...>`, `[click](javascript:...)`, SVG polyglots. react-markdown already
 * refuses raw HTML (no rehype-raw anywhere in this codebase), and this schema is the
 * second layer that also covers Markdown's own injection surface: link/image URLs.
 *
 * `defaultSchema` restricts href/src protocols to http, https, mailto and tel, which is
 * what blocks `javascript:` and `data:` URLs. That restriction is deliberately not
 * loosened.
 */
export const markdownSanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    // rehype-highlight runs *after* sanitization (see markdownPlugins), so only the
    // language hint needs to survive the filter here.
    code: [...(defaultSchema.attributes?.code ?? []), ['className', /^language-./]],
    span: [...(defaultSchema.attributes?.span ?? []), ['className', /^hljs-./]],
    // Table alignment from GFM.
    th: [...(defaultSchema.attributes?.th ?? []), 'align'],
    td: [...(defaultSchema.attributes?.td ?? []), 'align'],
  },
  tagNames: [
    ...(defaultSchema.tagNames ?? []).filter((tag) => tag !== 'input'),
    // GFM tables/strikethrough.
    'table',
    'thead',
    'tbody',
    'tr',
    'th',
    'td',
    'del',
  ],
};

/**
 * Strips Markdown to readable plain text. Used for report metadata (cover page,
 * summaries in DOCX tables) where formatting characters would be noise.
 */
export function markdownToPlainText(markdown: string, maxLength = 4000): string {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\*\*([^*]*)\*\*/g, '$1')
    .replace(/\*([^*]*)\*/g, '$1')
    .replace(/_{1,2}([^_]*)_{1,2}/g, '$1')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/**
 * Escapes a value interpolated into generated Markdown — finding titles, asset names,
 * control IDs, captions.
 *
 * Four things are neutralised:
 *
 * - backslashes, which would otherwise cancel the escapes below;
 * - `|` and newlines, which would otherwise break out of a table row;
 * - `{{…}}`, which Confluence and Jira evaluate as a live macro on paste, so a finding
 *   title is not a code-execution vector in the destination wiki;
 * - `[…]`, which would turn a title fragment into a link reference.
 *
 * Finding *bodies* are deliberately not passed through this — they are Markdown the
 * assessor wrote on purpose, and escaping them would destroy intentional formatting.
 */
export function markdownTableCell(value: string): string {
  return value
    // First, or it would double the backslashes added by the replacements below.
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/\{\{/g, '\\{\\{')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .trim();
}
