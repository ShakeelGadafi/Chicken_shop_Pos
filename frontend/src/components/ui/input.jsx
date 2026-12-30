import { cn } from '@/lib/utils';

export const Input = ({ className, ...props }) => (
  <input
    className={cn('h-11 w-full rounded-md border border-line bg-surface px-3 focus-visible:outline-offset-0 aria-invalid:border-danger group-data-invalid/field:border-danger', className)}
    {...props}
  />
);
