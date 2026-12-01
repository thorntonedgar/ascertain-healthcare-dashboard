import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

import { AppLayout } from './components/AppLayout';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const PatientsPage = lazy(() => import('./pages/PatientsPage'));
const PatientDetailPage = lazy(() => import('./pages/PatientDetailPage'));
const PatientFormPage = lazy(() => import('./pages/PatientFormPage'));
const AgentsPage = lazy(() => import('./pages/AgentsPage'));
const ModelComparePage = lazy(() => import('./pages/ModelComparePage'));
const ArchitecturePage = lazy(() => import('./pages/ArchitecturePage'));
const HowIBuiltThisPage = lazy(() => import('./pages/HowIBuiltThisPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

function RouteFallback() {
  return (
    <output className="block space-y-4 py-6" aria-busy="true" aria-label="Loading view">
      <div className="h-7 w-48 animate-pulse rounded bg-[var(--surface-subtle)]" />
      <div className="h-64 animate-pulse rounded-xl bg-[var(--surface-subtle)]" />
    </output>
  );
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="patients" element={<PatientsPage />} />
          <Route path="patients/new" element={<PatientFormPage />} />
          <Route path="patients/:id" element={<PatientDetailPage />} />
          <Route path="patients/:id/edit" element={<PatientFormPage />} />
          <Route path="agents" element={<AgentsPage />} />
          <Route path="compare" element={<ModelComparePage />} />
          <Route path="architecture" element={<ArchitecturePage />} />
          <Route path="how-i-built-this" element={<HowIBuiltThisPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

const defaultQueryClient = createQueryClient();

export default function App() {
  return (
    <QueryClientProvider client={defaultQueryClient}>
      <ThemeProvider>
        <ToastProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
