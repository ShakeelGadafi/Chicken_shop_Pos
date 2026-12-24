import { useQueryClient } from '@tanstack/react-query';
import { createContext, use, useCallback, useEffect, useState } from 'react';
import * as api from '@/lib/api';

const AuthContext = createContext(null);
export const useAuth = () => use(AuthContext);

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(null);
  const [deviceLocked, setDeviceLocked] = useState(false);
  const [status, setStatus] = useState('loading'); // loading | ready | offline

  const signedOut = useCallback(() => {
    setUser(null);
    queryClient.clear(); // the next person must not see this person's data
  }, [queryClient]);

  // A reload keeps the login: swap the saved token for a fresh one.
  const restore = useCallback(async () => {
    setStatus('loading');
    try {
      if (api.hasSession()) setUser(await api.refresh());
    } catch (error) {
      // No answer says nothing about the login, so keep it and offer to try again.
      if (!error.response || error.response.status >= 500) return setStatus('offline');
    }
    setStatus('ready');
  }, []);

  useEffect(() => {
    api.connect({
      onSignedOut: signedOut,
      onDeviceLocked: () => {
        signedOut();
        setDeviceLocked(true);
      },
    });
    restore();
  }, [restore, signedOut]);

  const value = {
    user,
    status,
    deviceLocked,
    retry: restore,
    unlock: async (password) => {
      await api.unlockDevice(password);
      setDeviceLocked(false);
    },
    login: async (userId, pin) => {
      const loggedIn = await api.login(userId, pin);
      setUser(loggedIn);
      return loggedIn;
    },
    logout: async () => {
      await api.logout();
      signedOut();
    },
  };
  return <AuthContext value={value}>{children}</AuthContext>;
}
