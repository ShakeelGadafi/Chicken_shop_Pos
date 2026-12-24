import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const styles = cva(
  'inline-flex items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-white enabled:hover:bg-primary-dark',
        outline: 'border border-line bg-surface enabled:hover:bg-sunken',
        danger: 'bg-danger text-white enabled:hover:bg-danger-dark',
      },
      size: { sm: 'h-9 px-3 text-[13px]', md: 'h-10 px-4', lg: 'h-12 px-5 text-[15px]' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export const Button = ({ variant, size, className, type = 'button', ...props }) => (
  <button type={type} className={cn(styles({ variant, size }), className)} {...props} />
);
