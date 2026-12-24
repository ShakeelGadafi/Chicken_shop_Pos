import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { App } from '@/App';
import { AuthProvider } from '@/auth/AuthContext';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Ask again only when no answer came; a refusal will not change by repeating it.
      retry: (count, error) => !error.response && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
        <Toaster position="bottom-left" offset={{ left: 88, bottom: 48 }} richColors duration={5000} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
