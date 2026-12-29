import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { ReceiptPrinter } from '@/components/Receipt';
import { Shell } from '@/components/Shell';
import { Waiting } from '@/components/Waiting';
import { api } from '@/lib/api';
import { seesReports } from '@/lib/permissions';
import { isWholesale } from '@/lib/till';
import { BackupSettings } from '@/pages/BackupSettings';
import { Billing } from '@/pages/billing/Billing';
import { Bills } from '@/pages/Bills';
import { Deliveries } from '@/pages/buying/Deliveries';
import { NewDelivery } from '@/pages/buying/NewDelivery';
import { Orders } from '@/pages/buying/Orders';
import { Categories } from '@/pages/Categories';
import { Cheques } from '@/pages/Cheques';
import { Customers } from '@/pages/Customers';
import { DailyPrices } from '@/pages/DailyPrices';
import { CashMoves } from '@/pages/day-end/CashMoves';
import { CloseDay } from '@/pages/day-end/CloseDay';
import { PastDays } from '@/pages/day-end/PastDays';
import { WeighChicken } from '@/pages/day-end/WeighChicken';
import { History } from '@/pages/History';
import { Home } from '@/pages/Home';
import { Items } from '@/pages/Items';
import { Login } from '@/pages/Login';
import { OpenDay } from '@/pages/OpenDay';
import { Reports, StockAndDebts } from '@/pages/Reports';
import { ShopSettings } from '@/pages/ShopSettings';
import { Staff } from '@/pages/Staff';
import { Count } from '@/pages/stock/Count';
import { Movements } from '@/pages/stock/Movements';
import { StockOnHand } from '@/pages/stock/StockOnHand';
import { Wastage } from '@/pages/stock/Wastage';
import { MoneyCalendar } from '@/pages/MoneyCalendar';
import { OpeningBalances } from '@/pages/OpeningBalances';
import { Payments } from '@/pages/Payments';
import { PeriodReport } from '@/pages/PeriodReport';
import { SupplierBills } from '@/pages/SupplierBills';
import { Suppliers } from '@/pages/Suppliers';
import { Unlock } from '@/pages/Unlock';

function Shop() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const current = useQuery({ queryKey: ['day'], queryFn: async () => (await api.get('/day/current')).data });
  if (!current.data) return <Waiting error={current.error} onRetry={current.refetch} />;
  // Reports can also be read in the evening, after the day was closed.
  if (!current.data.day && !(seesReports(user) && /^\/reports(\/|$)/.test(pathname))) return <OpenDay {...current.data} />;
  return (
    <Routes>
      <Route element={<Shell current={current.data} />}>
        <Route index element={isWholesale() ? <Navigate to="/billing" replace /> : <Home />} />
        <Route path="billing" element={<Billing />} />
        <Route path="bills" element={<Bills view="today" />} />
        <Route path="bills/week" element={<Bills view="week" />} />
        <Route path="bills/held" element={<Bills view="held" />} />
        <Route path="bills/cancelled" element={<Bills view="cancelled" />} />
        <Route path="items" element={<Items />} />
        <Route path="items/prices" element={<DailyPrices />} />
        <Route path="items/categories" element={<Categories />} />
        <Route path="stock" element={<StockOnHand />} />
        <Route path="stock/wastage" element={<Wastage />} />
        <Route path="stock/count" element={<Count />} />
        <Route path="stock/movements" element={<Movements />} />
        <Route path="buying" element={<NewDelivery />} />
        <Route path="buying/deliveries" element={<Deliveries />} />
        <Route path="buying/orders" element={<Orders />} />
        <Route path="suppliers" element={<Suppliers />} />
        <Route path="suppliers/bills" element={<SupplierBills />} />
        <Route path="suppliers/calendar" element={<MoneyCalendar />} />
        <Route path="suppliers/payments" element={<Payments kind="supplier" />} />
        <Route path="suppliers/opening" element={<OpeningBalances type="supplier" />} />
        <Route path="customers/payments" element={<Payments kind="customer" />} />
        <Route path="customers/cheques" element={<Cheques />} />
        <Route path="customers/opening" element={<OpeningBalances type="customer" />} />
        <Route path="customers" element={<Customers />} />
        <Route path="day-end" element={isWholesale() ? <Navigate to="/day-end/close" replace /> : <WeighChicken />} />
        <Route path="day-end/cash" element={<CashMoves />} />
        <Route path="day-end/close" element={<CloseDay />} />
        <Route path="day-end/past" element={<PastDays />} />
        <Route path="reports" element={<Reports view="sales" />} />
        <Route path="reports/day" element={<PeriodReport key="day" />} />
        <Route path="reports/month" element={<PeriodReport key="month" monthly />} />
        <Route path="reports/items" element={<Reports view="items" />} />
        <Route path="reports/losses" element={<Reports view="losses" />} />
        <Route path="reports/stock" element={<StockAndDebts />} />
        <Route path="reports/days" element={<PastDays />} />
        <Route path="settings" element={<ShopSettings />} />
        <Route path="settings/staff" element={<Staff />} />
        <Route path="settings/history" element={<History />} />
        <Route path="settings/backup" element={<BackupSettings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  const { user, status, deviceLocked, retry } = useAuth();
  // Wholesale has its own colours, see index.css.
  useEffect(() => {
    document.documentElement.classList.toggle('wholesale', isWholesale());
  });
  if (deviceLocked) return <Unlock />;
  if (status === 'loading') return <Waiting />;
  if (status === 'offline') return <Waiting error={{}} onRetry={retry} />;
  if (!user) return <Login />;
  // Outside Shop, so the day report still prints while the day is being closed.
  return (
    <>
      <Shop key={user.id} />
      <ReceiptPrinter />
    </>
  );
}
