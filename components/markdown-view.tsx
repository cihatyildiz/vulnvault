import Markdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { markdownSanitizeSchema } from '@/lib/markdown';

/**
 * The only Markdown renderer in the application. Every finding body, template preview
 * and report section goes through it.
 *
 * Plugin order matters: sanitization runs **before** highlighting. rehype-highlight only
 * emits `<span class="hljs-*">` elements of its own making, so running it after the
 * filter cannot reintroduce anything dangerous — whereas running it first would force
 * the allowlist to be widened to admit its output.
 */
export function MarkdownView({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeSanitize, markdownSanitizeSchema], rehypeHighlight]}
        components={{
          // Reference links point at attacker-supplied hosts copied during testing;
          // never leak the referrer or pass link equity to them.
          a: ({ href, children: linkChildren }) => (
            <a href={href} rel="noopener noreferrer nofollow" target="_blank">
              {linkChildren}
            </a>
          ),
        }}
      >
        {children}
      </Markdown>
    </div>
  );
}
