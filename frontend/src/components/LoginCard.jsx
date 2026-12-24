import { useQuery } from '@tanstack/react-query';
import { ShopScale } from '@/components/ShopScale';
import { formatDate } from '@/lib/utils';

/** The shop counter beside a short form, shared by the screens before the shop is open. */
export const LoginCard = ({ title, subtitle, children }) => {
  // Only reads what the login page already asked for: before that there may be no permission to ask.
  const shop = useQuery({ queryKey: ['login-tiles'], enabled: false }).data?.shopName ?? 'Chicken Shop POS';
  return (
    <div className="flex h-full bg-surface">
      <section className="hidden min-w-0 flex-[1.2] flex-col overflow-hidden bg-primary text-white lg:flex">
        <div className="p-12 pb-0">
          <p className="max-w-[16ch] text-[clamp(32px,3.4vw,56px)] leading-[1.06] font-semibold tracking-[-0.02em] text-balance">{shop}</p>
          <p className="mt-4 text-lg text-white/80">{formatDate(new Date())}</p>
        </div>
        <ShopScale className="mt-auto min-h-0 w-full flex-1" />
      </section>
      <main className="flex min-w-0 flex-1 overflow-y-auto p-6">
        <div className="m-auto w-full max-w-[440px]">
          <p className="mb-8 font-semibold text-primary lg:hidden">{shop}</p>
          <header className="mb-6">
            <h1 className="text-[28px] leading-tight font-semibold">{title}</h1>
            <p className="mt-1 text-muted">{subtitle}</p>
          </header>
          {children}
        </div>
      </main>
    </div>
  );
};

export const FormError = ({ children }) => (
  <p role="alert" className="min-h-5 text-[13px] font-medium text-danger">
    {children}
  </p>
);
