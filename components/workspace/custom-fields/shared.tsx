'use client';

import { cloneElement, isValidElement, useId } from 'react';

import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { humanize } from '@/lib/format';
import type { FindingCustomFields } from '@/lib/validation/custom-fields';

export interface RendererProps {
  value: FindingCustomFields;
  onChange: (next: FindingCustomFields) => void;
}

/**
 * Associates the label with its control programmatically.
 *
 * The previous version rendered a bare <Label> with no `htmlFor`, which left every
 * type-specific attribute control unnamed to a screen reader — axe reported it as
 * `label` and `select-name` violations. Cloning the child with a generated id fixes all
 * twelve attribute forms from one place.
 */
export function Field({
  label,
  hint,
  group = false,
  children,
}: {
  label: string;
  hint?: string;
  /** Set for a set of inputs (checkbox groups) rather than a single control. */
  group?: boolean;
  children: React.ReactNode;
}) {
  const generatedId = useId();
  const labelId = `${generatedId}-label`;

  const child = isValidElement(children)
    ? cloneElement(
        children as React.ReactElement<Record<string, unknown>>,
        group ? { 'aria-labelledby': labelId } : { id: generatedId },
      )
    : children;

  return (
    <div className="space-y-1.5">
      {group ? (
        <span id={labelId} className="block text-xs font-medium">
          {label}
        </span>
      ) : (
        <Label className="text-xs" htmlFor={generatedId}>
          {label}
        </Label>
      )}
      {child}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Checkbox group over a string-literal union; `T` is inferred from `options` and `value`. */
export function MultiCheck<T extends string>({
  value,
  options,
  onChange,
  'aria-labelledby': ariaLabelledBy,
}: {
  value: readonly T[];
  options: readonly T[];
  onChange: (next: T[]) => void;
  'aria-labelledby'?: string;
}) {
  return (
    <div role="group" aria-labelledby={ariaLabelledBy} className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const checked = value.includes(option);
        return (
          <label
            key={option}
            className={`cursor-pointer rounded border px-2 py-1 text-[11px] ${
              checked ? 'border-primary bg-accent' : 'border-input text-muted-foreground'
            }`}
          >
            <input
              type="checkbox"
              className="mr-1.5 size-3"
              checked={checked}
              onChange={() =>
                onChange(
                  checked ? value.filter((item) => item !== option) : [...value, option],
                )
              }
            />
            {humanize(option)}
          </label>
        );
      })}
    </div>
  );
}

export function LinesInput({
  id,
  value,
  onChange,
  placeholder,
}: {
  id?: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  return (
    <Textarea
      id={id}
      rows={3}
      className="font-mono text-xs"
      placeholder={placeholder}
      value={value.join('\n')}
      onChange={(event) =>
        onChange(
          event.target.value
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean),
        )
      }
    />
  );
}
