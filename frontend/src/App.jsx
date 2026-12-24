import { useQuery } from '@tanstack/react-query';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Shell } from '@/components/Shell';
import { Waiting } from '@/components/Waiting';
import { api } from '@/lib/api';
import { ActivityLog } from '@/pages/ActivityLog';
import { Home } from '@/pages/Home';
import { Login } from '@/pages/Login';
import { OpenDay } from '@/pages/OpenDay';
import { Unlock } from '@/pages/Unlock';

function Shop() {
  const current = useQuery({ queryKey: ['day'], queryFn: async () => (await api.get('/day/current')).data });
  if (!current.data) return <Waiting error={current.error} onRetry={current.refetch} />;
  if (!current.data.day) return <OpenDay suggestedOpeningCash={current.data.suggestedOpeningCash} />;
  return (
    <Routes>
      <Route element={<Shell current={current.data} />}>
        <Route index element={<Home />} />
        <Route path="settings/activity" element={<ActivityLog />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  const { user, status, deviceLocked, retry } = useAuth();
  if (deviceLocked) return <Unlock />;
  if (status === 'loading') return <Waiting />;
  if (status === 'offline') return <Waiting error={{}} onRetry={retry} />;
  return user ? <Shop key={user.id} /> : <Login />;
}
