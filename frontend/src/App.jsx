import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppLayout } from './components/layout/AppLayout';
import { Spinner } from './components/ui/CommonUI';
import { LoginPage } from './pages/LoginPage';
import { MemberDashboard } from './pages/MemberDashboard';

const AdminDashboard = lazy(() =>
  import('./pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const AdminFinancePage = lazy(() =>
  import('./pages/AdminFinancePage').then((m) => ({ default: m.AdminFinancePage }))
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
);

function AppContent() {
  const { user, loading, isAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState('member');
  const tabHistoryRef = useRef([]);

  useEffect(() => {
    if (user) {
      const defaultTab = user.role === 'admin' ? 'admin' : 'member';
      setActiveTab(defaultTab);
      tabHistoryRef.current = [];
    }
  }, [user?.id, user?.role]);

  const handleTabChange = useCallback(
    (nextTab) => {
      if (nextTab === activeTab) return;
      tabHistoryRef.current.push(activeTab);
      setActiveTab(nextTab);
    },
    [activeTab]
  );

  // Android hardware back-button support via @capacitor/app
  useEffect(() => {
    let listenerHandle = null;
    CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (tabHistoryRef.current.length > 0) {
        const prevTab = tabHistoryRef.current.pop();
        setActiveTab(prevTab);
        return;
      }
      const rootTab = isAdmin ? 'admin' : 'member';
      if (user && activeTab !== rootTab) {
        setActiveTab(rootTab);
        return;
      }
      if (canGoBack) {
        window.history.back();
      } else {
        CapacitorApp.exitApp();
      }
    })
      .then((handle) => {
        listenerHandle = handle;
      })
      .catch(() => {
        // Ignore on web browsers where Capacitor native bridge is unavailable
      });

    return () => {
      if (listenerHandle && typeof listenerHandle.remove === 'function') {
        listenerHandle.remove();
      }
    };
  }, [activeTab, isAdmin, user]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F8FC]">
        <Spinner label="Restoring your Chai Khata session..." />
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const effectiveTab =
    (activeTab === 'admin' || activeTab === 'finance') && !isAdmin
      ? 'member'
      : activeTab;

  return (
    <AppLayout activeTab={effectiveTab} onTabChange={handleTabChange}>
      <Suspense fallback={<Spinner label="Loading view..." />}>
        {effectiveTab === 'admin' && isAdmin && <AdminDashboard />}
        {effectiveTab === 'finance' && isAdmin && <AdminFinancePage />}
        {effectiveTab === 'member' && <MemberDashboard />}
        {effectiveTab === 'analytics' && <AnalyticsPage />}
        {effectiveTab === 'profile' && <ProfilePage />}
      </Suspense>
    </AppLayout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
