import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import {
  BarChart3,
  Bell,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  UserCircle,
  X,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { formatTimeIST } from '../../utils/date';
import { Badge } from '../ui/CommonUI';

export function AppLayout({ activeTab, onTabChange, children }) {
  const { user, isAdmin, logout } = useAuth();
  const [events, setEvents] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [bellOpen, setBellOpen] = useState(false);
  const [toastEvent, setToastEvent] = useState(null);
  const [notifPerm, setNotifPerm] = useState(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const syncVersionRef = useRef(null);
  const seenIdsRef = useRef(new Set());
  const initializedRef = useRef(false);
  const toastTimerRef = useRef(null);
  const onTabChangeRef = useRef(onTabChange);
  onTabChangeRef.current = onTabChange;

  const loadNotifications = useCallback(async () => {
    try {
      const res = await apiRequest('/sync/notifications');
      if (res.syncVersion !== undefined) {
        syncVersionRef.current = res.syncVersion;
      }
      const list = res.events || [];
      setEvents(list);

      if (!initializedRef.current) {
        for (const ev of list) seenIdsRef.current.add(ev.id);
        initializedRef.current = true;
        return;
      }

      const fresh = list.filter((ev) => !seenIdsRef.current.has(ev.id));
      if (fresh.length > 0) {
        for (const ev of fresh) seenIdsRef.current.add(ev.id);
        setUnreadCount((c) => c + fresh.length);
        const latest = fresh[0];
        setToastEvent(latest);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setToastEvent(null), 5000);

        if (Capacitor.isNativePlatform()) {
          if (!document.hidden) {
            try {
              await LocalNotifications.schedule({
                notifications: fresh.map((ev, idx) => ({
                  id: (Date.now() % 100000000) + idx,
                  title: `Chai Khata · ${ev.title}`,
                  body: ev.body,
                  channelId: 'chai_khata_alerts',
                  smallIcon: 'ic_launcher',
                })),
              });
            } catch {
              // Ignore native notification errors
            }
          }
        } else if (
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          try {
            new Notification(`Chai Khata · ${latest.title}`, {
              body: latest.body,
              icon: '/chai-icon.png',
            });
          } catch {
            // Ignore notification errors on restricted WebViews
          }
        }
      }
    } catch {
      // Ignore transient polling errors
    }
  }, []);

  useEffect(() => {
    const isNative = Capacitor.isNativePlatform();
    const pushListeners = [];

    if (isNative && user?.id) {
      const setupPush = async () => {
        try {
          await PushNotifications.createChannel({
            id: 'chai_khata_alerts',
            name: 'Chai Khata Alerts',
            description: 'Orders, approvals, payments, and PIN reset alerts',
            importance: 5,
            visibility: 1,
            sound: 'default',
            vibration: true,
          }).catch(() => {});

          let perm = await PushNotifications.checkPermissions();
          if (perm.receive !== 'granted' && perm.receive !== 'denied') {
            perm = await PushNotifications.requestPermissions();
          }
          if (perm.receive !== 'granted') {
            console.warn('[FCM] Notification permission not granted:', perm.receive);
            return;
          }

          const regListener = await PushNotifications.addListener('registration', async (token) => {
            try {
              console.log('[FCM] Token received:', token.value.slice(0, 12) + '...');
              localStorage.setItem('ck_fcm_token', token.value);
              await apiRequest('/sync/push-token', {
                method: 'POST',
                body: JSON.stringify({
                  token: token.value,
                  platform: Capacitor.getPlatform(),
                }),
              });
            } catch (err) {
              console.error('[FCM] Failed to register token with backend:', err?.message || err);
            }
          });
          pushListeners.push(regListener);

          const errListener = await PushNotifications.addListener('registrationError', (err) => {
            console.error('[FCM] Registration error:', JSON.stringify(err));
          });
          pushListeners.push(errListener);

          const fgListener = await PushNotifications.addListener(
            'pushNotificationReceived',
            (notif) => {
              console.log('[FCM] Foreground notification received:', notif?.title);
              setToastEvent({
                id: `fcm-${Date.now()}`,
                title: notif.title || 'Chai Khata',
                body: notif.body || '',
                createdAt: new Date().toISOString(),
              });
              if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
              toastTimerRef.current = setTimeout(() => setToastEvent(null), 5000);
              loadNotifications();
            }
          );
          pushListeners.push(fgListener);

          const tapListener = await PushNotifications.addListener(
            'pushNotificationActionPerformed',
            (action) => {
              const route = action?.notification?.data?.route || '';
              if (route.includes('khata') && onTabChangeRef.current) {
                onTabChangeRef.current('khata');
              } else if (onTabChangeRef.current) {
                onTabChangeRef.current('dashboard');
              }
              loadNotifications();
            }
          );
          pushListeners.push(tapListener);

          await PushNotifications.register();
        } catch (err) {
          console.error('[FCM] setupPush error:', err?.message || err);
        }
      };

      setupPush();
    }

    seenIdsRef.current = new Set();
    initializedRef.current = false;
    syncVersionRef.current = null;
    loadNotifications();

    const interval = setInterval(async () => {
      if (!isNative && document.hidden) return;
      try {
        const sync = await apiRequest('/sync/version');
        if (sync.syncVersion !== syncVersionRef.current) {
          await loadNotifications();
        }
      } catch {
        // Ignore transient errors
      }
    }, 5000);

    return () => {
      clearInterval(interval);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      for (const l of pushListeners) {
        try {
          l.remove();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [user?.id, loadNotifications]);

  const requestBrowserNotif = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const perm = await Notification.requestPermission();
      setNotifPerm(perm);
    } catch {
      // Ignore
    }
  };

  const navItems = [
    ...(isAdmin
      ? [
          {
            id: 'admin',
            label: 'Admin Orders',
            shortLabel: 'Orders',
            icon: ShieldCheck,
          },
          {
            id: 'finance',
            label: 'Balances & Pay',
            shortLabel: 'Balances',
            icon: IndianRupee,
          },
        ]
      : []),
    {
      id: 'member',
      label: 'My Orders',
      shortLabel: 'Order',
      icon: LayoutDashboard,
    },
    {
      id: 'analytics',
      label: 'Data Analytics',
      shortLabel: 'Analytics',
      icon: BarChart3,
    },
    {
      id: 'profile',
      label: 'Profile & PIN',
      shortLabel: 'Profile',
      icon: UserCircle,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-[#17263B] overflow-x-hidden">
      <header className="sticky top-0 z-30 lg-glass border-b border-[#E4EAF2] pt-[env(safe-area-inset-top)]">
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 h-15 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <img
              src="/chai-icon.png"
              alt="Chai Khata"
              className="w-9 h-9 rounded-full object-cover border border-[#E4EAF2] shadow-xs shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-[#142B4A] leading-none truncate">
                Chai Khata
              </h1>
              <p className="text-[11px] text-[#748197] mt-0.5 truncate">
                PG Tea &amp; Snacks Khata
              </p>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-[#F5F8FC] border border-[#E4EAF2]">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    active
                      ? 'lg-btn-navy font-semibold'
                      : 'text-[#748197] hover:text-[#142B4A] hover:bg-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" strokeWidth={1.9} />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 relative">
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-xs font-semibold text-[#142B4A] leading-tight">
                {user?.name}
              </span>
              <span className="text-[10px] text-[#385B83] uppercase tracking-widest mt-0.5">
                {user?.role}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setBellOpen((v) => !v);
                setUnreadCount(0);
              }}
              title="Notifications"
              className="relative inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white hover:bg-[#F5F8FC] border border-[#E4EAF2] text-[#142B4A] transition-colors shadow-[0_1px_2px_rgba(20,43,74,0.04)] cursor-pointer"
            >
              <Bell className="w-4 h-4" strokeWidth={1.9} />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#D65D69] text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={logout}
              title="Sign Out"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#F5F8FC] border border-[#E4EAF2] text-[#142B4A] text-xs font-medium transition-colors shadow-[0_1px_2px_rgba(20,43,74,0.04)] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" strokeWidth={1.9} />
              <span className="hidden sm:inline">Sign Out</span>
            </button>

            {bellOpen && (
              <div className="absolute right-0 top-12 w-72 sm:w-80 rounded-2xl bg-white/95 backdrop-blur-xl border border-[#DCE8F5] shadow-[0_20px_44px_-12px_rgba(20,43,74,0.28)] overflow-hidden z-50">
                <div className="px-3.5 py-2.5 border-b border-[#E4EAF2] flex items-center justify-between bg-[#F5F8FC]/80">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#142B4A]">
                    Notifications
                  </span>
                  <div className="flex items-center gap-2">
                    {notifPerm === 'default' && (
                      <button
                        type="button"
                        onClick={requestBrowserNotif}
                        className="text-[11px] font-semibold text-[#385B83] hover:text-[#142B4A] cursor-pointer"
                      >
                        Enable Alerts
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setBellOpen(false)}
                      className="text-[#748197] hover:text-[#142B4A] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#E4EAF2]">
                  {events.length === 0 ? (
                    <p className="text-xs text-[#748197] py-6 text-center">
                      No notifications yet.
                    </p>
                  ) : (
                    events.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => {
                          setBellOpen(false);
                          if (ev.tab) onTabChange(ev.tab);
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[#F5F8FC] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#142B4A]">
                            {ev.title}
                          </span>
                          {ev.timestamp && (
                            <span className="text-[10px] text-[#748197] shrink-0">
                              {formatTimeIST(ev.timestamp)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#748197] mt-0.5">{ev.body}</p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {toastEvent && (
        <div className="fixed top-[calc(4.5rem+env(safe-area-inset-top))] right-3 left-3 sm:left-auto sm:w-80 z-40">
          <div
            onClick={() => {
              if (toastEvent.tab) onTabChange(toastEvent.tab);
              setToastEvent(null);
            }}
            className="p-3.5 rounded-2xl bg-white/95 backdrop-blur-xl border border-[#DCE8F5] shadow-[0_14px_30px_-8px_rgba(20,43,74,0.28)] flex items-start justify-between gap-2.5 cursor-pointer"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#142B4A] text-white flex items-center justify-center shrink-0 mt-0.5">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#142B4A]">{toastEvent.title}</p>
                <p className="text-xs text-[#748197] mt-0.5">{toastEvent.body}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setToastEvent(null);
              }}
              className="text-[#748197] hover:text-[#142B4A] shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-6xl w-full mx-auto px-3.5 sm:px-6 pt-4 sm:pt-6 pb-[calc(5.75rem+env(safe-area-inset-bottom))] md:pb-10">
        <div className="mb-3.5 flex items-center justify-between gap-2 sm:hidden px-0.5">
          <span className="text-sm font-semibold text-[#142B4A] truncate">{user?.name}</span>
          <Badge tone={isAdmin ? 'navy' : 'success'}>
            {isAdmin ? 'Admin' : 'Member'}
          </Badge>
        </div>
        {children}
      </main>

      <nav className="md:hidden fixed bottom-0 inset-x-0 lg-glass border-t border-[#E4EAF2] z-30 pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-around min-h-16 px-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 flex-1 min-h-[48px] py-1.5 px-1 rounded-xl text-[10px] leading-tight transition-colors cursor-pointer ${
                  active
                    ? 'text-[#142B4A] font-semibold'
                    : 'text-[#748197] hover:text-[#142B4A]'
                }`}
              >
                <div className={`p-1 rounded-lg ${active ? 'bg-[#DCE8F5]' : ''}`}>
                  <Icon
                    className={`w-4.5 h-4.5 ${
                      active ? 'text-[#142B4A]' : 'text-[#748197]'
                    }`}
                    strokeWidth={active ? 2.1 : 1.7}
                  />
                </div>
                <span className="truncate max-w-full">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
