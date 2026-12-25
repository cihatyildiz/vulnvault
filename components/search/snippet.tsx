import { splitHighlights } from '@/lib/services/search';

/**
 * Renders a `ts_headline` snippet as text nodes with the matched runs marked.
 *
 * The snippet comes from a finding body, which routinely contains live XSS payloads, so
 * it is never treated as markup — React escapes each run and the highlight is a real
 * element rather than an injected tag.
 */
export function Snippet({ snippet, className }: { snippet: string; className?: string }) {
  if (!snippet.trim()) return null;
  return (
    <p className={className}>
      {splitHighlights(snippet).map((run, index) =>
        run.match ? (
          <mark key={index} className="rounded bg-amber-200/70 px-0.5 text-foreground">
            {run.text}
          </mark>
        ) : (
          <span key={index}>{run.text}</span>
        ),
      )}
    </p>
  );
}
