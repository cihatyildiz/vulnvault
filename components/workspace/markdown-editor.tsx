'use client';

import { useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import '@uiw/react-md-editor/markdown-editor.css';

/**
 * Markdown is the single source of truth for every rich-text field, so the editor is a
 * plain Markdown editor rather than a WYSIWYG — the `.md` export has to be lossless.
 *
 * Loaded client-side only: the editor touches `window` during initialisation.
 */
const MDEditor = dynamic(() => import('@uiw/react-md-editor'), {
  ssr: false,
  loading: () => <EditorSkeleton />,
});

/**
 * Stands in for the editor while its chunk loads. The previous placeholder was the bare
 * string "Loading editor…", which put a loading message on the app's primary work
 * surface; this at least holds the layout and reads as intentional.
 */
function EditorSkeleton() {
  return (
    <div
      className="animate-pulse rounded-md border"
      aria-label="Loading editor"
      role="status"
    >
      <div className="flex gap-2 border-b bg-muted/50 p-2">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className="size-5 rounded bg-muted" />
        ))}
      </div>
      <div className="space-y-2 p-3">
        <div className="h-3 w-3/4 rounded bg-muted" />
        <div className="h-3 w-full rounded bg-muted" />
        <div className="h-3 w-5/6 rounded bg-muted" />
        <div className="h-3 w-2/3 rounded bg-muted" />
      </div>
    </div>
  );
}

export function MarkdownEditor({
  value,
  onChange,
  height = 320,
  placeholder,
}: {
  value: string;
  onChange: (next: string) => void;
  height?: number;
  placeholder?: string;
}) {
  const wrapper = useRef<HTMLDivElement>(null);

  /**
   * Workaround for a third-party accessibility defect: @uiw/react-md-editor renders its
   * toolbar icons as `<svg role="img">` with no accessible name, which axe reports as
   * `svg-img-alt` (9 violations). The surrounding buttons already carry their own names,
   * so the icons are decorative — hiding them from the accessibility tree is the correct
   * fix and cannot be done through the library's props.
   */
  useEffect(() => {
    const root = wrapper.current;
    if (!root) return;

    const hideDecorativeIcons = () => {
      for (const svg of root.querySelectorAll('svg[role="img"]')) {
        if (svg.querySelector('title')) continue;
        svg.setAttribute('aria-hidden', 'true');
        svg.removeAttribute('role');
      }
    };

    hideDecorativeIcons();
    // The toolbar mounts asynchronously with the dynamic import, so watch for it.
    const observer = new MutationObserver(hideDecorativeIcons);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return (
    <div data-color-mode="light" className="rounded-md border" ref={wrapper}>
      <MDEditor
        value={value}
        onChange={(next) => onChange(next ?? '')}
        height={height}
        preview="edit"
        textareaProps={{ placeholder }}
        // The built-in preview renders with its own pipeline; the app's sanitized
        // renderer (components/markdown-view.tsx) is used everywhere content is
        // displayed outside the editor.
        previewOptions={{ skipHtml: true }}
      />
    </div>
  );
}
