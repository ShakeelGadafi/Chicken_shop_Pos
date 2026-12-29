import { Search } from 'lucide-react';
import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export const Field = ({ label, hint, className, children }) => (
  <label className={cn('block space-y-1.5', className)}>
    <span className="text-[13px] font-medium">{label}</span>
    {children}
    {hint && <span className="block text-xs text-muted">{hint}</span>}
  </label>
);

export const NumberInput = ({ className, ...props }) => (
  <Input inputMode="decimal" autoComplete="off" onFocus={(e) => e.target.select()} className={cn('text-right tabular-nums', className)} {...props} />
);

export const Select = ({ className, ...props }) => (
  <select className={cn('h-11 w-full rounded-md border border-line bg-surface px-2.5 focus-visible:outline-offset-0', className)} {...props} />
);

export const Checkbox = ({ label, hint, className, ...props }) => (
  <label className={cn('flex items-start gap-2.5', props.disabled && 'text-muted', className)}>
    <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" {...props} />
    <span>
      <span className="block leading-5">{label}</span>
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </span>
  </label>
);

/** A few choices side by side, one of them on. */
export const Segmented = ({ label, options, value, onChange, disabled }) => {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="flex rounded-md bg-sunken p-1 disabled:opacity-60">
      <legend className="sr-only">{label}</legend>
      {options.map(([key, text]) => (
        <label
          key={key}
          className="flex h-9 flex-1 cursor-pointer items-center justify-center rounded px-1 text-[13px] font-medium whitespace-nowrap text-muted has-checked:bg-surface has-checked:font-semibold has-checked:text-ink has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-primary"
        >
          <input type="radio" name={name} className="sr-only" checked={value === key} onChange={() => onChange(key)} />
          {text}
        </label>
      ))}
    </fieldset>
  );
};

export const SearchBox = ({ className, label, ...props }) => (
  <div className={cn('relative', className)}>
    <Search size={16} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
    <Input type="search" aria-label={label} placeholder={label} autoComplete="off" className="h-10 pl-9" {...props} />
  </div>
);

/** Filter buttons with counts: [[key, label, count]] */
export const Chips = ({ options, value, onChange }) => (
  <div className="flex flex-wrap gap-2">
    {options.map(([key, label, count]) => (
      <button
        key={key}
        type="button"
        aria-pressed={value === key}
        onClick={() => onChange(key)}
        className={cn(
          'h-9 rounded-full border px-3.5 text-[13px]',
          value === key ? 'border-primary bg-primary-tint font-semibold text-primary' : 'border-line hover:bg-sunken',
        )}
      >
        {label} <span className="ml-1 font-semibold tabular-nums">{count}</span>
      </button>
    ))}
  </div>
);
