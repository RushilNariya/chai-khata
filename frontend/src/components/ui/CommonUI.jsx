import { Loader2 } from 'lucide-react';

export function Card({
  title,
  subtitle,
  action,
  elevated = false,
  glass = false,
  children,
  className = '',
}) {
  const surfaceClass = glass
    ? 'lg-glass'
    : elevated
      ? 'lg-card-elevated'
      : 'lg-card';

  return (
    <section className={`${surfaceClass} rounded-2xl overflow-hidden ${className}`}>
      {(title || subtitle || action) && (
        <div className="px-5 py-4 border-b border-[#E4EAF2] flex flex-wrap items-center justify-between gap-3">
          <div>
            {title && (
              <h2 className="text-base font-semibold tracking-tight text-[#142B4A]">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-xs text-[#748197] mt-0.5">{subtitle}</p>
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
    primary: 'lg-btn-navy font-semibold disabled:opacity-45',
    secondary:
      'bg-white text-[#142B4A] border border-[#142B4A]/25 hover:bg-[#F5F8FC] hover:border-[#142B4A]/45 shadow-2xs disabled:opacity-45',
    danger:
      'bg-[#D65D69]/10 text-[#B83B48] border border-[#D65D69]/30 hover:bg-[#D65D69]/18 disabled:opacity-45',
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
      className={`inline-flex items-center justify-center gap-2 font-medium rounded-xl transition-all duration-150 cursor-pointer disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#385B83]/30 ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Badge({ children, tone = 'navy' }) {
  const tones = {
    navy: 'bg-[#DCE8F5]/75 text-[#142B4A] border-[#C5D8EE]',
    platinum: 'bg-[#F5F8FC] text-[#385B83] border-[#E4EAF2]',
    success: 'bg-[#269B70]/10 text-[#1F835E] border-[#269B70]/25',
    warning: 'bg-[#D99A35]/12 text-[#A8721B] border-[#D99A35]/30',
    danger: 'bg-[#D65D69]/10 text-[#B83B48] border-[#D65D69]/25',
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
    info: 'bg-[#DCE8F5]/60 border-[#C5D8EE] text-[#142B4A]',
    success: 'bg-[#269B70]/10 border-[#269B70]/25 text-[#1C7755]',
    error: 'bg-[#D65D69]/10 border-[#D65D69]/25 text-[#B83B48]',
    warning: 'bg-[#D99A35]/12 border-[#D99A35]/30 text-[#9B6918]',
  };

  return (
    <div className={`px-4 py-3 rounded-xl border text-sm ${styles[type]}`}>
      {children}
    </div>
  );
}

export function Spinner({ label = 'Loading...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-14 gap-3 text-[#748197]">
      <div className="w-10 h-10 rounded-full border border-[#E4EAF2] bg-white shadow-xs flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-[#142B4A]" />
      </div>
      <p className="text-xs font-medium tracking-wider uppercase text-[#748197]">
        {label}
      </p>
    </div>
  );
}
