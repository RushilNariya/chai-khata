import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { KeyRound } from 'lucide-react';
import { apiRequest } from './api/client';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppLayout } from './components/layout/AppLayout';
import { Alert, Button, Card, Spinner } from './components/ui/CommonUI';
import { LoginPage } from './pages/LoginPage';
import { MemberDashboard } from './pages/MemberDashboard';
import {
  ALLOWED_TABS,
  clearPendingNotification,
  persistPendingNotification,
  readPendingNotification,
  resolveNotificationDestination,
} from './utils/notificationNav';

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

function ResetDefaultPinModal({ onClose }) {
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\d{4,6}$/.test(newPin)) {
      setError('New PIN must be 4 to 6 digits.');
      return;
    }
    if (newPin === '1234') {
      setError('Please choose a new PIN other than 1234.');
      return;
    }
    if (newPin !== confirmPin) {
      setError('New PIN and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/auth/change-pin', {
        method: 'PUT',
        body: JSON.stringify({ currentPin: '1234', newPin }),
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to update PIN');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#142B4A]/35 backdrop-blur-xs">
      <div className="w-full max-w-sm">
        <Card
          className="lg-3d-card !border-[#DCE8F5]"
          title="Reset Your PIN"
          subtitle="You signed in with default PIN 1234. Set a new private PIN."
        >
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && <Alert type="error">{error}</Alert>}
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-1.5">
                New PIN (4–6 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-[#748197] mb-1.5">
                Confirm New PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="lg-input w-full px-3.5 py-2.5 rounded-xl text-sm tracking-[0.35em]"
              />
            </div>
            <div className="flex gap-2 pt-1">
              <Button type="submit" loading={saving} className="flex-1">
                <KeyRound className="w-4 h-4" />
                Save New PIN
              </Button>
              <Button type="button" variant="secondary" onClick={onClose}>
                Later
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}

function AppContent() {
  const { user, loading, isAdmin, showResetPinModal, setShowResetPinModal } = useAuth();
  const [activeTab, setActiveTab] = useState('member');
  const [pendingNotifData, setPendingNotifData] = useState(() => readPendingNotification());
  const tabHistoryRef = useRef([]);
  const lastHandledTapRef = useRef('');

  // Reset to default tab on login only when no pending notification navigation is queued
  useEffect(() => {
    if (user) {
      if (!pendingNotifData && !readPendingNotification()) {
        const defaultTab = user.role === 'admin' ? 'admin' : 'member';
        setActiveTab(defaultTab);
        tabHistoryRef.current = [];
      }
    }
  }, [user?.id, user?.role]);

  // Top-level native notification tap listener (survives cold start, background, and login)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let tapHandle = null;

    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = action?.notification?.data || {};
      const dedupeKey = `${action?.notification?.id || ''}:${data.type || ''}:${data.orderId || data.claimId || data.requestId || ''}`;
      if (dedupeKey && lastHandledTapRef.current === dedupeKey) {
        return;
      }
      lastHandledTapRef.current = dedupeKey;
      persistPendingNotification(data);
      setPendingNotifData(data);
    })
      .then((handle) => {
        tapHandle = handle;
      })
      .catch(() => {});

    return () => {
      if (tapHandle && typeof tapHandle.remove === 'function') {
        tapHandle.remove();
      }
    };
  }, []);

  // Process pending notification navigation once auth restoration finishes
  useEffect(() => {
    if (loading || !pendingNotifData) return;

    const dest = resolveNotificationDestination(pendingNotifData, isAdmin);

    if (!user) {
      // Wait on LoginPage until user signs in; clear login-only PIN reset notices once shown
      if (dest.isLoginNotice) {
        clearPendingNotification();
        setPendingNotifData(null);
      }
      return;
    }

    clearPendingNotification();
    setPendingNotifData(null);
    setActiveTab(dest.tab);
    tabHistoryRef.current = [];

    // Notify the destination dashboard to refresh & optionally highlight/verify record existence
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('ck:notification-nav', { detail: dest }));
    }, 50);
  }, [loading, user, isAdmin, pendingNotifData]);

  const handleTabChange = useCallback(
    (nextTab) => {
      if (!ALLOWED_TABS.has(nextTab) || nextTab === activeTab) return;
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

  const defaultTab = isAdmin ? 'admin' : 'member';
  const safeTab = ALLOWED_TABS.has(activeTab) ? activeTab : defaultTab;
  const effectiveTab =
    (safeTab === 'admin' || safeTab === 'finance') && !isAdmin
      ? 'member'
      : safeTab;

  return (
    <>
      <AppLayout activeTab={effectiveTab} onTabChange={handleTabChange}>
        <Suspense fallback={<Spinner label="Loading view..." />}>
          {effectiveTab === 'admin' && isAdmin && <AdminDashboard />}
          {effectiveTab === 'finance' && isAdmin && <AdminFinancePage />}
          {effectiveTab === 'member' && <MemberDashboard />}
          {effectiveTab === 'analytics' && <AnalyticsPage />}
          {effectiveTab === 'profile' && <ProfilePage />}
        </Suspense>
      </AppLayout>
      {showResetPinModal && (
        <ResetDefaultPinModal onClose={() => setShowResetPinModal(false)} />
      )}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
