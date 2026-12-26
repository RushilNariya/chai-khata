import {
  Coffee,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  UserCircle,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Badge } from '../ui/CommonUI';

export function AppLayout({ activeTab, onTabChange, children }) {
  const { user, isAdmin, logout } = useAuth();

  const navItems = [
    ...(isAdmin
      ? [
          {
            id: 'admin',
            label: 'Admin Orders',
            shortLabel: 'Admin',
            icon: ShieldCheck,
          },
          {
            id: 'finance',
            label: 'Khata & Payments',
            shortLabel: 'Finance',
            icon: IndianRupee,
          },
        ]
      : []),
    {
      id: 'member',
      label: 'Daily Order',
      shortLabel: 'Order',
      icon: LayoutDashboard,
    },
    {
      id: 'khata',
      label: 'My Khata',
      shortLabel: 'Khata',
      icon: Wallet,
    },
    {
      id: 'profile',
      label: 'Profile & PIN',
      shortLabel: 'Profile',
      icon: UserCircle,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-[#F4F6FA]">
      {/* Midnight Navy Glass Header */}
      <header className="sticky top-0 z-30 bg-[#080F1E]/85 backdrop-blur-md border-b border-[#FFFFFF1A]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F4F6FA] via-[#DCE3EC] to-[#8FAFD4] flex items-center justify-center shadow-sm">
              <Coffee className="w-4.5 h-4.5 text-[#080F1E]" strokeWidth={2.2} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-[#F4F6FA] leading-none">
                  Chai Khata
                </h1>
                <span className="hidden sm:inline-block text-[10px] font-semibold uppercase tracking-[0.14em] px-1.5 py-0.5 rounded bg-[#FFFFFF0A] border border-[#FFFFFF1A] text-[#AAB7C8]">
                  Platinum
                </span>
              </div>
              <p className="text-[11px] text-[#A8B3C4] mt-0.5">
                Shared Tea &amp; Snacks Ledger
              </p>
            </div>
          </div>

          {/* Desktop Pill Navigation */}
          <nav className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-[#101C30]/80 border border-[#FFFFFF18]">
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
                      ? 'mp-btn-platinum font-semibold'
                      : 'text-[#A8B3C4] hover:text-[#F4F6FA] hover:bg-[#FFFFFF0A]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" strokeWidth={1.9} />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* User Info & Sign Out */}
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-xs font-semibold text-[#F4F6FA] leading-tight">
                {user?.name}
              </span>
              <span className="text-[10px] text-[#8FAFD4] uppercase tracking-widest mt-0.5">
                {user?.role}
              </span>
            </div>
            <button
              type="button"
              onClick={logout}
              title="Sign Out"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFFFFF0A] hover:bg-[#FFFFFF14] border border-[#FFFFFF20] text-[#DCE3EC] text-xs font-medium transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" strokeWidth={1.9} />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10">
        <div className="mb-4 flex items-center justify-between gap-2 sm:hidden px-1">
          <span className="text-sm font-semibold text-[#F4F6FA]">
            {user?.name}
          </span>
          <Badge tone={isAdmin ? 'platinum' : 'success'}>
            {isAdmin ? 'Admin' : 'Member'}
          </Badge>
        </div>
        {children}
      </main>

      {/* Mobile Bottom Navigation Dock */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-[#080F1E]/95 backdrop-blur-lg border-t border-[#FFFFFF1A] z-30 pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-around h-16 px-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`flex flex-col items-center justify-center gap-1 flex-1 py-1.5 rounded-xl text-[11px] transition-colors cursor-pointer ${
                  active
                    ? 'text-[#DCE3EC] font-semibold'
                    : 'text-[#A8B3C4]/80 hover:text-[#DCE3EC]'
                }`}
              >
                <div
                  className={`p-1 rounded-lg transition-colors ${
                    active ? 'bg-[#FFFFFF14]' : ''
                  }`}
                >
                  <Icon
                    className={`w-4.5 h-4.5 ${
                      active ? 'text-[#DCE3EC]' : 'text-[#A8B3C4]'
                    }`}
                    strokeWidth={active ? 2.1 : 1.7}
                  />
                </div>
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
