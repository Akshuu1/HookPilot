import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/auth.store.js';
import { authApi } from './api/auth.api.js';
import { AppLayout } from './components/layout/AppLayout.js';
import { LoginPage } from './pages/LoginPage.js';
import { OAuthCallbackPage } from './pages/OAuthCallbackPage.js';
import { LoadingSpinner } from './components/common/LoadingSpinner.js';

const EndpointsPage = lazy(() =>
  import('./pages/EndpointsPage.js').then((m) => ({ default: m.EndpointsPage })),
);
const EventInspectorPage = lazy(() =>
  import('./pages/EventInspectorPage.js').then((m) => ({ default: m.EventInspectorPage })),
);
const AlertsPage = lazy(() =>
  import('./pages/AlertsPage.js').then((m) => ({ default: m.AlertsPage })),
);
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage.js').then((m) => ({ default: m.AnalyticsPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage.js').then((m) => ({ default: m.SettingsPage })),
);

function ProtectedRoute({ children }: { children: JSX.Element }) {
  const { isAuthenticated, isLoading } = useAuthStore();

  if (isLoading) {
    return <LoadingSpinner fullScreen message="Restoring session..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return children;
}

export function App() {
  const { setAuth, clearAuth, setLoading } = useAuthStore();

  // Check existing session via refresh / auth/me on initial app load
  useEffect(() => {
    let isMounted = true;

    async function checkSession() {
      try {
        const refreshRes = await authApi.refresh();
        if (refreshRes.accessToken) {
          useAuthStore.getState().setAccessToken(refreshRes.accessToken);
          const meRes = await authApi.getMe();
          if (isMounted) {
            setAuth(meRes.user, refreshRes.accessToken);
          }
        } else {
          if (isMounted) clearAuth();
        }
      } catch {
        if (isMounted) clearAuth();
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    checkSession();

    return () => {
      isMounted = false;
    };
  }, [setAuth, clearAuth, setLoading]);

  return (
    <BrowserRouter>
      <Suspense fallback={<LoadingSpinner fullScreen />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<LoginPage />} />
          <Route path="/auth/callback" element={<OAuthCallbackPage />} />

          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<Navigate to="/endpoints" replace />} />
            <Route path="/endpoints" element={<EndpointsPage />} />
            <Route path="/events" element={<EventInspectorPage />} />
            <Route path="/alerts" element={<AlertsPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/endpoints" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
