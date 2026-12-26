import { Loader2 } from 'lucide-react';

export function Card({ title, subtitle, action, children, className = '' }) {
  return (
    <section
      className={`mp-glass rounded-2xl overflow-hidden transition-colors ${className}`}
    >
      {(title || subtitle || action) && (
        <div className="px-5 py-4 border-b border-[#FFFFFF14] flex flex-wrap items-center justify-between gap-3">
          <div>
            {title && (
              <h2 className="text-base font-semibold tracking-tight text-[#F4F6FA]">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-xs text-[#A8B3C4] mt-0.5">{subtitle}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  className = '',
  type = 'button',
  ...props
}) {
  const variants = {
    primary: 'mp-btn-platinum font-semibold disabled:opacity-45',
    secondary:
      'bg-[#FFFFFF0A] text-[#DCE3EC] border border-[#FFFFFF20] hover:bg-[#FFFFFF14] hover:border-[#AAB7C8]/50 disabled:opacity-40',
    danger:
      'bg-[#E47783]/15 text-[#E47783] border border-[#E47783]/35 hover:bg-[#E47783]/25 disabled:opacity-40',
  };

  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2.5 text-sm',
    lg: 'px-5 py-3 text-sm',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 font-medium rounded-xl transition-all duration-150 cursor-pointer disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#8FAFD4]/40 ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Badge({ children, tone = 'navy' }) {
  const tones = {
    navy: 'bg-[#1B2B43]/80 text-[#DCE3EC] border-[#FFFFFF20]',
    platinum: 'bg-[#DCE3EC]/15 text-[#DCE3EC] border-[#DCE3EC]/30',
    success: 'bg-[#55C99A]/12 text-[#55C99A] border-[#55C99A]/30',
    warning: 'bg-[#E8B45B]/12 text-[#E8B45B] border-[#E8B45B]/30',
    danger: 'bg-[#E47783]/12 text-[#E47783] border-[#E47783]/30',
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium tracking-wide border ${tones[tone] || tones.navy}`}
    >
      {children}
    </span>
  );
}

export function Alert({ type = 'info', children }) {
  const styles = {
    info: 'bg-[#8FAFD4]/10 border-[#8FAFD4]/30 text-[#DCE3EC]',
    success: 'bg-[#55C99A]/10 border-[#55C99A]/30 text-[#55C99A]',
    error: 'bg-[#E47783]/10 border-[#E47783]/30 text-[#E47783]',
    warning: 'bg-[#E8B45B]/10 border-[#E8B45B]/30 text-[#E8B45B]',
  };

  return (
    <div className={`px-4 py-3 rounded-xl border text-sm ${styles[type]}`}>
      {children}
    </div>
  );
}

export function Spinner({ label = 'Loading...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-14 gap-3 text-[#A8B3C4]">
      <div className="w-10 h-10 rounded-full border border-[#FFFFFF20] bg-[#101C30] flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-[#DCE3EC]" />
      </div>
      <p className="text-xs font-medium tracking-wider uppercase text-[#A8B3C4]">
        {label}
      </p>
    </div>
  );
}
