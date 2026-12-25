import * as React from 'react';

import { humanize } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * A plain `<select>` styled to sit beside `Input`. Used instead of the Base UI Select
 * wherever the options are a short fixed enum: it is keyboard- and screen-reader-native
 * with nothing to get wrong, and the workspace has a lot of them.
 */
export function NativeSelect({ className, ...props }: React.ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm',
        className,
      )}
      {...props}
    />
  );
}

interface EnumSelectProps<T extends string>
  extends Omit<React.ComponentProps<'select'>, 'value' | 'onChange' | 'children'> {
  value: T;
  options: readonly T[];
  onChange: (next: T) => void;
  /** How an option reads on screen. Defaults to `ACCEPTED_RISK` → `accepted risk`. */
  format?: (option: T) => string;
}

/**
 * A select over a string-literal union. `T` is inferred from `options` *and* `value`, so
 * an option that is not a member of the field's type is a compile error — which is what
 * lets every caller drop the `next as 'A' | 'B'` cast it used to need.
 */
export function EnumSelect<T extends string>({
  value,
  options,
  onChange,
  format = humanize,
  ...props
}: EnumSelectProps<T>) {
  return (
    <NativeSelect
      value={value}
      // The browser can only report a value that was rendered as an <option>, and every
      // option came from `options: readonly T[]`, so this is the one place the narrowing
      // is asserted rather than proven.
      onChange={(event) => onChange(event.target.value as T)}
      {...props}
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {format(option)}
        </option>
      ))}
    </NativeSelect>
  );
}
