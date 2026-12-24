import {
  Banknote,
  ChartColumn,
  ClipboardList,
  Drumstick,
  House,
  Lock,
  LogOut,
  Monitor,
  Package,
  ReceiptText,
  Settings,
  ShoppingBag,
  TriangleAlert,
  Truck,
  User,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { NoticeBell } from '@/components/Notices';
import { OwnerPinDialog } from '@/components/OwnerPinDialog';
import { Button } from '@/components/ui/button';
import { canOpen } from '@/lib/permissions';
import { cn, formatDate, formatTime, initials } from '@/lib/utils';

// `tabs` show in the top bar.
const links = [
  { label: 'Home', icon: House, to: '/' },
  { label: 'Billing', icon: Monitor, to: '/billing' },
  {
    label: 'Bills',
    icon: ReceiptText,
    to: '/bills',
    tabs: [
      ['/bills', 'Today'],
      ['/bills/week', 'Last 7 days'],
      ['/bills/held', 'On hold'],
      ['/bills/cancelled', 'Cancelled'],
    ],
  },
  {
    label: 'Items',
    icon: ShoppingBag,
    to: '/items',
    tabs: [
      ['/items', 'Items'],
      ['/items/prices', 'Daily prices'],
      ['/items/categories', 'Categories'],
    ],
  },
  {
    label: 'Stock',
    icon: Package,
    to: '/stock',
    tabs: [
      ['/stock', 'On hand'],
      ['/stock/wastage', 'Wastage'],
      ['/stock/count', 'Count'],
      ['/stock/movements', 'Movements'],
    ],
  },
  {
    label: 'Buying',
    icon: ClipboardList,
    to: '/buying',
    tabs: [
      ['/buying', 'Orders'],
      ['/buying/deliveries', 'Deliveries'],
      ['/buying/new-delivery', 'New delivery'],
    ],
  },
  {
    label: 'Suppliers',
    icon: Truck,
    to: '/suppliers',
    tabs: [
      ['/suppliers', 'All suppliers'],
      ['/suppliers/bills', 'Bills to pay'],
      ['/suppliers/payments', 'Payments'],
    ],
  },
  {
    label: 'Customers',
    icon: User,
    to: '/customers',
    tabs: [
      ['/customers', 'All customers'],
      ['/customers/payments', 'Payments'],
    ],
  },
  {
    label: 'Day end',
    icon: Banknote,
    to: '/day-end',
    tabs: [
      ['/day-end', 'Chicken'],
      ['/day-end/cash', 'Cash in/out'],
      ['/day-end/close', 'Close day'],
      ['/day-end/past', 'Past days'],
    ],
  },
  {
    label: 'Reports',
    icon: ChartColumn,
    to: '/reports',
    tabs: [
      ['/reports', 'Sales'],
      ['/reports/items', 'Items'],
      ['/reports/losses', 'Losses'],
      ['/reports/stock', 'Stock and debts'],
      ['/reports/days', 'Days'],
    ],
  },
];
const settings = {
  label: 'Settings',
  icon: Settings,
  to: '/settings',
  tabs: [
    ['/settings', 'Shop'],
    ['/settings/staff', 'Staff'],
    ['/settings/history', 'History'],
    ['/settings/backup', 'Backup'],
  ],
};

const box = 'flex w-full flex-col items-center gap-1 rounded-md py-2 text-xs transition-colors';

function RailLink({ label, icon: Icon, to }) {
  const inside = (
    <>
      <Icon size={18} strokeWidth={1.75} aria-hidden />
      {label}
    </>
  );
  return (
    <NavLink
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        cn(box, 'focus-visible:outline-white', isActive ? 'bg-primary font-medium text-white' : 'text-white/75 hover:bg-rail-active hover:text-white')
      }
    >
      {inside}
    </NavLink>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="text-right text-[13px] whitespace-nowrap">
      <p className="font-semibold">{formatTime(now)}</p>
      <p className="text-muted">{formatDate(now)}</p>
    </div>
  );
}

export function Shell({ current }) {
  const { user, logout } = useAuth();
  const { day, notClosed } = current;
  const { pathname, state } = useLocation();
  const page = [...links, settings].find((link) => link.to && (link.to === pathname || pathname.startsWith(`${link.to}/`)));
  const allowed = canOpen(user, pathname);
  const mine = links.filter((link) => canOpen(user, link.to));
  // Someone without the Home page starts on the first page they have.
  if (pathname === '/' && !allowed && mine.length) return <Navigate to={mine[0].to} replace />;

  return (
    <div className="flex h-full bg-rail p-1.5 pl-0">
      <nav aria-label="Main" className="flex w-[88px] shrink-0 flex-col gap-0.5 overflow-y-auto px-1.5 py-2">
        <span className="mx-auto mb-3 grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-white">
          <Drumstick size={18} aria-hidden />
        </span>
        {mine.map((link) => (
          <RailLink key={link.label} {...link} />
        ))}
        {user.role === 'OWNER' && (
          <div className="mt-auto pt-2">
            <RailLink {...settings} />
          </div>
        )}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-surface">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
          <h1 className="text-lg font-bold whitespace-nowrap">{page?.label}</h1>
          <nav aria-label={page?.label} className="mr-auto flex h-full gap-1 pl-3">
            {page?.tabs?.filter(([to]) => canOpen(user, to)).map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end
                className={({ isActive }) =>
                  cn('flex items-center border-b-2 px-3 whitespace-nowrap transition-colors', isActive ? 'border-primary font-semibold' : 'border-transparent text-muted hover:text-ink')
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <NoticeBell />
          <span className="hidden size-8 shrink-0 place-items-center rounded-full bg-primary-tint text-xs font-bold text-primary lg:grid">{initials(user.name)}</span>
          <div className="text-[13px] whitespace-nowrap">
            <p className="font-semibold">{user.name}</p>
            <p className="text-muted">{user.role === 'OWNER' ? 'Owner' : 'Staff'}</p>
          </div>
          <Button variant="outline" onClick={logout}>
            <LogOut size={16} aria-hidden />
            Switch user
          </Button>
          <Clock />
        </header>

        {notClosed && (
          <p role="alert" className="flex items-center gap-2 bg-warn-tint px-4 py-2.5 font-medium text-warn">
            <TriangleAlert size={16} aria-hidden />
            {formatDate(day.businessDate)} was not closed. New sales still count in that day until it is closed.
          </p>
        )}

        {/* A notice can open another item on the page that is already showing. */}
        <main key={pathname + (state?.notice ?? '')} className="min-h-0 flex-1 overflow-auto">
          {allowed ? (
            <Outlet context={current} />
          ) : (
            <div className="grid h-full place-content-center justify-items-center gap-2 p-6 text-center">
              <Lock size={24} className="text-muted" aria-hidden />
              <h2 className="text-base font-bold">You can&apos;t open this page</h2>
              <p className="text-muted">Ask the owner if you need it</p>
            </div>
          )}
        </main>

        <footer className="flex h-8 shrink-0 items-center gap-4 border-t border-line px-4 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <span className={cn('size-1.5 rounded-full', day ? 'bg-good' : 'bg-muted')} />
            {day ? `Day open: ${formatDate(day.businessDate)}` : 'No day is open'}
          </span>
          {day && <span>Opened by {day.openedBy}</span>}
        </footer>
      </div>
      <OwnerPinDialog />
    </div>
  );
}
