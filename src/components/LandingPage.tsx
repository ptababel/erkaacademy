import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileCheck2,
  Lock,
  Menu,
  MessageCircle,
  Play,
  Search,
  ShieldAlert,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_EXAMS, DEFAULT_FAQ } from '../data/seedData';
import {
  formatCountdownLongID,
  formatDurationID,
  formatScheduleRangeWIB,
  formatShortWIB,
  formatWIB,
  syncAkbarScheduleDescription,
} from '../utils/formatters';
import {
  buildRankedLeaderboardPage,
  getExamAccessWindowState,
  pickFeaturedAkbarExam,
  sortLeaderboardEntries,
} from '../utils/skdScoring';
import { PricingCatalog } from './PricingCatalog';
import type { LeaderboardEntry, PackageItem } from '../types';

interface LandingPageProps {
  onOpenAuth: (mode: 'login' | 'register') => void;
  onGoDashboard: () => void;
  onGoAdmin: () => void;
  onTryFreeCat: () => void;
  onTryAkbar?: () => void;
  serverOffsetMs?: number;
  onSelectBuyPackage: (pkg: PackageItem) => void;
}

export function LandingPage({
  onOpenAuth,
  onGoDashboard,
  onGoAdmin,
  onTryFreeCat,
  onTryAkbar,
  serverOffsetMs = 0,
  onSelectBuyPackage,
}: LandingPageProps) {
  const { user, role, packages, exams, entitlements, appSettings, testimonials } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);
  const [allLeaderboard, setAllLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [lbExamFilter, setLbExamFilter] = useState<string>('ALL');
  const [lbSearch, setLbSearch] = useState<string>('');
  const [lbPage, setLbPage] = useState<number>(1);
  const [nowMs, setNowMs] = useState<number>(() => Date.now() + serverOffsetMs);

  useEffect(() => {
    setNowMs(Date.now() + serverOffsetMs);
    const timer = setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => clearInterval(timer);
  }, [serverOffsetMs]);

  useEffect(() => {
    const q = query(
      collection(db, 'leaderboards'),
      orderBy('totalScore', 'desc'),
      limit(250)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as LeaderboardEntry);
        setAllLeaderboard(sortLeaderboardEntries(list));
      },
      () => {
        setAllLeaderboard([]);
      }
    );
    return () => unsub();
  }, []);

  const leaderboardPage = useMemo(
    () =>
      buildRankedLeaderboardPage(allLeaderboard, {
        examFilter: lbExamFilter,
        searchQuery: lbSearch,
        page: lbPage,
        pageSize: 10,
      }),
    [allLeaderboard, lbExamFilter, lbSearch, lbPage]
  );

  const uniqueLeaderboardExams = useMemo(() => {
    const map = new Map<string, string>();
    for (const ex of exams) {
      map.set(ex.id, ex.title);
    }
    for (const entry of allLeaderboard) {
      if (entry.examId && !map.has(entry.examId)) {
        map.set(entry.examId, entry.examTitle || entry.examId);
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [allLeaderboard, exams]);

  const ownedPackageIds = entitlements.map((e) => e.packageId);

  const akbarExam =
    pickFeaturedAkbarExam(exams, nowMs) ||
    pickFeaturedAkbarExam(DEFAULT_EXAMS, nowMs);
  const akbarWindow = akbarExam ? getExamAccessWindowState(akbarExam, nowMs) : null;

  const navLinks = [
    { label: 'Beranda', href: '#beranda' },
    { label: 'Try Out Akbar', href: '#tryout-akbar' },
    { label: 'Try Out SKD', href: '#tryout-skd' },
    { label: 'Bank Soal', href: '#bank-soal' },
    { label: 'Ranking', href: '#ranking' },
    { label: 'Paket Belajar', href: '#paket-belajar' },
  ];

  const advantages = [
    {
      title: 'Simulasi Menyerupai CAT CPNS',
      desc: 'Antarmuka navigasi 110 nomor soal 6 kolom, indikator warna status, dan alur pengerjaan menyerupai sistem CAT sesungguhnya.',
      icon: FileCheck2,
    },
    {
      title: 'Soal HOTS & Berbasis Field Report',
      desc: 'Rekonstruksi latihan sah berbasis kisi-kisi terbaru dan pengalaman peserta ujian terdahulu.',
      icon: BookOpen,
    },
    {
      title: 'Timer Ujian Real-Time Server',
      desc: 'Countdown 100 menit tersinkronisasi dengan deadline server sehingga tidak ter-reset meski browser ter-refresh.',
      icon: Clock,
    },
    {
      title: 'Nilai Otomatis & Passing Grade',
      desc: 'Evaluasi langsung skor TWK, TIU, TKP serta pemenuhan ambang batas simulasi begitu ujian selesai.',
      icon: BarChart3,
    },
    {
      title: 'Pembahasan Lengkap & Tips Cepat',
      desc: 'Kunci jawaban, bobot opsi TKP 1–5, penjelasan terstruktur, dan referensi peraturan resmi.',
      icon: CheckCircle2,
    },
    {
      title: 'Ranking Peserta Nasional',
      desc: 'Peringkat transparan berdasarkan skor tertinggi dan kecepatan pengerjaan pada percobaan pertama.',
      icon: Trophy,
    },
    {
      title: 'Harga Mulai Rp10.000',
      desc: 'Biaya terjangkau untuk seluruh kalangan pejuang ASN tanpa biaya tersembunyi.',
      icon: Award,
    },
    {
      title: 'Akses Selamanya Tanpa Langganan',
      desc: 'Pembelian satu kali untuk setiap paket pilihan Anda—tanpa tagihan berulang bulanan.',
      icon: Sparkles,
    },
  ];

  const waDigits = (appSettings.whatsappNumber || '6281234567890').replace(/\D/g, '');
  const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(
    'Halo Admin ERKA ACADEMY, saya ingin bertanya mengenai paket Try Out SKD CPNS.'
  )}`;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Optional Promo Top Strip */}
      {appSettings.promoBannerActive && appSettings.promoBannerText && (
        <div className="bg-[#0F172A] text-white text-xs py-2 px-4 text-center font-medium">
          {appSettings.promoBannerText}
        </div>
      )}

      {/* Sticky Navigation Header */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <a
            href="#beranda"
            className="inline-flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            <img
              src={appSettings.logoUrl || '/assets/aistudio/ERKA_Academy_Emblem_Badge_a25e44da.png'}
              alt={`Logo ${appSettings.appName}`}
              className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-200"
            />
            <span>{appSettings.appName}</span>
          </a>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600">
            {navLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                className="hover:text-[#2563EB] transition-colors whitespace-nowrap shrink-0"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="hidden md:flex items-center gap-2.5 shrink-0">
            {user ? (
              <>
                {(role === 'ADMIN' || role === 'SUPER_ADMIN') && (
                  <button
                    type="button"
                    onClick={onGoAdmin}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-[#0F172A] hover:bg-slate-50 whitespace-nowrap"
                  >
                    Panel Admin
                  </button>
                )}
                <button
                  type="button"
                  onClick={onGoDashboard}
                  className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold transition-colors whitespace-nowrap"
                >
                  Dashboard Peserta
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-[#0F172A] hover:bg-slate-100 transition-colors whitespace-nowrap"
                >
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold transition-colors whitespace-nowrap"
                >
                  Daftar Gratis
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Buka menu navigasi"
            className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-2">
            {navLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                onClick={() => setMobileMenuOpen(false)}
                className="block py-2 text-sm font-medium text-slate-700 hover:text-[#2563EB]"
              >
                {link.label}
              </a>
            ))}
            <div className="pt-3 border-t border-slate-200 flex flex-wrap gap-2">
              {user ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onGoDashboard();
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#2563EB] text-white text-xs font-bold"
                  >
                    Dashboard Peserta
                  </button>
                  {(role === 'ADMIN' || role === 'SUPER_ADMIN') && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onGoAdmin();
                      }}
                      className="py-2.5 px-4 rounded-xl border border-slate-300 text-xs font-bold"
                    >
                      Panel Admin
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenAuth('login');
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl border border-slate-300 text-xs font-bold"
                  >
                    Masuk
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenAuth('register');
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#2563EB] text-white text-xs font-bold"
                  >
                    Daftar Gratis
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section id="beranda" className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-bold uppercase tracking-wider text-[#14B8A6]">
              {appSettings.tagline}
            </p>
            <h1 className="mt-3 text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0F172A] leading-tight [text-wrap:balance]">
              Selangkah Lebih Dekat Menjadi ASN
            </h1>
            <p className="mt-4 text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
              Latihan simulasi CAT CPNS, soal HOTS berbasis Field Report, pembahasan lengkap, dan evaluasi kemampuan dalam satu platform.
            </p>

            <div className="mt-7 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={onTryFreeCat}
                className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-bold text-center transition-colors whitespace-nowrap"
              >
                Coba Try Out Gratis
              </button>
              <a
                href="#paket-belajar"
                className="w-full sm:w-auto px-6 py-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[#0F172A] text-sm font-bold text-center transition-colors whitespace-nowrap"
              >
                Lihat Paket Eksklusif
              </a>
            </div>

            <div className="mt-8 pt-6 border-t border-slate-200 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
              <span>110 Soal Standar SKD (TWK 30 · TIU 35 · TKP 45)</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span>Durasi 100 Menit Timer Server</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span>Akses Selamanya Mulai Rp10.000</span>
            </div>
          </div>

          <div className="lg:col-span-5 flex items-center">
            <div className="relative w-full aspect-[16/9] rounded-2xl overflow-hidden border border-slate-200 bg-white shadow-sm">
              <img
                src="/assets/aistudio/Friendly_Group_Portrait_in_Blue_Batik_Uniforms_6b067d37.png"
                alt="Peserta persiapan seleksi ASN di ERKA ACADEMY"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain object-bottom"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Try Out Akbar Se-Indonesia Event Section */}
      {akbarExam && akbarWindow && (
        <section id="tryout-akbar" className="bg-slate-900 text-white border-b border-slate-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-12">
            <div className="rounded-2xl border border-blue-500/30 bg-gradient-to-br from-[#0F172A] via-[#1E3A8A]/70 to-[#0F172A] p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-8 space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-teal-300">
                  Event Nasional Serentak · Gratis Se-Indonesia
                </p>
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  {akbarExam.title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-200 leading-relaxed max-w-2xl">
                  {syncAkbarScheduleDescription(
                    akbarExam.description,
                    akbarWindow.startAtMs,
                    akbarWindow.endAtMs
                  )}
                </p>
                <div className="pt-1 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-200">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarClock className="w-4 h-4 text-teal-300 shrink-0" />
                    <strong>Jadwal:</strong>{' '}
                    {formatScheduleRangeWIB(akbarWindow.startAtMs, akbarWindow.endAtMs)}
                  </span>
                  {akbarExam.requireTargetAgency && (
                    <span className="inline-flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-blue-300 shrink-0" />
                      <strong>Syarat Mulai:</strong> Wajib isi instansi CPNS tujuan
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-amber-300 shrink-0" />
                    <strong>{akbarExam.totalQuestions} Soal</strong> · {akbarExam.durationMinutes} Menit
                  </span>
                </div>
              </div>

              <div className="lg:col-span-4 bg-white/10 backdrop-blur-xs rounded-2xl border border-white/15 p-5 space-y-3.5 text-center">
                {akbarWindow.status === 'upcoming' ? (
                  <>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center justify-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      Akses Terkunci Sebelum Jadwal
                    </div>
                    <div
                      data-testid="akbar-countdown"
                      className="text-2xl sm:text-3xl font-extrabold font-mono-num text-white tabular-nums"
                    >
                      {formatCountdownLongID(akbarWindow.remainingToStartMs)}
                    </div>
                    <p className="text-[11px] text-slate-300">
                      Dibuka otomatis pada {formatWIB(akbarWindow.startAtMs)}
                    </p>
                    <button
                      type="button"
                      disabled
                      className="w-full py-3 px-4 rounded-xl bg-slate-700/70 text-slate-300 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-not-allowed border border-slate-600"
                    >
                      <Lock className="w-4 h-4" />
                      {akbarWindow.startAtMs
                        ? `Belum Bisa Diakses (${formatShortWIB(akbarWindow.startAtMs)})`
                        : 'Belum Bisa Diakses'}
                    </button>
                  </>
                ) : akbarWindow.status === 'open' ? (
                  <>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-teal-300">
                      Try Out Akbar Sedang Dibuka
                    </div>
                    <div
                      data-testid="akbar-countdown"
                      className="text-2xl sm:text-3xl font-extrabold font-mono-num text-white tabular-nums"
                    >
                      {formatCountdownLongID(akbarWindow.remainingToEndMs)}
                    </div>
                    <p className="text-[11px] text-slate-300">
                      Ditutup pada {formatWIB(akbarWindow.endAtMs)}
                    </p>
                    <button
                      type="button"
                      onClick={() => (onTryAkbar ? onTryAkbar() : onTryFreeCat())}
                      className="w-full py-3 px-4 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <Play className="w-4 h-4" />
                      Ikuti Try Out Akbar
                    </button>
                  </>
                ) : (
                  <>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                      Periode Event Berakhir
                    </div>
                    <p className="text-xs text-slate-300">
                      Pelaksanaan Try Out Akbar ditutup pada {formatWIB(akbarWindow.endAtMs)}.
                    </p>
                    <button
                      type="button"
                      disabled
                      className="w-full py-3 px-4 rounded-xl bg-slate-700/70 text-slate-300 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-not-allowed border border-slate-600"
                    >
                      <Lock className="w-4 h-4" />
                      Try Out Akbar Ditutup
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Keunggulan Produk */}
      <section id="tryout-skd" className="max-w-7xl mx-auto px-4 sm:px-6 py-14 lg:py-18">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
            Keunggulan Platform
          </p>
          <h2 className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight">
            Dirancang Mendekati Pengalaman Ujian CAT Sesungguhnya
          </h2>
        </div>

        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {advantages.map((adv) => {
            const Icon = adv.icon;
            return (
              <div
                key={adv.title}
                className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col"
              >
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2563EB] flex items-center justify-center mb-4">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-[#0F172A]">{adv.title}</h3>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">{adv.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Katalog Paket Try Out (Reference 2 layout) */}
      <section id="paket-belajar" className="bg-white border-y border-slate-200 py-14 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-bold uppercase tracking-wider text-[#14B8A6]">
              Paket Belajar & Try Out FR
            </p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight">
              Pilih Paket Try Out SKD Sesuai Kebutuhan Anda
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Pembelian satu kali tanpa langganan bulanan. Paket yang telah dibeli dapat diakses selamanya.
            </p>
          </div>

          <PricingCatalog
            packages={packages}
            ownedPackageIds={ownedPackageIds}
            onSelectBuy={onSelectBuyPackage}
            onStartOwned={() => onGoDashboard()}
          />
        </div>
      </section>

      {/* Bank Soal & Komposisi SKD */}
      <section id="bank-soal" className="max-w-7xl mx-auto px-4 sm:px-6 py-14 lg:py-18">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
              Struktur SKD Terstandar
            </p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight">
              Komposisi 110 Soal & Ambang Batas Simulasi
            </h2>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed">
              Setiap paket try out disusun mengikuti bobot dan passing grade SKD terbaru yang dapat disesuaikan oleh tim akademik. Tersedia pula fitur Drilling Soal per subtopik untuk melatih bagian terlemah Anda.
            </p>
            <button
              type="button"
              onClick={onTryFreeCat}
              className="mt-6 px-5 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold transition-colors"
            >
              Mulai Simulasi 110 Soal
            </button>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <div className="text-xs font-bold text-[#2563EB]">TWK</div>
              <div className="mt-1 text-2xl font-extrabold text-[#0F172A] tabular-nums">30 Soal</div>
              <div className="mt-1 text-xs text-slate-500">Passing Grade: 65 · Maks: 150</div>
              <p className="mt-3 text-xs text-slate-600 leading-relaxed">
                Nasionalisme, Integritas, Bela Negara, Pilar Negara, dan Bahasa Indonesia.
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <div className="text-xs font-bold text-[#14B8A6]">TIU</div>
              <div className="mt-1 text-2xl font-extrabold text-[#0F172A] tabular-nums">35 Soal</div>
              <div className="mt-1 text-xs text-slate-500">Passing Grade: 80 · Maks: 175</div>
              <p className="mt-3 text-xs text-slate-600 leading-relaxed">
                Verbal, Analogi, Silogisme, Numerik, Deret Angka, Perbandingan, dan Figural.
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <div className="text-xs font-bold text-[#F59E0B]">TKP</div>
              <div className="mt-1 text-2xl font-extrabold text-[#0F172A] tabular-nums">45 Soal</div>
              <div className="mt-1 text-xs text-slate-500">Passing Grade: 166 · Maks: 225</div>
              <p className="mt-3 text-xs text-slate-600 leading-relaxed">
                Pelayanan Publik, Jejaring Kerja, Sosial Budaya, TIK, Profesionalisme, dan Anti Radikalisme.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Ranking Peserta Nasional (Live Firestore data without PII) */}
      <section id="ranking" className="bg-white border-y border-slate-200 py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                Leaderboard Aktual · Semua Peserta
              </p>
              <h2 className="mt-1 text-2xl font-extrabold text-[#0F172A]">
                Ranking Peserta Try Out SKD
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                {leaderboardPage.totalBeforeSearch > 0
                  ? `Menampilkan 10 per halaman dari total ${leaderboardPage.totalBeforeSearch} entri ranking peserta (percobaan pertama yang valid tanpa data pribadi).`
                  : 'Peringkat dihitung dari percobaan pertama yang valid tanpa menampilkan data pribadi.'}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={lbSearch}
                  onChange={(e) => {
                    setLbSearch(e.target.value);
                    setLbPage(1);
                  }}
                  placeholder="Cari nama atau instansi..."
                  aria-label="Cari peserta di leaderboard"
                  className="w-full sm:w-56 pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs text-[#0F172A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                />
              </div>
              <select
                value={lbExamFilter}
                onChange={(e) => {
                  setLbExamFilter(e.target.value);
                  setLbPage(1);
                }}
                aria-label="Filter Try Out leaderboard"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-[#0F172A] bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
              >
                <option value="ALL">Semua Try Out ({allLeaderboard.length})</option>
                {uniqueLeaderboardExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              {allLeaderboard.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Belum ada peserta yang menyelesaikan simulasi try out. Jadilah peserta pertama yang mencatat skor pada papan peringkat!
                </div>
              ) : leaderboardPage.rows.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Tidak ada peserta yang cocok dengan filter atau pencarian tersebut.
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
                    <tr>
                      <th className="py-3 px-4">Peringkat</th>
                      <th className="py-3 px-4">Nama Peserta</th>
                      <th className="py-3 px-4">Try Out</th>
                      <th className="py-3 px-4 text-right">TWK</th>
                      <th className="py-3 px-4 text-right">TIU</th>
                      <th className="py-3 px-4 text-right">TKP</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4 text-right">Durasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leaderboardPage.rows.map(({ entry, rank }) => (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-bold tabular-nums text-[#0F172A]">#{rank}</td>
                        <td className="py-3 px-4 font-semibold text-[#0F172A]">
                          <div>{entry.displayName}</div>
                          {entry.targetAgency && (
                            <div className="text-[11px] font-normal text-slate-500">
                              {entry.targetAgency}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{entry.examTitle}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{entry.twkScore}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{entry.tiuScore}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{entry.tkpScore}</td>
                        <td className="py-3 px-4 text-right font-extrabold text-[#2563EB] tabular-nums">
                          {entry.totalScore}
                        </td>
                        <td className="py-3 px-4 text-right text-xs text-slate-500 tabular-nums">
                          {formatDurationID(entry.durationSeconds)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {leaderboardPage.totalFiltered > 0 && (
              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                <div data-testid="leaderboard-summary" className="tabular-nums">
                  Menampilkan{' '}
                  <strong>
                    {(leaderboardPage.currentPage - 1) * leaderboardPage.pageSize + 1}–
                    {(leaderboardPage.currentPage - 1) * leaderboardPage.pageSize +
                      leaderboardPage.rows.length}
                  </strong>{' '}
                  dari <strong>{leaderboardPage.totalFiltered}</strong> peserta
                  {leaderboardPage.totalPages > 1 &&
                    ` · Halaman ${leaderboardPage.currentPage} dari ${leaderboardPage.totalPages}`}
                </div>
                {leaderboardPage.totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={leaderboardPage.currentPage <= 1}
                      onClick={() => setLbPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Sebelumnya
                    </button>
                    <button
                      type="button"
                      disabled={leaderboardPage.currentPage >= leaderboardPage.totalPages}
                      onClick={() => setLbPage((p) => Math.min(leaderboardPage.totalPages, p + 1))}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1"
                    >
                      Berikutnya
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Testimoni Terverifikasi (Dikelola Admin) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
        <div className="max-w-2xl mb-8">
          <p className="text-xs font-bold uppercase tracking-wider text-[#14B8A6]">
            Testimoni Peserta
          </p>
          <h2 className="mt-1 text-2xl font-extrabold text-[#0F172A]">
            Pengalaman Belajar di ERKA ACADEMY
          </h2>
        </div>

        {testimonials.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-600">
            Testimoni peserta yang telah diverifikasi dan dipublikasikan oleh administrator akan tampil pada bagian ini. Kami tidak menampilkan testimoni atau angka kelulusan fiktif.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {testimonials.map((t) => (
              <div key={t.id} className="bg-white rounded-2xl border border-slate-200 p-5">
                <p className="text-sm text-slate-700 leading-relaxed">"{t.quote}"</p>
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <div className="text-sm font-bold text-[#0F172A]">{t.authorName}</div>
                  <div className="text-xs text-slate-500">{t.roleLabel}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* FAQ */}
      <section className="bg-white border-t border-slate-200 py-14">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <h2 className="text-2xl font-extrabold text-[#0F172A] text-center mb-8">
            Pertanyaan yang Sering Diajukan (FAQ)
          </h2>
          <div className="space-y-3">
            {DEFAULT_FAQ.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={idx} className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-semibold text-sm text-[#0F172A]"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Independent Platform Disclaimer & WhatsApp */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-[#F59E0B] shrink-0 mt-0.5" />
            <div className="text-xs text-slate-700 leading-relaxed">
              <strong className="text-[#0F172A]">Disclaimer Platform Independen:</strong> ERKA ACADEMY adalah platform latihan mandiri dan simulasi CAT CPNS swasta/independen. Aplikasi ini bukan merupakan aplikasi resmi Badan Kepegawaian Negara (BKN) ataupun instansi pemerintah manapun.
            </div>
          </div>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#22C55E] hover:bg-green-600 text-white text-xs font-bold transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4" />
            Hubungi Admin via WhatsApp
          </a>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#0F172A] text-slate-300 py-10 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-2.5 text-base font-extrabold text-white">
              <img
                src={appSettings.logoUrl || '/assets/aistudio/ERKA_Academy_Emblem_Badge_a25e44da.png'}
                alt={`Logo ${appSettings.appName}`}
                className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-700"
              />
              <span>{appSettings.appName}</span>
            </div>
            <p className="mt-2 text-xs text-slate-400 max-w-xl">{appSettings.footerText}</p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs font-medium">
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="hover:text-white transition-colors"
            >
              Kebijakan Privasi
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('terms')}
              className="hover:text-white transition-colors"
            >
              Syarat & Ketentuan
            </button>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              Kontak WhatsApp
            </a>
          </div>
        </div>
      </footer>

      {/* Privacy & Terms Modal */}
      {legalModal && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0F172A]/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold text-[#0F172A]">
                {legalModal === 'privacy' ? 'Kebijakan Privasi' : 'Syarat & Ketentuan'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="Tutup"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
              {legalModal === 'privacy'
                ? appSettings.privacyPolicy
                : appSettings.termsAndConditions}
            </p>
            <div className="mt-5 text-right">
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="px-4 py-2 rounded-xl bg-[#0F172A] text-white text-xs font-bold"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
