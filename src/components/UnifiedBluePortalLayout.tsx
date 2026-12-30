import React from 'react';
import {
  Moon,
  Phone,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { PublicBrandingProjection } from '../types/platform';
import {
  DEFAULT_BUSINESS_SECTORS,
  DEFAULT_FEATURE_HIGHLIGHTS,
  DEFAULT_SECTORS_MORE_TEXT,
  DEFAULT_SECTORS_TITLE,
  migrateLegacyStoreSubtitle,
  normalizeBusinessSectors,
  orderSectorsForActivity,
} from '../utils/loginAndSectors';
import { FeatureHighlightIcon, SectorIcon } from './SectorIcon';
import { StoreLogo } from './StoreLogo';
import { CompactLanguageSwitcher, useI18n } from '../i18n';

interface UnifiedBluePortalLayoutProps {
  storeName: string;
  storeSubtitle: string;
  logoUrl?: string;
  showLogo?: boolean;
  publicBranding?: PublicBrandingProjection;
  topHintLabel?: string;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  children: React.ReactNode;
  fixedOverlay?: boolean;
  roleAttr?: 'dialog';
  ariaLabel?: string;
}

export const UnifiedBluePortalLayout: React.FC<UnifiedBluePortalLayoutProps> = ({
  storeName,
  storeSubtitle,
  logoUrl,
  showLogo = true,
  publicBranding,
  topHintLabel,
  darkMode = false,
  onToggleDarkMode,
  children,
  fixedOverlay = false,
  roleAttr,
  ariaLabel,
}) => {
  const { dir, t } = useI18n();
  const customHex = publicBranding?.customPrimaryHex?.trim();
  const loginBgUrl = publicBranding?.loginBackgroundUrl?.trim();
  const footerCopyright = publicBranding?.footerCopyright;
  const supportPhone = publicBranding?.supportPhone;
  const supportWhatsapp = publicBranding?.supportWhatsapp;

  const effectiveSubtitle = migrateLegacyStoreSubtitle(storeSubtitle);
  const sectorsVisible = publicBranding?.sectorsSectionVisible !== false;
  const sectorsTitle = publicBranding?.sectorsSectionTitle?.trim() || DEFAULT_SECTORS_TITLE;
  const sectorsMoreText =
    publicBranding?.sectorsMoreText !== undefined
      ? publicBranding.sectorsMoreText
      : DEFAULT_SECTORS_MORE_TEXT;

  const rawSectors = normalizeBusinessSectors(
    publicBranding?.sectors || DEFAULT_BUSINESS_SECTORS
  ).filter((s) => s.enabled !== false);
  const visibleSectors = orderSectorsForActivity(
    rawSectors,
    publicBranding?.businessActivity
  );

  const backgroundStyle: React.CSSProperties = loginBgUrl
    ? {
        backgroundImage: darkMode
          ? `linear-gradient(135deg, rgba(2, 6, 23, 0.92), rgba(15, 23, 42, 0.9)), url(${loginBgUrl})`
          : `linear-gradient(135deg, rgba(15, 41, 109, 0.88), rgba(29, 78, 216, 0.84)), url(${loginBgUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }
    : darkMode
      ? {
          background:
            'linear-gradient(135deg, #020617 0%, #0F172A 55%, #0C1E4D 100%)',
        }
      : customHex
        ? {
            background: `linear-gradient(135deg, ${customHex} 0%, #1D4ED8 55%, #0F2359 100%)`,
          }
        : {
            background:
              'linear-gradient(135deg, #1E3A8A 0%, #1D4ED8 50%, #0F2666 100%)',
          };

  return (
    <div
      dir={dir}
      role={roleAttr}
      aria-modal={roleAttr === 'dialog' ? true : undefined}
      aria-label={ariaLabel}
      style={backgroundStyle}
      className={`${
        fixedOverlay ? 'fixed inset-0 z-[100]' : 'min-h-screen w-full'
      } ${darkMode ? 'dark' : ''} overflow-y-auto overflow-x-hidden text-white relative flex flex-col justify-between`}
    >
      {/* Subtle Blueprint Grid Overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-30"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.08) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />

      {/* Quiet Top Bar */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 pt-4 pb-2 flex items-center justify-between gap-3 text-xs text-blue-100/90">
        <div className="flex items-center gap-2 font-bold min-w-0">
          <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
          <span className="truncate">{storeName}</span>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {topHintLabel && (
            <div className="hidden sm:block text-[11px] font-bold text-blue-100/85 truncate">
              {topHintLabel}
            </div>
          )}
          <CompactLanguageSwitcher variant="light" />
          {onToggleDarkMode && (
            <button
              type="button"
              onClick={onToggleDarkMode}
              data-testid="login-dark-mode-toggle"
              aria-label={darkMode ? t('header.lightMode') : t('header.darkMode')}
              title={darkMode ? t('header.lightMode') : t('header.darkMode')}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-white transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-6 flex-1 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
          {/* Desktop Identity Showcase & Universal 12 Business Sectors (Hidden on mobile for compact focus) */}
          <section className="hidden lg:block lg:col-span-7 space-y-5 order-2 lg:order-1">
            <div className="flex items-center gap-4">
              {showLogo && (
                <div className="w-20 h-20 rounded-2xl bg-white p-2.5 shadow-xl flex items-center justify-center shrink-0">
                  <StoreLogo className="w-14 h-14" logoUrl={logoUrl} />
                </div>
              )}
              <div className="min-w-0 space-y-1">
                <h1 className="text-4xl font-black tracking-tight text-white leading-tight">
                  {storeName}
                </h1>
                <p className="text-base text-blue-100/90 font-medium">
                  {effectiveSubtitle}
                </p>
              </div>
            </div>

            {sectorsVisible && visibleSectors.length > 0 && (
              <div className="space-y-2.5" data-testid="login-sectors-section">
                <div className="text-xs font-extrabold text-blue-100/95">
                  {sectorsTitle}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {visibleSectors.map((sector) => (
                    <div
                      key={sector.id}
                      data-testid={`sector-card-${sector.id}`}
                      className="rounded-xl bg-white/10 border border-white/15 backdrop-blur-xs px-3 py-2 flex items-center gap-2.5 min-w-0"
                    >
                      <div className="w-8 h-8 rounded-lg bg-white/15 text-emerald-200 flex items-center justify-center shrink-0">
                        <SectorIcon icon={sector.icon} className="w-4 h-4" />
                      </div>
                      <div className="text-[11px] font-bold text-white leading-snug line-clamp-2 min-w-0">
                        {sector.label}
                      </div>
                    </div>
                  ))}
                </div>
                {sectorsMoreText.trim() && (
                  <p className="text-[11px] text-blue-100/80 leading-relaxed pt-0.5">
                    {sectorsMoreText}
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2.5 pt-1">
              {DEFAULT_FEATURE_HIGHLIGHTS.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl bg-white/8 border border-white/12 px-3.5 py-3 space-y-1.5"
                >
                  <div className="w-8 h-8 rounded-lg bg-white/12 flex items-center justify-center text-emerald-300">
                    <FeatureHighlightIcon id={item.id} className="w-4 h-4" />
                  </div>
                  <div className="text-xs font-extrabold text-white">
                    {item.title}
                  </div>
                  <p className="text-[11px] text-blue-100/80 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Compact Mobile Header + Elevated Auth Card */}
          <section className="lg:col-span-5 order-1 lg:order-2 flex flex-col items-center lg:items-end gap-4 w-full">
            {/* Compact logo/brand header shown ONLY on mobile/tablet */}
            <div className="flex lg:hidden items-center gap-3 w-full max-w-md px-1">
              {showLogo && (
                <div className="w-12 h-12 rounded-xl bg-white p-1.5 shadow-lg flex items-center justify-center shrink-0">
                  <StoreLogo className="w-9 h-9" logoUrl={logoUrl} />
                </div>
              )}
              <div className="min-w-0">
                <h1 className="text-xl font-black text-white leading-tight truncate">
                  {storeName}
                </h1>
                <p className="text-xs text-blue-100/85 font-medium truncate">
                  {effectiveSubtitle}
                </p>
              </div>
            </div>

            <div className="w-full max-w-md bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-2xl border border-white/25 dark:border-slate-700/80 shadow-2xl overflow-hidden">
              {children}
            </div>
          </section>
        </div>
      </main>

      {/* Subtle Footer */}
      <footer className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-4 flex flex-wrap items-center justify-between gap-3 text-[11px] text-blue-100/80 border-t border-white/10">
        <div>{footerCopyright || `${storeName} © ${new Date().getFullYear()}`}</div>
        {(supportPhone || supportWhatsapp) && (
          <div className="flex flex-wrap items-center gap-3">
            {supportPhone && (
              <a
                href={`tel:${supportPhone}`}
                className="inline-flex items-center gap-1 font-bold text-white hover:text-blue-200 transition-colors"
              >
                <Phone className="w-3.5 h-3.5" />
                <span dir="ltr">{supportPhone}</span>
              </a>
            )}
            {supportPhone && supportWhatsapp && (
              <span aria-hidden="true" className="text-white/40">
                ·
              </span>
            )}
            {supportWhatsapp && (
              <a
                href={`https://wa.me/${supportWhatsapp.replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-emerald-300 hover:text-emerald-200 transition-colors"
              >
                {t('auth.supportWhatsapp')}
              </a>
            )}
          </div>
        )}
      </footer>
    </div>
  );
};
