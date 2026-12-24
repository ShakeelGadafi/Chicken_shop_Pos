import { Drumstick } from 'lucide-react';

/** The white card on the dark page, shared by the screens before the shop is open. */
export const LoginCard = ({ title, subtitle, children }) => (
  <main className="flex min-h-full items-center justify-center bg-rail p-6">
    <div className="w-full max-w-[460px] rounded-xl bg-surface p-7">
      <header className="mb-6 flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-lg bg-primary text-white">
          <Drumstick size={22} aria-hidden />
        </span>
        <div>
          <h1 className="text-lg leading-tight font-bold">{title}</h1>
          <p className="text-[13px] text-muted">{subtitle}</p>
        </div>
      </header>
      {children}
    </div>
  </main>
);

export const FormError = ({ children }) => (
  <p role="alert" className="min-h-5 text-[13px] font-medium text-danger">
    {children}
  </p>
);
