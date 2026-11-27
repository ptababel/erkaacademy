import React, { useState } from 'react';
import { Check, CheckCircle2, Eye, Lock, X } from 'lucide-react';
import { calculateDiscountPercent, formatRupiah } from '../utils/formatters';
import type { PackageItem } from '../types';

interface PricingCatalogProps {
  packages: PackageItem[];
  ownedPackageIds: string[];
  onSelectBuy: (pkg: PackageItem) => void;
  onStartOwned: (pkg: PackageItem) => void;
}

export function PricingCatalog({
  packages,
  ownedPackageIds,
  onSelectBuy,
  onStartOwned,
}: PricingCatalogProps) {
  const [detailPkg, setDetailPkg] = useState<PackageItem | null>(null);

  const sorted = [...packages].sort((a, b) => (a.orderIndex ?? 99) - (b.orderIndex ?? 99));

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
        {sorted.map((pkg) => {
          const isOwned = ownedPackageIds.includes(pkg.id);
          const discountPct = calculateDiscountPercent(pkg.normalPrice, pkg.promoPrice);
          const isFeatured = Boolean(pkg.isFeatured);

          return (
            <div
              key={pkg.id}
              data-testid={`package-card-${pkg.id}`}
              className={`relative flex flex-col rounded-2xl overflow-hidden bg-white transition-all duration-200 ${
                isFeatured
                  ? 'border-2 border-[#14B8A6] shadow-md'
                  : 'border border-slate-200 hover:border-[#14B8A6]/60'
              }`}
            >
              {/* Top Header matching Reference 2 */}
              <div
                className={`relative px-5 pt-7 pb-6 text-center ${
                  isFeatured
                    ? 'bg-gradient-to-br from-[#14B8A6] to-[#0D9488] text-white'
                    : 'bg-[#E6F7F5] text-[#0F172A]'
                }`}
              >
                {isFeatured && pkg.badgeText && (
                  <span className="absolute top-3 left-3 inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F59E0B] text-white shadow-xs">
                    {pkg.badgeText}
                  </span>
                )}
                {isOwned && (
                  <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#22C55E] text-white">
                    <CheckCircle2 className="w-3 h-3" />
                    Dimiliki
                  </span>
                )}

                <div
                  className={`text-4xl sm:text-5xl font-extrabold leading-none tabular-nums ${
                    isFeatured ? 'text-white' : 'text-[#0F766E]'
                  }`}
                >
                  {pkg.examCountLabel || pkg.tryOutIds.length || 1}
                </div>
                <div
                  className={`mt-1.5 text-xs font-bold tracking-widest uppercase ${
                    isFeatured ? 'text-teal-50' : 'text-[#0F766E]'
                  }`}
                >
                  TRY OUT SKD
                </div>
                <div className="mt-3 inline-block px-3 py-1 rounded-full text-[11px] font-bold tracking-wide uppercase border border-current/20 bg-white/15">
                  {pkg.subtitle || 'HOTS · FR 2026'}
                </div>
              </div>

              {/* Card Body */}
              <div className="flex-1 flex flex-col p-5">
                <h3 className="text-lg font-bold text-[#0F172A] leading-snug">{pkg.title}</h3>

                <div className="mt-3">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-2xl font-extrabold text-[#0F172A] tabular-nums">
                      {formatRupiah(pkg.promoPrice)}
                    </span>
                    {discountPct > 0 && (
                      <span className="text-sm text-slate-400 line-through tabular-nums">
                        {formatRupiah(pkg.normalPrice)}
                      </span>
                    )}
                  </div>
                  {discountPct > 0 && (
                    <div className="mt-0.5 text-xs font-bold text-[#EF4444]">
                      -{discountPct}% {pkg.promoLabel ? `· ${pkg.promoLabel}` : ''}
                    </div>
                  )}
                  {!discountPct && pkg.promoLabel && (
                    <div className="mt-0.5 text-xs font-medium text-slate-500">
                      {pkg.promoLabel}
                    </div>
                  )}
                </div>

                <p className="mt-2.5 text-xs text-slate-600 leading-relaxed">{pkg.description}</p>

                <ul className="mt-4 space-y-2.5 flex-1">
                  {pkg.bonusList.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs text-slate-700 leading-snug">
                      <Check className="w-4 h-4 text-[#14B8A6] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-6 pt-3 border-t border-slate-100 space-y-2">
                  {isOwned ? (
                    <button
                      type="button"
                      onClick={() => onStartOwned(pkg)}
                      className="w-full py-2.5 px-4 rounded-xl text-xs font-bold uppercase tracking-wide bg-[#22C55E] hover:bg-green-600 text-white transition-colors whitespace-nowrap"
                    >
                      Sudah Dimiliki · Mulai Try Out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectBuy(pkg)}
                      className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold uppercase tracking-wide transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                        isFeatured
                          ? 'bg-[#14B8A6] hover:bg-[#0D9488] text-white'
                          : 'border-2 border-[#14B8A6] text-[#0F766E] hover:bg-[#14B8A6] hover:text-white'
                      }`}
                    >
                      {pkg.promoPrice > 0 && <Lock className="w-3.5 h-3.5" />}
                      {pkg.promoPrice === 0 ? 'Mulai Gratis Sekarang' : 'Beli Sekarang'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setDetailPkg(pkg)}
                    className="w-full py-1.5 text-xs font-semibold text-slate-500 hover:text-[#2563EB] inline-flex items-center justify-center gap-1 transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Lihat Detail Paket
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Package Detail Modal */}
      {detailPkg && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0F172A]/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#14B8A6] uppercase tracking-wider">
                  {detailPkg.subtitle}
                </p>
                <h3 className="text-xl font-bold text-[#0F172A] mt-0.5">{detailPkg.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailPkg(null)}
                aria-label="Tutup detail paket"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500">Harga Paket (Pembelian Satu Kali)</div>
                <div className="text-2xl font-extrabold text-[#0F172A] tabular-nums">
                  {formatRupiah(detailPkg.promoPrice)}
                </div>
              </div>
              <div className="text-right text-xs text-slate-600">
                <div>Masa Berlaku: {detailPkg.isLifetime ? 'Selamanya' : `${detailPkg.validityDays} Hari`}</div>
                <div>Batas Pengerjaan: {detailPkg.maxAttempts === 0 ? 'Tanpa Batas' : `${detailPkg.maxAttempts}x`}</div>
              </div>
            </div>

            <p className="mt-4 text-sm text-slate-600 leading-relaxed">{detailPkg.description}</p>

            <div className="mt-4">
              <div className="text-xs font-bold text-[#0F172A] uppercase tracking-wide mb-2">
                Fasilitas yang Didapatkan
              </div>
              <ul className="space-y-2">
                {detailPkg.bonusList.map((b, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm text-slate-700">
                    <Check className="w-4 h-4 text-[#14B8A6] shrink-0" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDetailPkg(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = detailPkg;
                  setDetailPkg(null);
                  if (ownedPackageIds.includes(target.id)) {
                    onStartOwned(target);
                  } else {
                    onSelectBuy(target);
                  }
                }}
                className="px-5 py-2 rounded-xl text-sm font-semibold text-white bg-[#2563EB] hover:bg-blue-700"
              >
                {ownedPackageIds.includes(detailPkg.id)
                  ? 'Mulai Try Out'
                  : detailPkg.promoPrice === 0
                  ? 'Aktifkan Paket Gratis'
                  : 'Beli Paket Ini'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
