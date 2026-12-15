import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bus,
  ClipboardList,
  FileText,
  LogIn,
  MapPin,
  Navigation,
  Settings,
  SlidersHorizontal,
  Ticket,
  User,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useSettings } from '../context/SettingsContext';
import type { AppScreen, UserRole } from '../types/viacol';
import { TermsAndPoliciesModal } from './TermsAndPoliciesModal';
import { ViaColLogo } from './ViaColLogo';

interface NavItem {
  id: AppScreen;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AppShellProps {
  activeScreen: AppScreen;
  onNavigate: (screen: AppScreen) => void;
  onOpenProfile: () => void;
  wsStatus?: 'connected' | 'reconnecting' | 'simulated';
  children: React.ReactNode;
}

export function AppShell({
  activeScreen,
  onNavigate,
  onOpenProfile,
  wsStatus = 'simulated',
  children,
}: AppShellProps) {
  const { user, isGuest } = useAuth();
  const { resolvedTheme } = useSettings();
  const { t, tr } = useLanguage();
  const [termsOpen, setTermsOpen] = useState(false);
  const role: UserRole = user?.role ?? 'invitado';

  const getRoleNavItems = (): NavItem[] => {
    switch (role) {
      case 'conductor':
        return [
          { id: 'driver', label: t.nav.driver, mobileLabel: t.nav.driver.split(' ')[0], icon: Navigation },
          { id: 'map', label: t.nav.map, mobileLabel: t.nav.map.split(' ')[0], icon: MapPin },
          { id: 'alerts', label: t.nav.alerts, mobileLabel: t.nav.alerts.split(' ')[0], icon: AlertTriangle },
        ];
      case 'despachador':
        return [
          { id: 'dispatcher', label: t.nav.dispatcher, mobileLabel: t.nav.dispatcher.split(' ')[0], icon: ClipboardList },
          { id: 'map', label: t.nav.map, mobileLabel: t.nav.map.split(' ')[0], icon: MapPin },
          { id: 'seats', label: t.nav.seatSale, mobileLabel: t.nav.seatSale.split(' ')[0], icon: Ticket },
          { id: 'alerts', label: t.nav.alerts, mobileLabel: t.nav.alerts.split(' ')[0], icon: AlertTriangle },
        ];
      case 'admin':
        return [
          { id: 'analytics', label: t.nav.analytics, mobileLabel: 'KPIs', icon: BarChart3 },
          { id: 'users', label: t.nav.users, mobileLabel: t.nav.users.split(' ')[0], icon: Users },
          { id: 'admin', label: t.nav.admin, mobileLabel: t.nav.admin.split(' ')[0], icon: Settings },
          { id: 'dispatcher', label: t.nav.dispatcher, mobileLabel: t.nav.dispatcher.split(' ')[0], icon: ClipboardList },
          { id: 'map', label: t.nav.map, mobileLabel: t.nav.map.split(' ')[0], icon: MapPin },
          { id: 'alerts', label: t.nav.alerts, mobileLabel: t.nav.alerts.split(' ')[0], icon: AlertTriangle },
        ];
      case 'pasajero_registrado':
      case 'invitado':
      default:
        return [
          { id: 'map', label: t.nav.map, mobileLabel: t.nav.map.split(' ')[0], icon: MapPin },
          { id: 'tickets', label: t.nav.tickets, mobileLabel: t.nav.tickets.split(' ').slice(-1)[0], icon: Ticket },
          { id: 'alerts', label: t.nav.alerts, mobileLabel: t.nav.alerts.split(' ')[0], icon: AlertTriangle },
        ];
    }
  };

  const navItems = getRoleNavItems();
  // Apply Light/Dark theme uniformly across ALL roles (including Driver Cabin)
  const isDarkSurface = resolvedTheme === 'dark';

  const navEffectiveScreen: AppScreen =
    activeScreen === 'seats' && role === 'pasajero_registrado' ? 'map' : activeScreen;

  // Include Settings in mobile bottom nav if role has <=3 primary tabs; cap at 4 items so mobile tabs stay spacious
  const mobileBottomItems: NavItem[] =
    navItems.length <= 3
      ? [
          ...navItems,
          {
            id: 'settings',
            label: t.nav.settings,
            mobileLabel: t.nav.settings.slice(0, 8),
            icon: SlidersHorizontal,
          },
        ]
      : navItems.slice(0, 4);

  return (
    <div
      className={`min-h-screen flex flex-col lg:flex-row ${
        isDarkSurface ? 'bg-[#0B1120] text-[#F8FAFC]' : 'bg-[#F8FAFC] text-[#0F172A]'
      }`}
    >
      {/* Desktop Left Navigation Sidebar (>= 1024px) */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-r no-print ${
          isDarkSurface
            ? 'bg-[#0B1120] border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
        aria-label={tr('Navegación principal', 'Main navigation')}
      >
        <div className="px-5 py-4 border-b border-inherit flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate(navItems[0].id)}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--role-primary)] rounded-lg shrink-0"
            aria-label="ViaCol"
          >
            <ViaColLogo dark={isDarkSurface} />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-inherit bg-[var(--role-soft-bg)]/50 dark:bg-slate-900/50">
          <div className="flex items-center justify-between text-xs">
            <span className={isDarkSurface ? 'text-slate-400' : 'text-slate-600'}>
              {t.nav.corridorActive}
            </span>
            <span
              className={`font-semibold inline-flex items-center gap-1.5 ${
                wsStatus === 'connected'
                  ? 'text-[#16A34A]'
                  : isDarkSurface
                    ? 'text-slate-200'
                    : 'text-[var(--role-soft-text)]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full bg-[var(--role-primary)] shrink-0"
                aria-hidden="true"
              />
              {wsStatus === 'connected' ? 'WS Live' : 'Sabana C13'}
            </span>
          </div>
          <p
            className={`text-xs font-semibold mt-0.5 truncate ${
              isDarkSurface ? 'text-slate-200' : 'text-slate-800'
            }`}
          >
            Facatativá ↔ Bogotá Calle 13
          </p>
        </div>

        <nav className="flex-1 px-3 py-4 pb-4 space-y-1 overflow-y-auto" aria-label={tr('Secciones', 'Sections')}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = navEffectiveScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap min-h-[44px] ${
                  isActive
                    ? 'bg-[var(--role-primary)] text-white shadow-xs dark:border dark:border-slate-600/80'
                    : isDarkSurface
                      ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          {role === 'admin' && (
            <button
              type="button"
              onClick={() => onNavigate('tickets')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap min-h-[44px] ${
                activeScreen === 'tickets'
                  ? 'bg-[var(--role-primary)] text-white shadow-xs dark:border dark:border-slate-600/80'
                  : isDarkSurface
                    ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Ticket className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t.nav.issuedTickets}</span>
            </button>
          )}

          {/* Dedicated Settings Navigation Item for ALL roles */}
          <div className="pt-2 mt-2 border-t border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              data-testid="nav-settings-desktop"
              onClick={() => onNavigate('settings')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap min-h-[44px] ${
                activeScreen === 'settings'
                  ? 'bg-[var(--role-primary)] text-white shadow-xs dark:border dark:border-slate-600/80'
                  : isDarkSurface
                    ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
              aria-current={activeScreen === 'settings' ? 'page' : undefined}
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{t.nav.settings}</span>
            </button>
          </div>
        </nav>

        {/* Bottom User Profile Card */}
        <div className="p-3 border-t border-inherit">
          <button
            type="button"
            data-testid="open-profile-desktop"
            onClick={onOpenProfile}
            className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-colors min-h-[48px] ${
              isDarkSurface ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
            }`}
            aria-label={t.profile.title}
          >
            <div className="w-9 h-9 rounded-full bg-[var(--role-primary)] text-white border border-white/15 flex items-center justify-center font-display font-bold text-sm shrink-0">
              {user?.full_name?.charAt(0).toUpperCase() || <User className="w-4 h-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <p
                className={`text-sm font-semibold truncate ${
                  isDarkSurface ? 'text-white' : 'text-slate-900'
                }`}
              >
                {user?.full_name || t.roles.invitado}
              </p>
              <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                <span className="px-1.5 py-0.5 rounded bg-[var(--role-soft-bg)] text-[var(--role-soft-text)] border border-[var(--role-border)] text-[10px] font-bold shrink-0">
                  {t.roles[role]}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {isGuest ? t.nav.guestNoSession : `@${user?.username}`}
                </span>
              </div>
            </div>
          </button>

          {isGuest && (
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="mt-2 w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[var(--role-primary)] text-white text-xs font-semibold hover:bg-[var(--role-primary-hover)] transition-colors whitespace-nowrap min-h-[40px]"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.nav.signIn}</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Mobile Top App Bar (< 1024px) */}
        <header
          className={`lg:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between border-b backdrop-blur-md no-print ${
            isDarkSurface
              ? 'bg-[#0F172A]/95 border-slate-800 text-white'
              : 'bg-white/95 border-slate-200 text-slate-900'
          }`}
        >
          <button
            type="button"
            onClick={() => onNavigate(navItems[0].id)}
            className="flex items-center gap-2 min-h-[44px]"
            aria-label="ViaCol"
          >
            <ViaColLogo compact dark={isDarkSurface} />
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap">
              Facatativá ↔ Bogotá C13
            </span>
          </button>

          <div className="flex items-center gap-2">
            {isGuest && (
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="px-3 py-1.5 rounded-lg bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white text-xs font-semibold min-h-[36px] whitespace-nowrap"
              >
                {t.nav.signIn}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className={`w-10 h-10 rounded-full flex items-center justify-center border transition-colors ${
                activeScreen === 'settings'
                  ? 'bg-[var(--role-primary)] border-[var(--role-primary)] text-white'
                  : isDarkSurface
                    ? 'bg-slate-800 border-slate-700 text-slate-200'
                    : 'bg-slate-100 border-slate-200 text-slate-700'
              }`}
              aria-label={t.nav.settings}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-testid="open-profile-mobile"
              onClick={onOpenProfile}
              className={`w-10 h-10 rounded-full flex items-center justify-center border transition-colors ${
                isDarkSurface
                  ? 'bg-[var(--role-primary)] border-slate-600 text-white'
                  : 'bg-[var(--role-soft-bg)] border-[var(--role-border)] text-[var(--role-soft-text)]'
              }`}
              aria-label={t.profile.title}
            >
              {role === 'conductor' ? (
                <Bus className="w-4 h-4" />
              ) : (
                <User className="w-4 h-4" />
              )}
            </button>
          </div>
        </header>

        {/* Active Screen Content */}
        <main className="flex-1 flex flex-col min-h-0 pb-20 lg:pb-0">{children}</main>

        {/* Global Service Footer with Terms & Operational Policies Trigger */}
        <footer
          className={`no-print border-t pl-4 lg:pl-8 pr-48 lg:pr-52 py-3 mb-16 lg:mb-0 flex flex-wrap items-center justify-between gap-2 text-xs ${
            isDarkSurface
              ? 'bg-[#0B1120] border-slate-800 text-slate-400'
              : 'bg-white border-slate-200 text-slate-500'
          }`}
        >
          <span>
            ViaCol · {tr('Transporte Intermunicipal Sabana & Corredor Occidente', 'Intermunicipal Sabana & West Corridor Transit')}
          </span>
          <button
            type="button"
            data-testid="footer-terms-btn"
            onClick={() => setTermsOpen(true)}
            className="inline-flex items-center gap-1.5 font-bold text-[var(--role-primary)] dark:text-blue-400 hover:underline"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {tr(
                'Términos, Condiciones y Políticas de Viaje',
                'Terms, Conditions & Travel Policies'
              )}
            </span>
          </button>
        </footer>

        <TermsAndPoliciesModal open={termsOpen} onClose={() => setTermsOpen(false)} />

        {/* Mobile Bottom Tab Bar (< 1024px) */}
        <nav
          className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t backdrop-blur-md pb-safe no-print ${
            isDarkSurface
              ? 'bg-[#0F172A]/95 border-slate-800 text-slate-300'
              : 'bg-white/95 border-slate-200 text-slate-500'
          }`}
          aria-label={tr('Navegación inferior', 'Bottom navigation')}
        >
          <div
            className="grid items-center h-16 max-w-lg mx-auto"
            style={{ gridTemplateColumns: `repeat(${mobileBottomItems.length + 1}, minmax(0, 1fr))` }}
          >
            {mobileBottomItems.map((item) => {
              const Icon = item.icon;
              const isActive = navEffectiveScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`flex flex-col items-center justify-center h-full min-h-[48px] transition-colors ${
                    isActive
                      ? isDarkSurface
                        ? 'text-white border-t-2 border-t-[var(--role-primary)]'
                        : 'text-[var(--role-primary)] border-t-2 border-t-[var(--role-primary)]'
                      : isDarkSurface
                        ? 'text-slate-400 hover:text-white'
                        : 'text-slate-500 hover:text-slate-900'
                  }`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon className="w-5 h-5" aria-hidden="true" />
                  <span className="text-[10px] font-semibold mt-1 whitespace-nowrap">
                    {item.mobileLabel}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={onOpenProfile}
              className={`flex flex-col items-center justify-center h-full min-h-[48px] transition-colors ${
                isDarkSurface
                  ? 'text-slate-400 hover:text-white'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
              aria-label={t.profile.title}
            >
              <User className="w-5 h-5" aria-hidden="true" />
              <span className="text-[10px] font-semibold mt-1 whitespace-nowrap">
                {t.nav.control}
              </span>
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}
