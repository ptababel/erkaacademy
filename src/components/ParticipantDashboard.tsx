import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  HelpCircle,
  History,
  Home,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Package,
  Play,
  RefreshCw,
  Search,
  Shield,
  ShoppingBag,
  Trophy,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useToast } from './Toast';
import {
  formatCountdownLongID,
  formatDurationID,
  formatRupiah,
  formatWIB,
  syncAkbarScheduleDescription,
} from '../utils/formatters';
import {
  buildRankedLeaderboardPage,
  CPNS_AGENCY_OPTIONS,
  getExamAccessWindowState,
  normalizeTargetAgency,
  pickFeaturedAkbarExam,
  sortLeaderboardEntries,
} from '../utils/skdScoring';
import { PricingCatalog } from './PricingCatalog';
import { DrillingView } from './DrillingView';
import { SEED_QUESTIONS_110 } from '../data/seedData';
import type {
  ExamConfig,
  ExamResult,
  LeaderboardEntry,
  OptionLetter,
  PackageItem,
  QuestionPublic,
  TransactionItem,
} from '../types';

export type ParticipantMenu =
  | 'dashboard'
  | 'tryout_gratis'
  | 'tryout_fr'
  | 'paket_saya'
  | 'drilling'
  | 'riwayat'
  | 'statistik'
  | 'ranking'
  | 'pembelian'
  | 'profil'
  | 'bantuan';

interface ParticipantDashboardProps {
  onGoHome: () => void;
  onGoAdmin: () => void;
  onStartExam: (exam: ExamConfig) => void;
  serverOffsetMs?: number;
  onViewResult: (payload: {
    result: ExamResult;
    questions: QuestionPublic[];
    answers: Record<string, OptionLetter | ''>;
  }) => void;
  onBuyPackage: (pkg: PackageItem) => void;
  onPayTransaction: (tx: TransactionItem) => void;
}

