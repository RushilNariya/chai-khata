import {
  BarChart3,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  UserCircle,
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

          <div className="flex items-center gap-3">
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
              onClick={logout}
              title="Sign Out"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#F5F8FC] border border-[#E4EAF2] text-[#142B4A] text-xs font-medium transition-colors shadow-[0_1px_2px_rgba(20,43,74,0.04)] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" strokeWidth={1.9} />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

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
