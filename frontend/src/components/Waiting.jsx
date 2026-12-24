import { LoginCard } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/utils';

/** Shown until the first answer from the backend, or when none comes. */
export const Waiting = ({ error, onRetry }) => (
  <LoginCard title="Chicken Shop POS" subtitle={error ? 'Not connected' : 'Connecting. This can take a minute after a quiet time.'}>
    {error && (
      <div className="space-y-4">
        <p role="alert">{errorMessage(error)}</p>
        <Button size="lg" className="w-full" onClick={() => onRetry()}>
          Try again
        </Button>
      </div>
    )}
  </LoginCard>
);
