import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/utils';

const list = (key, path) => () => useQuery({ queryKey: [key], queryFn: async () => (await api.get(path)).data });

export const useItems = list('items', '/items');
export const useCategories = list('categories', '/categories');
export const useCustomers = list('customers', '/customers');
export const useSuppliers = list('suppliers', '/suppliers');
export const useSettings = list('settings', '/settings');
export const useBatches = list('batches', '/stock/batches');
export const useWastage = list('wastage', '/stock/wastage');
/** Of one item, or of all when there is no id. */
export const useMovements = (itemId) =>
  useQuery({ queryKey: ['movements', itemId ?? 'all'], queryFn: async () => (await api.get('/stock/movements', { params: { itemId } })).data });
export const useOrders = list('orders', '/purchase-orders');
export const useDeliveries = list('deliveries', '/deliveries');
export const useSupplierBills = list('supplier-bills', '/supplier-bills');
export const useSupplierPayments = list('supplier-payments', '/supplier-payments');
export const useCustomerPayments = list('customer-payments', '/customer-payments');
export const useCheques = list('cheques', '/cheques');
/** Customers' cheques that are with us and can be given to a supplier. */
export const usePartyCheques = list('party-cheques', '/supplier-payments/party-cheques');
export const useOpeningBalances = list('opening-balances', '/opening-balances');
export const useReconcile = list('reconcile', '/reconcile');
export const useCashMoves = list('cash-moves', '/cash-moves');
export const useDayEnd = list('day-end', '/day/end');
export const useDays = list('days', '/days');
export const useStaff = list('staff', '/users');
export const useBackup = list('backup', '/backup');
export const useReport = (from, to) =>
  useQuery({ queryKey: ['report', from, to], queryFn: async () => (await api.get('/reports', { params: { from, to } })).data });
export const useSummary = (from, to) =>
  useQuery({ queryKey: ['report-summary', from, to], queryFn: async () => (await api.get('/reports/summary', { params: { from, to } })).data });
export const useMoneyCalendar = (from, to) =>
  useQuery({ queryKey: ['money-calendar', from, to], queryFn: async () => (await api.get('/money-calendar', { params: { from, to } })).data, placeholderData: keepPreviousData });
export const useStatement = (customerId) =>
  useQuery({ queryKey: ['statement', customerId], queryFn: async () => (await api.get(`/customers/${customerId}/statement`)).data });

export const useHome = list('home', '/home');
/** Also asked again after every save on a stock, buying or credit screen. */
export const useNotifications = () =>
  useQuery({ queryKey: ['notifications'], queryFn: async () => (await api.get('/notifications')).data, refetchInterval: 5 * 60_000 });

const useRefresh = (keys) => {
  const queryClient = useQueryClient();
  return () => Promise.all([...keys, 'notifications'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
};
const STOCK = ['items', 'batches', 'wastage', 'movements'];
/** After stock was changed on a stock screen. */
export const useStockRefresh = () => useRefresh(STOCK);
/** After the chicken was weighed. */
export const useReconcileRefresh = () => useRefresh([...STOCK, 'reconcile']);
/** After an order, a delivery or a supplier payment was saved or cancelled. */
export const useBuyingRefresh = () => useRefresh([...STOCK, 'orders', 'deliveries', 'bill-photo', 'supplier-bills', 'supplier-payments', 'money-calendar', 'cheques', 'party-cheques']);
/** After a payment or an opening balance was saved or cancelled. */
export const useBalancesRefresh = () =>
  useRefresh(['customers', 'customer-payments', 'cheques', 'statement', 'opening-balances', 'deliveries', 'supplier-bills', 'supplier-payments', 'money-calendar', 'party-cheques']);
export const useBills = (view) =>
  useQuery({ queryKey: ['bills', view], queryFn: async () => (await api.get('/bills', { params: { view } })).data });

/** Runs a save once at a time and keeps its error message for the form. */
export const useSave = (action) => {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (...args) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action(...args);
    } catch (err) {
      if (!err.isAxiosError && !err.userMessage) console.error(err);
      setError(err.userMessage ?? errorMessage(err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { save, busy, error, setError };
};

/** For a problem found on the screen, before anything is sent. */
export const problem = (userMessage) => Object.assign(new Error(userMessage), { userMessage });

/** Checks what is typed with a zod schema. `errors` ({ amount: 'Enter the amount.' }) are of the boxes that were wrong at the last save, and follow the typing. `forget` is for a form that is cleared. */
export const useCheck = (schema, values) => {
  const [refused, setRefused] = useState([]);
  const issues = () => schema.safeParse(values).error?.issues ?? [];
  const errors = {};
  // A box that came after the last save, like the cheque number, is not red before it was tried.
  if (refused.length) for (const { path, message } of issues()) if (refused.includes(path.join('.'))) errors[path.join('.')] ??= message;
  const check = () => {
    const wrong = issues();
    setRefused(wrong.map((i) => i.path.join('.')));
    const [first] = wrong;
    // A box of its own has its message under it. A line of a list has no room for one.
    if (first) throw problem(first.path.length === 1 ? 'Check the boxes marked in red.' : first.message);
  };
  return { check, errors, forget: () => setRefused([]) };
};

/** Form values with ready-made props: <Input {...form.text('name')} /> */
export const useForm = (initial) => {
  const [values, setValues] = useState(initial);
  const set = (change) => setValues((old) => ({ ...old, ...change }));
  return {
    values,
    set,
    text: (name) => ({ name, value: values[name], onChange: (event) => set({ [name]: event.target.value }) }),
    tick: (name) => ({ checked: values[name], onChange: (event) => set({ [name]: event.target.checked }) }),
  };
};
