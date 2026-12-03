import React, { useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, BookOpen, CheckCircle2, ChevronDown, ChevronUp, Info, Loader2 } from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import { ModuleId } from '../../types/nexus';

export const CHART_COLORS = [
  '#A6192E',
  '#0F766E',
  '#1D4ED8',
  '#D97706',
  '#6D28D9',
  '#047857',
  '#B45309',
  '#475569',
];

export function NexusMark({ className = 'w-6 h-6', light = false }: { className?: string; light?: boolean }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
      <rect
        x="1.5"
        y="1.5"
        width="25"
        height="25"
        rx="6"
        stroke={light ? 'rgba(255,255,255,0.22)' : '#E4E4E7'}
        className={light ? '' : 'dark:stroke-[#2E3240]'}
        strokeWidth="1.2"
        fill={light ? 'rgba(255,255,255,0.06)' : 'transparent'}
      />
      <path
        d="M8 19.5V8.5L14 15.5L20 8.5V19.5"
        stroke={light ? '#FFFFFF' : '#171717'}
        className={light ? '' : 'dark:stroke-[#F4F4F6]'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="8.5" r="2" fill="#A6192E" />
      <circle cx="20" cy="19.5" r="2" fill="#A6192E" />
    </svg>
  );
}

export function SectionHeader({
  title,
  subtitle,
  kicker,
  actions,
}: {
  title: string;
  subtitle?: string;
  kicker?: string;
  actions?: React.ReactNode;
}) {
  const { settings } = useNexus();
  const compact = settings.mode === 'professional';

  return (
    <div
      className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-[#E4E4E7] dark:border-[#242733] ${
        compact ? 'pb-3.5 mb-5' : 'pb-5 mb-6'
      }`}
    >
      <div className="min-w-0">
        {kicker && (
          <div className="text-xs font-medium text-[#A6192E] dark:text-[#E14D63] mb-1">
            {kicker}
          </div>
        )}
        <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#171717] dark:text-[#F4F4F6] text-balance leading-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1.5 text-sm text-[#71717A] dark:text-[#A1A1AA] max-w-3xl leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2.5 shrink-0 flex-wrap">{actions}</div>}
    </div>
  );
}

export function GuidedBanner({
  title,
  description,
  items,
}: {
  title: string;
  description: string;
  items?: string[];
}) {
  const { settings } = useNexus();
  const [expanded, setExpanded] = useState(true);
  if (settings.mode !== 'guided') return null;

  return (
    <div className="mb-6 rounded-xl border border-[#E4E4E7] dark:border-[#242733] bg-[#FAF9F7] dark:bg-[#13151C] px-5 py-4 transition-colors">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#A6192E]/10 dark:bg-[#A6192E]/20 flex items-center justify-center shrink-0 mt-0.5">
            <BookOpen className="w-4 h-4 text-[#A6192E] dark:text-[#E14D63]" />
          </div>
          <div className="space-y-1.5 text-sm min-w-0">
            <div className="font-semibold text-[#171717] dark:text-[#F4F4F6]">{title}</div>
            {expanded && (
              <>
                <p className="text-[13px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed max-w-4xl">
                  {description}
                </p>
                {items && items.length > 0 && (
                  <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 pt-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    {items.map((it, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="font-mono text-[#A6192E] dark:text-[#E14D63] font-semibold shrink-0">
                          0{idx + 1}
                        </span>
                        <span>{it}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-label={expanded ? 'Contraer guía metodológica' : 'Expandir guía metodológica'}
          className="p-1.5 rounded-lg text-[#71717A] hover:text-[#171717] dark:hover:text-[#F4F4F6] hover:bg-[#E4E4E7]/50 dark:hover:bg-[#1E212B] shrink-0"
        >
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[#D4D4D8] dark:border-[#2E3240] bg-white dark:bg-[#14161D] px-8 py-12 text-center max-w-xl mx-auto my-10">
      <div className="mx-auto w-12 h-12 rounded-xl bg-[#F5F5F7] dark:bg-[#1C1F2A] border border-[#E4E4E7] dark:border-[#2A2E3D] flex items-center justify-center mb-4">
        <Icon className="w-5 h-5 text-[#A6192E] dark:text-[#E14D63]" />
      </div>
      <h3 className="text-base font-semibold text-[#171717] dark:text-[#F4F4F6]">{title}</h3>
      <p className="mt-2 text-sm text-[#71717A] dark:text-[#A1A1AA] leading-relaxed max-w-md mx-auto">
        {description}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm font-medium text-white bg-[#A6192E] hover:bg-[#781322] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function StatusNotice({
  variant,
  title,
  message,
  action,
}: {
  variant: 'info' | 'warning' | 'error' | 'success';
  title?: string;
  message: string;
  action?: React.ReactNode;
}) {
  const styles = {
    info: 'border-[#E4E4E7] dark:border-[#262934] bg-[#F5F5F7] dark:bg-[#1A1D26] text-[#171717] dark:text-[#F4F4F6]',
    warning: 'border-amber-300/80 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200',
    error: 'border-red-300 dark:border-red-800/70 bg-red-50/80 dark:bg-red-950/30 text-red-950 dark:text-red-200',
    success: 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-950 dark:text-emerald-200',
  }[variant];

  const Icon = variant === 'warning' || variant === 'error' ? AlertTriangle : variant === 'success' ? CheckCircle2 : Info;

  return (
    <div className={`rounded-xl border p-3.5 text-sm flex items-start justify-between gap-3 ${styles}`}>
      <div className="flex items-start gap-2.5">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" />
        <div>
          {title && <div className="font-semibold mb-0.5 text-xs">{title}</div>}
          <div className="text-xs leading-relaxed opacity-90">{message}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-9 rounded-lg bg-[#E4E4E7]/70 dark:bg-[#262934]/70" />
      ))}
    </div>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  loading,
  type = 'button',
  variant = 'primary',
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  type?: 'button' | 'submit';
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  className?: string;
}) {
  const base =
    'inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A6192E] focus-visible:ring-offset-1 disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.99]';
  const variants = {
    primary: 'bg-[#A6192E] hover:bg-[#781322] text-white',
    secondary:
      'bg-white dark:bg-[#1A1D27] border border-[#E4E4E7] dark:border-[#2C303F] text-[#171717] dark:text-[#F4F4F6] hover:bg-[#F5F5F7] dark:hover:bg-[#222634] hover:border-[#D4D4D8] dark:hover:border-[#3A3F52]',
    ghost: 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#171717] dark:hover:text-[#F4F4F6] hover:bg-[#F5F5F7] dark:hover:bg-[#1E212B]',
    danger: 'bg-red-600 hover:bg-red-700 text-white',
  };

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      className={`${base} ${variants[variant]} ${className}`}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

/**
 * Deterministic abstract vector visual for cluster personification
 * (never depicts real individuals from data).
 */
export function ClusterArchetypeSvg({ clusterIndex, sizePct }: { clusterIndex: number; sizePct: number }) {
  const color = CHART_COLORS[(clusterIndex - 1) % CHART_COLORS.length];
  const radius = Math.max(16, Math.min(34, 14 + sizePct * 0.4));
  return (
    <svg viewBox="0 0 120 88" className="w-full h-24 rounded-lg bg-[#FAF9F7] dark:bg-[#191C26] border border-[#E4E4E7] dark:border-[#262934]">
      <defs>
        <pattern id={`grid-${clusterIndex}`} width="16" height="16" patternUnits="userSpaceOnUse">
          <path d="M 16 0 L 0 0 0 16" fill="none" stroke="currentColor" strokeOpacity="0.06" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="120" height="88" fill={`url(#grid-${clusterIndex})`} />
      <circle cx="60" cy="44" r={radius + 10} fill={color} fillOpacity="0.12" />
      <circle cx="60" cy="44" r={radius} fill={color} fillOpacity="0.24" stroke={color} strokeWidth="2" />
      <circle cx="60" cy="37" r="7" fill={color} />
      <path d="M46 58 C46 50, 74 50, 74 58" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
      <text x="10" y="18" fontSize="10" fontWeight="600" fill={color} fontFamily="JetBrains Mono, monospace">
        C{clusterIndex}
      </text>
      <text x="110" y="78" textAnchor="end" fontSize="9.5" fill="currentColor" fillOpacity="0.6" fontFamily="JetBrains Mono, monospace">
        {sizePct.toFixed(1)}%
      </text>
    </svg>
  );
}

export function ModuleFlowFooter({
  stepNumber,
  totalSteps = 10,
  prevModule,
  prevLabel,
  nextModule,
  nextLabel,
  nextHint,
  nextDisabledReason,
  onBeforeNext,
}: {
  stepNumber: number;
  totalSteps?: number;
  prevModule?: ModuleId;
  prevLabel?: string;
  nextModule?: ModuleId;
  nextLabel?: string;
  nextHint?: string;
  nextDisabledReason?: string;
  onBeforeNext?: () => void;
}) {
  const { setActiveModule } = useNexus();
  const isBlocked = Boolean(nextDisabledReason);

  return (
    <div className="mt-10 pt-5 border-t border-[#E4E4E7] dark:border-[#242733] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        {prevModule && (
          <PrimaryButton variant="secondary" onClick={() => setActiveModule(prevModule)}>
            <ArrowLeft className="w-4 h-4" />
            <span>{prevLabel || 'Anterior'}</span>
          </PrimaryButton>
        )}
        <div className="min-w-0">
          <div className="text-[11px] font-mono tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
            Módulo {String(stepNumber).padStart(2, '0')} de {String(totalSteps).padStart(2, '0')}
          </div>
          {nextDisabledReason ? (
            <div className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">{nextDisabledReason}</div>
          ) : (
            nextHint && <div className="text-xs text-[#71717A] dark:text-[#A1A1AA] mt-0.5 truncate max-w-md">{nextHint}</div>
          )}
        </div>
      </div>

      {nextModule && (
        <PrimaryButton
          disabled={isBlocked}
          onClick={() => {
            if (onBeforeNext) onBeforeNext();
            setActiveModule(nextModule);
          }}
        >
          <span>{nextLabel || 'Continuar'}</span>
          <ArrowRight className="w-4 h-4" />
        </PrimaryButton>
      )}
    </div>
  );
}