export function ParticipantDashboard({
  onGoHome,
  onGoAdmin,
  onStartExam,
  serverOffsetMs = 0,
  onViewResult,
  onBuyPackage,
  onPayTransaction,
}: ParticipantDashboardProps) {
  const {
    user,
    profile,
    role,
    entitlements,
    packages,
    exams,
    appSettings,
    hasExamAccess,
    hasPackageAccess,
    updateProfileData,
    resendVerificationEmail,
    refreshAuthUser,
    logout,
  } = useAuth();
  const { showToast } = useToast();

  const [activeMenu, setActiveMenu] = useState<ParticipantMenu>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [results, setResults] = useState<ExamResult[]>([]);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [lbExamFilter, setLbExamFilter] = useState<string>('ALL');
  const [lbSearch, setLbSearch] = useState<string>('');
  const [lbPage, setLbPage] = useState<number>(1);
  const [loadingData, setLoadingData] = useState(true);

  const [editName, setEditName] = useState(profile?.fullName || '');
  const [editWa, setEditWa] = useState(profile?.whatsapp || '');
  const [editAgencyPreset, setEditAgencyPreset] = useState<string>('');
  const [editAgencyCustom, setEditAgencyCustom] = useState<string>('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now() + serverOffsetMs);

  useEffect(() => {
    setNowMs(Date.now() + serverOffsetMs);
    const t = setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => clearInterval(t);
  }, [serverOffsetMs]);

  useEffect(() => {
    setEditName(profile?.fullName || '');
    setEditWa(profile?.whatsapp || '');
    const savedAgency = profile?.targetAgency || '';
    if (!savedAgency) {
      setEditAgencyPreset('');
      setEditAgencyCustom('');
    } else if (CPNS_AGENCY_OPTIONS.includes(savedAgency)) {
      setEditAgencyPreset(savedAgency);
      setEditAgencyCustom('');
    } else {
      setEditAgencyPreset('LAINNYA');
      setEditAgencyCustom(savedAgency);
    }
  }, [profile]);

  useEffect(() => {
    if (!user) return;
    setLoadingData(true);

    const unsubRes = onSnapshot(
      query(
        collection(db, 'exam_results'),
        where('userId', '==', user.uid),
        orderBy('completedAt', 'desc')
      ),
      (snap) => {
        setResults(snap.docs.map((d) => d.data() as ExamResult));
        setLoadingData(false);
      },
      () => {
        // Fallback query without composite index if index is still building
        getDocs(query(collection(db, 'exam_results'), where('userId', '==', user.uid)))
          .then((s) => setResults(s.docs.map((d) => d.data() as ExamResult)))
          .catch(() => {})
          .finally(() => setLoadingData(false));
      }
    );

    const unsubTx = onSnapshot(
      query(
        collection(db, 'transactions'),
        where('userId', '==', user.uid),
        orderBy('createdAt', 'desc')
      ),
      (snap) => setTransactions(snap.docs.map((d) => d.data() as TransactionItem)),
      () => {
        getDocs(query(collection(db, 'transactions'), where('userId', '==', user.uid)))
          .then((s) => setTransactions(s.docs.map((d) => d.data() as TransactionItem)))
          .catch(() => {});
      }
    );

    const unsubLb = onSnapshot(
      collection(db, 'leaderboards'),
      (snap) => {
        setLeaderboard(sortLeaderboardEntries(snap.docs.map((d) => d.data() as LeaderboardEntry)));
      },
      () => {}
    );

    return () => {
      unsubRes();
      unsubTx();
      unsubLb();
    };
  }, [user]);

  const ownedPackageIds = entitlements.map((e) => e.packageId);

  const stats = useMemo(() => {
    const completedCount = results.length;
    const avgScore =
      completedCount > 0
        ? Math.round(results.reduce((acc, r) => acc + r.totalScore, 0) / completedCount)
        : 0;
    const maxScore =
      completedCount > 0 ? Math.max(...results.map((r) => r.totalScore)) : 0;
    const avgTwk =
      completedCount > 0
        ? Math.round(results.reduce((acc, r) => acc + r.twkScore, 0) / completedCount)
        : 0;
    const avgTiu =
      completedCount > 0
        ? Math.round(results.reduce((acc, r) => acc + r.tiuScore, 0) / completedCount)
        : 0;
    const avgTkp =
      completedCount > 0
        ? Math.round(results.reduce((acc, r) => acc + r.tkpScore, 0) / completedCount)
        : 0;

    const weakTopicMap = new Map<string, { category: string; subcategory: string; accuracy: number }>();
    results.forEach((r) => {
      (r.weakTopics || []).forEach((w) => {
        const key = `${w.category}:${w.subcategory}`;
        if (!weakTopicMap.has(key)) weakTopicMap.set(key, w);
      });
    });

    return {
      availableCount: exams.filter((e) => hasExamAccess(e)).length,
      completedCount,
      avgScore,
      maxScore,
      avgTwk,
      avgTiu,
      avgTkp,
      weakTopics: Array.from(weakTopicMap.values()).slice(0, 5),
    };
  }, [exams, hasExamAccess, results]);

  const chartProgress = useMemo(() => {
    return [...results]
      .reverse()
      .slice(-10)
      .map((r, i) => ({
        label: `TO #${i + 1}`,
        Total: r.totalScore,
        TWK: r.twkScore,
        TIU: r.tiuScore,
        TKP: r.tkpScore,
      }));
  }, [results]);

  const handleActivateFreePackage = async (pkg: PackageItem) => {
    if (!user) return;
    if (!user.emailVerified) {
      showToast('Verifikasi email Anda terlebih dahulu.', 'warning');
      return;
    }
    try {
      const entId = `${user.uid}_${pkg.id}`;
      await setDoc(doc(db, 'user_entitlements', entId), {
        id: entId,
        userId: user.uid,
        packageId: pkg.id,
        packageTitle: pkg.title,
        examIds: pkg.tryOutIds,
        isLifetime: true,
        maxAttempts: pkg.maxAttempts,
        grantedAt: serverTimestamp(),
        grantedBy: 'free_claim',
      });
      showToast('Paket Gratis berhasil diaktifkan!', 'success');
      const freeExam = exams.find((e) => e.isFree) || exams[0];
      if (freeExam) onStartExam(freeExam);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'user_entitlements');
    }
  };

  const handleOpenPastResult = async (res: ExamResult) => {
    const seedPubMap = new Map<string, QuestionPublic>(
      SEED_QUESTIONS_110.map(({ privateAnswer: _p, ...pub }) => [pub.id, pub])
    );

    const fsPubMap = new Map<string, QuestionPublic>();
    try {
      const qSnap = await getDocs(
        query(collection(db, 'questions'), where('status', '==', 'published'))
      );
      qSnap.docs.forEach((d) => {
        const q = d.data() as QuestionPublic;
        fsPubMap.set(q.id, q);
      });
    } catch {
      // Fallback to seedPubMap
    }

    let userAns: Record<string, OptionLetter | ''> = {};
    let attemptOrder: string[] = [];
    try {
      const attSnap = await getDocs(
        query(collection(db, 'exam_attempts'), where('id', '==', res.attemptId))
      );
      if (!attSnap.empty) {
        const attData = attSnap.docs[0].data();
        userAns = attData.answers || {};
        if (Array.isArray(attData.questionOrder)) {
          attemptOrder = attData.questionOrder;
        }
      }
    } catch {
      // ignore
    }

    const examObj = exams.find((e) => e.id === res.examId);
    const qIds =
      attemptOrder.length > 0
        ? attemptOrder
        : examObj?.questionIds && examObj.questionIds.length > 0
          ? examObj.questionIds
          : Array.from(fsPubMap.size > 0 ? fsPubMap.keys() : seedPubMap.keys());
    const qs = qIds
      .map((id) => fsPubMap.get(id) || seedPubMap.get(id))
      .filter(Boolean) as QuestionPublic[];

    onViewResult({ result: res, questions: qs, answers: userAns });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) {
      showToast('Nama lengkap tidak boleh kosong.', 'warning');
      return;
    }
    const nextAgency =
      editAgencyPreset === 'LAINNYA'
        ? normalizeTargetAgency(editAgencyCustom)
        : normalizeTargetAgency(editAgencyPreset);
    setSavingProfile(true);
    try {
      await updateProfileData({
        fullName: editName,
        whatsapp: editWa,
        targetAgency: nextAgency,
      });
      showToast('Profil & instansi tujuan CPNS berhasil diperbarui.', 'success');
    } finally {
      setSavingProfile(false);
    }
  };

  const menuItems: { id: ParticipantMenu; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'tryout_gratis', label: 'Try Out Gratis', icon: Play },
    { id: 'tryout_fr', label: 'Try Out Eksklusif FR', icon: Award },
    { id: 'paket_saya', label: 'Paket Saya', icon: Package },
    { id: 'drilling', label: 'Drilling Soal', icon: BookOpen },
    { id: 'riwayat', label: 'Riwayat Ujian', icon: History },
    { id: 'statistik', label: 'Statistik Nilai', icon: BarChart3 },
    { id: 'ranking', label: 'Ranking Nasional', icon: Trophy },
    { id: 'pembelian', label: 'Pembelian', icon: ShoppingBag },
    { id: 'profil', label: 'Profil Saya', icon: UserIcon },
    { id: 'bantuan', label: 'Bantuan', icon: HelpCircle },
  ];

  const freeExams = exams.filter((e) => e.isFree);
  const frExams = exams.filter((e) => !e.isFree);

  const filteredLeaderboard = useMemo(() => {
    if (lbExamFilter === 'ALL') return leaderboard;
    return leaderboard.filter((l) => l.examId === lbExamFilter);
  }, [lbExamFilter, leaderboard]);

  const waDigits = (appSettings.whatsappNumber || '6281234567890').replace(/\D/g, '');
  const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(
    `Halo Admin ERKA ACADEMY, saya ${profile?.fullName || ''} ingin menanyakan kendala pada dashboard peserta.`
  )}`;

  const renderExamCard = (ex: ExamConfig) => {
    const unlocked = hasExamAccess(ex);
    const parentPkg = packages.find((p) => p.id === ex.packageId);
    const usedCount = results.filter((r) => r.examId === ex.id).length;
    const isAdminUser = role === 'ADMIN' || role === 'SUPER_ADMIN';
    const remaining = ex.maxAttempts > 0 ? Math.max(0, ex.maxAttempts - usedCount) : null;
    const exhausted = !isAdminUser && ex.maxAttempts > 0 && remaining === 0;
    const windowState = getExamAccessWindowState(ex, nowMs);
    const scheduleLocked = windowState.status !== 'open';
    const isAkbar = ex.examType === 'SKD_AKBAR' || ex.id.startsWith('exam_tryout_akbar_');

    return (
      <div
        key={ex.id}
        className={`bg-white rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
          isAkbar ? 'border-blue-300 ring-1 ring-blue-100' : 'border-slate-200'
        }`}
      >
        <div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#2563EB]">
              {isAkbar
                ? 'Try Out Akbar Se-Indonesia'
                : ex.isFree
                  ? 'Try Out Gratis'
                  : 'Eksklusif FR'}{' '}
              · {ex.totalQuestions} Soal
            </span>
            <span className="text-slate-500">{ex.durationMinutes} Menit</span>
          </div>
          <h3 className="mt-2 text-base font-bold text-[#0F172A]">{ex.title}</h3>
          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
            {isAkbar
              ? syncAkbarScheduleDescription(ex.description, ex.startAtMs, ex.endAtMs)
              : ex.description}
          </p>

          {(ex.startAtMs || ex.endAtMs) && (
            <div
              className={`mt-3 p-2.5 rounded-xl border text-[11px] space-y-1 ${
                windowState.status === 'upcoming'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : windowState.status === 'ended'
                    ? 'bg-slate-100 border-slate-200 text-slate-600'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {ex.startAtMs ? formatWIB(ex.startAtMs) : 'Sekarang'} –{' '}
                  {ex.endAtMs ? formatWIB(ex.endAtMs) : 'Selesai'}
                </span>
              </div>
              {windowState.status === 'upcoming' && (
                <div className="font-mono-num">
                  Dibuka dalam: <strong>{formatCountdownLongID(windowState.remainingToStartMs)}</strong>
                </div>
              )}
              {windowState.status === 'open' && windowState.endAtMs && (
                <div className="font-mono-num">
                  Sisa waktu event: <strong>{formatCountdownLongID(windowState.remainingToEndMs)}</strong>
                </div>
              )}
            </div>
          )}

          {ex.requireTargetAgency && (
            <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB]">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              Wajib pilih instansi tujuan CPNS sebelum mulai
            </div>
          )}

          <div className="mt-3 text-[11px] text-slate-500 space-y-0.5">
            <div>
              Passing Grade: TWK {ex.passingGradeTwk} · TIU {ex.passingGradeTiu} · TKP{' '}
              {ex.passingGradeTkp}
            </div>
            <div>
              Kesempatan:{' '}
              <strong className="text-[#0F172A]">
                {ex.maxAttempts > 0
                  ? `${usedCount}/${ex.maxAttempts}x terpakai (sisa ${remaining}x)`
                  : 'Tanpa Batas'}
              </strong>
            </div>
          </div>
        </div>

        {unlocked ? (
          <button
            type="button"
            disabled={exhausted || scheduleLocked}
            onClick={() => onStartExam(ex)}
            className="w-full py-2.5 px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            {scheduleLocked ? <Lock className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {windowState.status === 'upcoming'
              ? `Terkunci (${formatCountdownLongID(windowState.remainingToStartMs)})`
              : windowState.status === 'ended'
                ? 'Periode Try Out Berakhir'
                : exhausted
                  ? `Batas ${ex.maxAttempts}x Pengerjaan Tercapai`
                  : ex.maxAttempts > 0 && !isAdminUser
                    ? `Mulai Try Out (Sisa ${remaining}x)`
                    : 'Mulai Try Out'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (parentPkg) onBuyPackage(parentPkg);
              else setActiveMenu('tryout_fr');
            }}
            className="w-full py-2.5 px-4 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[#0F172A] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Lock className="w-3.5 h-3.5 text-[#F59E0B]" />
            Beli Paket {parentPkg ? `(${formatRupiah(parentPkg.promoPrice)})` : ''}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-[#0F172A] text-slate-200 flex-col justify-between sticky top-0 h-screen">
        <div className="overflow-y-auto">
          <div className="h-16 px-5 border-b border-slate-800 flex items-center justify-between">
            <button
              type="button"
              onClick={onGoHome}
              className="inline-flex items-center gap-2.5 text-base font-extrabold text-white tracking-tight text-left"
            >
              <img
                src={appSettings.logoUrl || '/assets/aistudio/ERKA_Academy_Emblem_Badge_a25e44da.png'}
                alt={`Logo ${appSettings.appName}`}
                className="w-8 h-8 rounded-full object-cover shrink-0 border border-slate-700"
              />
              <span className="truncate">{appSettings.appName}</span>
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {menuItems.map((m) => {
              const Icon = m.icon;
              const active = activeMenu === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setActiveMenu(m.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{m.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-slate-800 space-y-1">
          {(role === 'ADMIN' || role === 'SUPER_ADMIN') && (
            <button
              type="button"
              onClick={onGoAdmin}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-[#14B8A6] hover:bg-slate-800"
            >
              <Shield className="w-4 h-4" />
              <span>Dashboard Admin</span>
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-red-400 hover:bg-slate-800"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-[#0F172A]/60 flex">
          <div className="w-64 bg-[#0F172A] text-white h-full flex flex-col justify-between p-4 overflow-y-auto">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <span className="inline-flex items-center gap-2 font-extrabold">
                  <img
                    src={appSettings.logoUrl || '/assets/aistudio/ERKA_Academy_Emblem_Badge_a25e44da.png'}
                    alt={`Logo ${appSettings.appName}`}
                    className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-700"
                  />
                  <span>{appSettings.appName}</span>
                </span>
                <button type="button" onClick={() => setSidebarOpen(false)} aria-label="Tutup menu">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="mt-4 space-y-1">
                {menuItems.map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setActiveMenu(m.id);
                        setSidebarOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold ${
                        activeMenu === m.id ? 'bg-[#2563EB] text-white' : 'text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <div className="pt-4 border-t border-slate-800 space-y-2">
              {(role === 'ADMIN' || role === 'SUPER_ADMIN') && (
                <button
                  type="button"
                  onClick={onGoAdmin}
                  className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-[#14B8A6]"
                >
                  <Shield className="w-4 h-4" />
                  <span>Dashboard Admin</span>
                </button>
              )}
              <button
                type="button"
                onClick={logout}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-red-400"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Buka menu"
              className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-extrabold text-[#0F172A] truncate">
              {menuItems.find((m) => m.id === activeMenu)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onGoHome}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <Home className="w-3.5 h-3.5" />
              Beranda
            </button>
            <div className="hidden sm:block text-right">
              <div className="text-xs font-bold text-[#0F172A]">
                {profile?.fullName || user?.displayName || 'Peserta'}
              </div>
              <div className="text-[11px] text-slate-500">{role}</div>
            </div>
          </div>
        </header>

        <main className="p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
          {/* Email Verification Alert for Email/Password accounts */}
          {user && !user.emailVerified && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-amber-900">
                <strong>Email Anda belum diverifikasi.</strong> Silakan klik tautan verifikasi yang telah dikirim ke <strong>{user.email}</strong> agar dapat mengikuti ujian dan melakukan pembelian paket.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    await resendVerificationEmail();
                    showToast('Email verifikasi dikirim ulang.', 'success');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold"
                >
                  Kirim Ulang
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await refreshAuthUser();
                    showToast('Status verifikasi diperbarui.', 'info');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-bold inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh Status
                </button>
              </div>
            </div>
          )}

          {activeMenu === 'dashboard' && (
            <>
              {/* Greeting Banner */}
              <div className="bg-gradient-to-r from-[#0F172A] to-[#1E3A8A] rounded-2xl p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-teal-300">
                    {appSettings.tagline}
                  </p>
                  <h2 className="mt-1 text-xl sm:text-2xl font-extrabold">
                    Halo, {profile?.fullName || user?.displayName || 'Pejuang ASN'}!
                  </h2>
                  <p className="mt-1 text-xs text-slate-300">
                    Pantau perkembangan skor SKD Anda dan kerjakan simulasi CAT secara berkala.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveMenu('tryout_gratis')}
                  className="px-5 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-white text-xs font-bold whitespace-nowrap self-start sm:self-center"
                >
                  Mulai Try Out Sekarang
                </button>
              </div>

              {/* 4 KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Try Out Tersedia</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#0F172A] tabular-nums">
                    {stats.availableCount}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Try Out Selesai</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#14B8A6] tabular-nums">
                    {stats.completedCount}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Rata-Rata Nilai</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#2563EB] tabular-nums">
                    {stats.avgScore}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Nilai Tertinggi</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#22C55E] tabular-nums">
                    {stats.maxScore}
                  </div>
                </div>
              </div>

              {/* Capability Chart & TWK/TIU/TKP Average */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5">
                  <h3 className="text-sm font-bold text-[#0F172A] mb-4">
                    Grafik Perkembangan Kemampuan
                  </h3>
                  {loadingData ? (
                    <div className="h-56 rounded-xl bg-slate-100 animate-pulse" />
                  ) : chartProgress.length === 0 ? (
                    <div className="h-56 flex items-center justify-center text-xs text-slate-500 text-center px-4">
                      Belum ada riwayat pengerjaan ujian. Selesaikan Try Out Gratis untuk melihat grafik perkembangan nilai Anda.
                    </div>
                  ) : (
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartProgress}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} domain={[0, 550]} />
                          <Tooltip />
                          <Line type="monotone" dataKey="Total" stroke="#2563EB" strokeWidth={3} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                  <h3 className="text-sm font-bold text-[#0F172A]">Rata-Rata TWK, TIU & TKP</h3>
                  <div className="space-y-3 text-xs">
                    <div>
                      <div className="flex justify-between font-semibold mb-1">
                        <span>TWK (PG 65 / 150)</span>
                        <span className="tabular-nums">{stats.avgTwk}</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-[#2563EB]"
                          style={{ width: `${Math.min(100, (stats.avgTwk / 150) * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between font-semibold mb-1">
                        <span>TIU (PG 80 / 175)</span>
                        <span className="tabular-nums">{stats.avgTiu}</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-[#14B8A6]"
                          style={{ width: `${Math.min(100, (stats.avgTiu / 175) * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between font-semibold mb-1">
                        <span>TKP (PG 166 / 225)</span>
                        <span className="tabular-nums">{stats.avgTkp}</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-[#F59E0B]"
                          style={{ width: `${Math.min(100, (stats.avgTkp / 225) * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100">
                    <div className="text-xs font-bold text-[#0F172A] mb-2">
                      Rekomendasi Materi Belajar
                    </div>
                    {stats.weakTopics.length > 0 ? (
                      <ul className="space-y-1.5 text-xs text-slate-600">
                        {stats.weakTopics.map((t, i) => (
                          <li key={i} className="flex justify-between">
                            <span>
                              {t.category} · {t.subcategory}
                            </span>
                            <span className="font-bold text-[#EF4444]">{t.accuracy}%</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-500">
                        Kerjakan Try Out atau Drilling untuk mendapatkan analisis topik terlemah.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Active Packages & Latest Try Outs */}
              <div className="space-y-4">
                <h3 className="text-base font-extrabold text-[#0F172A]">
                  Try Out Terbaru & Paket Eksklusif
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {(() => {
                    const featuredAkbar = pickFeaturedAkbarExam(exams, nowMs);
                    const ordered = featuredAkbar
                      ? [featuredAkbar, ...exams.filter((e) => e.id !== featuredAkbar.id)]
                      : exams;
                    return ordered.slice(0, 6).map(renderExamCard);
                  })()}
                </div>
              </div>
            </>
          )}

          {activeMenu === 'tryout_gratis' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-base font-extrabold text-[#0F172A]">Try Out SKD Gratis</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Simulasi lengkap 110 soal (TWK 30, TIU 35, TKP 45) dengan waktu 100 menit.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {freeExams.map(renderExamCard)}
              </div>
            </div>
          )}

          {activeMenu === 'tryout_fr' && (
            <div className="space-y-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-base font-extrabold text-[#0F172A]">Try Out Eksklusif FR</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Soal latihan HOTS berbasis Field Report dengan pembahasan mendalam dan akses selamanya.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {frExams.map(renderExamCard)}
              </div>
              <div className="pt-4">
                <h3 className="text-base font-extrabold text-[#0F172A] mb-4">
                  Katalog Paket FR Tersedia
                </h3>
                <PricingCatalog
                  packages={packages}
                  ownedPackageIds={ownedPackageIds}
                  onSelectBuy={(pkg) =>
                    pkg.promoPrice === 0 ? handleActivateFreePackage(pkg) : onBuyPackage(pkg)
                  }
                  onStartOwned={() => setActiveMenu('paket_saya')}
                />
              </div>
            </div>
          )}

          {activeMenu === 'paket_saya' && (
            <div className="space-y-5">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-base font-extrabold text-[#0F172A]">Paket Saya</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Seluruh paket yang telah aktif pada akun Anda dapat diakses kapan saja tanpa langganan.
                </p>
              </div>

              {entitlements.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
                  <Package className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                  <h3 className="text-sm font-bold text-[#0F172A]">Belum Ada Paket Premium Aktif</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Anda masih bisa mengerjakan Try Out Gratis atau membeli Paket FR mulai Rp10.000.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveMenu('tryout_fr')}
                    className="mt-4 px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-bold"
                  >
                    Lihat Paket Belajar
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {entitlements.map((ent) => (
                    <div
                      key={ent.id}
                      className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-[#22C55E] inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Aktif ({ent.isLifetime ? 'Akses Selamanya' : 'Terbatas'})
                          </span>
                          <span className="text-slate-500">
                            Diaktifkan {formatWIB(ent.grantedAt)}
                          </span>
                        </div>
                        <h3 className="mt-2 text-lg font-bold text-[#0F172A]">
                          {ent.packageTitle}
                        </h3>
                        <div className="mt-3 space-y-2">
                          {exams
                            .filter(
                              (ex) =>
                                ex.packageId === ent.packageId ||
                                (ent.examIds || []).includes(ex.id)
                            )
                            .map((ex) => (
                              <div
                                key={ex.id}
                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                              >
                                <span className="font-semibold text-[#0F172A] truncate">
                                  {ex.title}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onStartExam(ex)}
                                  className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white font-bold shrink-0"
                                >
                                  Mulai
                                </button>
                              </div>
                            ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeMenu === 'drilling' && <DrillingView />}

          {activeMenu === 'riwayat' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <div className="p-5 border-b border-slate-200">
                <h2 className="text-base font-extrabold text-[#0F172A]">Riwayat Ujian</h2>
              </div>
              {results.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada riwayat ujian selesai.
                </div>
              ) : (
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
                    <tr>
                      <th className="py-3 px-4">Try Out</th>
                      <th className="py-3 px-4">Tanggal</th>
                      <th className="py-3 px-4 text-right">TWK</th>
                      <th className="py-3 px-4 text-right">TIU</th>
                      <th className="py-3 px-4 text-right">TKP</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4">Status PG</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {results.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 px-4 font-semibold text-[#0F172A]">{r.examTitle}</td>
                        <td className="py-3 px-4 text-xs text-slate-500">
                          {formatWIB(r.completedAt)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">{r.twkScore}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{r.tiuScore}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{r.tkpScore}</td>
                        <td className="py-3 px-4 text-right font-extrabold text-[#2563EB] tabular-nums">
                          {r.totalScore}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-xs font-bold ${
                              r.passedPassingGrade ? 'text-[#22C55E]' : 'text-[#F59E0B]'
                            }`}
                          >
                            {r.passedPassingGrade ? 'Memenuhi PG' : 'Belum Memenuhi'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleOpenPastResult(r)}
                            className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold"
                          >
                            Hasil & Pembahasan
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeMenu === 'statistik' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="text-xs text-slate-500">Rata-rata TWK</div>
                  <div className="mt-1 text-3xl font-extrabold text-[#2563EB] tabular-nums">
                    {stats.avgTwk}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="text-xs text-slate-500">Rata-rata TIU</div>
                  <div className="mt-1 text-3xl font-extrabold text-[#14B8A6] tabular-nums">
                    {stats.avgTiu}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="text-xs text-slate-500">Rata-rata TKP</div>
                  <div className="mt-1 text-3xl font-extrabold text-[#F59E0B] tabular-nums">
                    {stats.avgTkp}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h3 className="text-sm font-bold text-[#0F172A] mb-4">
                  Tren Skor TWK, TIU, TKP & Total
                </h3>
                {chartProgress.length === 0 ? (
                  <p className="text-xs text-slate-500 py-10 text-center">
                    Belum ada data statistik ujian.
                  </p>
                ) : (
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartProgress}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="Total" stroke="#0F172A" strokeWidth={2.5} />
                        <Line type="monotone" dataKey="TWK" stroke="#2563EB" strokeWidth={2} />
                        <Line type="monotone" dataKey="TIU" stroke="#14B8A6" strokeWidth={2} />
                        <Line type="monotone" dataKey="TKP" stroke="#F59E0B" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeMenu === 'ranking' && (() => {
            const lbPageData = buildRankedLeaderboardPage(leaderboard, {
              examFilter: lbExamFilter,
              searchQuery: lbSearch,
              page: lbPage,
              pageSize: 10,
            });
            const myRankIdx = filteredLeaderboard.findIndex((e) => e.userId === user?.uid);
            return (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-extrabold text-[#0F172A]">
                      Leaderboard Aktual · Ranking Semua Peserta
                    </h2>
                    <p className="text-xs text-slate-500">
                      Menampilkan 10 per halaman dari total {lbPageData.totalBeforeSearch} entri
                      (Nilai tertinggi · Durasi tercepat).
                      {myRankIdx >= 0 && (
                        <span className="ml-1.5 font-bold text-[#2563EB]">
                          Peringkat Anda: #{myRankIdx + 1} dari {filteredLeaderboard.length}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={lbSearch}
                        onChange={(e) => {
                          setLbSearch(e.target.value);
                          setLbPage(1);
                        }}
                        placeholder="Cari nama / instansi..."
                        aria-label="Cari peserta di ranking nasional"
                        className="w-full sm:w-48 pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                      />
                    </div>
                    <select
                      value={lbExamFilter}
                      onChange={(e) => {
                        setLbExamFilter(e.target.value);
                        setLbPage(1);
                      }}
                      className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                    >
                      <option value="ALL">Semua Try Out</option>
                      {exams.map((ex) => (
                        <option key={ex.id} value={ex.id}>
                          {ex.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  {lbPageData.rows.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Belum ada data ranking yang cocok untuk filter atau pencarian ini.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
                        <tr>
                          <th className="py-3 px-4">Rank</th>
                          <th className="py-3 px-4">Nama Tampilan</th>
                          <th className="py-3 px-4">Try Out</th>
                          <th className="py-3 px-4 text-right">TWK</th>
                          <th className="py-3 px-4 text-right">TIU</th>
                          <th className="py-3 px-4 text-right">TKP</th>
                          <th className="py-3 px-4 text-right">Total</th>
                          <th className="py-3 px-4 text-right">Durasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {lbPageData.rows.map(({ entry: e, rank }) => (
                          <tr
                            key={e.id}
                            className={e.userId === user?.uid ? 'bg-blue-50/70' : ''}
                          >
                            <td className="py-3 px-4 font-bold tabular-nums">#{rank}</td>
                            <td className="py-3 px-4 font-semibold text-[#0F172A]">
                              <div>
                                {e.displayName} {e.userId === user?.uid ? '(Anda)' : ''}
                              </div>
                              {e.targetAgency && (
                                <div className="text-[11px] font-normal text-slate-500">
                                  {e.targetAgency}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600">{e.examTitle}</td>
                            <td className="py-3 px-4 text-right tabular-nums">{e.twkScore}</td>
                            <td className="py-3 px-4 text-right tabular-nums">{e.tiuScore}</td>
                            <td className="py-3 px-4 text-right tabular-nums">{e.tkpScore}</td>
                            <td className="py-3 px-4 text-right font-extrabold text-[#2563EB] tabular-nums">
                              {e.totalScore}
                            </td>
                            <td className="py-3 px-4 text-right text-xs text-slate-500 tabular-nums">
                              {formatDurationID(e.durationSeconds)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
                {lbPageData.totalFiltered > 0 && (
                  <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                    <div className="tabular-nums">
                      Menampilkan{' '}
                      <strong>
                        {(lbPageData.currentPage - 1) * lbPageData.pageSize + 1}–
                        {(lbPageData.currentPage - 1) * lbPageData.pageSize + lbPageData.rows.length}
                      </strong>{' '}
                      dari <strong>{lbPageData.totalFiltered}</strong> peserta
                      {lbPageData.totalPages > 1 &&
                        ` · Halaman ${lbPageData.currentPage} dari ${lbPageData.totalPages}`}
                    </div>
                    {lbPageData.totalPages > 1 && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={lbPageData.currentPage <= 1}
                          onClick={() => setLbPage((p) => Math.max(1, p - 1))}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          Sebelumnya
                        </button>
                        <button
                          type="button"
                          disabled={lbPageData.currentPage >= lbPageData.totalPages}
                          onClick={() => setLbPage((p) => Math.min(lbPageData.totalPages, p + 1))}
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
            );
          })()}

          {activeMenu === 'pembelian' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-[#0F172A]">Riwayat Pembelian</h2>
                  <p className="text-xs text-slate-500">
                    Kelola tagihan dan unggah bukti transfer / QRIS Anda.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveMenu('tryout_fr')}
                  className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-bold"
                >
                  Beli Paket Baru
                </button>
              </div>
              {transactions.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada transaksi pembelian paket.
                </div>
              ) : (
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
                    <tr>
                      <th className="py-3 px-4">Invoice</th>
                      <th className="py-3 px-4">Paket</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Tanggal</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-3 px-4 font-mono-num font-bold text-xs">
                          {tx.invoiceCode}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#0F172A]">
                          {tx.packageTitle}
                        </td>
                        <td className="py-3 px-4 text-right font-bold tabular-nums">
                          {formatRupiah(tx.finalPrice)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-xs font-bold ${
                              tx.status === 'Paid'
                                ? 'text-[#22C55E]'
                                : tx.status === 'Rejected'
                                ? 'text-[#EF4444]'
                                : 'text-[#F59E0B]'
                            }`}
                          >
                            {tx.status}
                          </span>
                          {tx.rejectionReason && (
                            <div className="text-[11px] text-[#EF4444]">
                              Alasan: {tx.rejectionReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500">
                          {formatWIB(tx.createdAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {tx.status === 'Pending Payment' && (
                            <button
                              type="button"
                              onClick={() => onPayTransaction(tx)}
                              className="px-3 py-1.5 rounded-lg bg-[#14B8A6] text-white text-xs font-bold inline-flex items-center gap-1"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              Bayar / Upload Bukti
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeMenu === 'profil' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-xl">
              <h2 className="text-base font-extrabold text-[#0F172A]">Profil Saya</h2>
              <form onSubmit={handleSaveProfile} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    disabled
                    value={user?.email || ''}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-sm text-slate-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nama Lengkap
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nomor WhatsApp
                  </label>
                  <input
                    type="tel"
                    value={editWa}
                    onChange={(e) => setEditWa(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Instansi Tujuan CPNS
                  </label>
                  <select
                    value={editAgencyPreset}
                    onChange={(e) => setEditAgencyPreset(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="">-- Pilih Instansi CPNS --</option>
                    {CPNS_AGENCY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                    <option value="LAINNYA">Lainnya (Tulis Nama Instansi)</option>
                  </select>
                  {editAgencyPreset === 'LAINNYA' && (
                    <input
                      type="text"
                      value={editAgencyCustom}
                      onChange={(e) => setEditAgencyCustom(e.target.value)}
                      placeholder="Contoh: Kementerian Agraria dan Tata Ruang / Pemkab..."
                      maxLength={120}
                      className="mt-2 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                  )}
                </div>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold"
                >
                  {savingProfile ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </form>
            </div>
          )}

          {activeMenu === 'bantuan' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 max-w-2xl">
              <h2 className="text-base font-extrabold text-[#0F172A]">Pusat Bantuan Peserta</h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Jika mengalami kendala terkait verifikasi pembayaran, akses paket try out, atau teknis ujian CAT, tim admin kami siap membantu melalui WhatsApp.
              </p>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#22C55E] hover:bg-green-600 text-white text-xs font-bold"
              >
                <MessageCircle className="w-4 h-4" />
                Chat Admin via WhatsApp
              </a>
              <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                  <FileText className="w-3.5 h-3.5" />
                  Catatan Teknis CAT
                </div>
                <p>
                  Timer ujian berjalan mengikuti deadline server. Jika browser tertutup, Anda tetap dapat melanjutkan ujian selama batas waktu belum berakhir.
                </p>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
