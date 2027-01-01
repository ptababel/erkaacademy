/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { LogOut, MessageCircle, ShieldAlert, Wrench } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider, useToast } from './components/Toast';
import { LandingPage } from './components/LandingPage';
import { ParticipantDashboard } from './components/ParticipantDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { CatExamInterface } from './components/CatExamInterface';
import { ExamResultView } from './components/ExamResultView';
import { AuthModal } from './components/AuthModal';
import { CheckoutModal } from './components/CheckoutModal';
import { DEFAULT_EXAMS } from './data/seedData';
import { formatWIB } from './utils/formatters';
import { getExamAccessWindowState, pickFeaturedAkbarExam } from './utils/skdScoring';
import type {
  ExamConfig,
  ExamResult,
  OptionLetter,
  PackageItem,
  QuestionPrivateAnswer,
  QuestionPublic,
  TransactionItem,
} from './types';

type AppView = 'landing' | 'dashboard' | 'admin' | 'exam' | 'results';

interface CompletedExamPayload {
  result: ExamResult;
  questions: QuestionPublic[];
  answers: Record<string, OptionLetter | ''>;
  demoPrivateMap?: Record<string, QuestionPrivateAnswer>;
}

function getInitialViewFromLocation(): { view: AppView; autostart: boolean } {
  if (typeof window === 'undefined') return { view: 'landing', autostart: false };
  const params = new URLSearchParams(window.location.search);
  if (params.get('autostart') === '1') {
    return { view: 'landing', autostart: true };
  }
  const path = window.location.pathname;
  if (path.startsWith('/admin')) return { view: 'admin', autostart: false };
  if (path.startsWith('/dashboard')) return { view: 'dashboard', autostart: false };
  return { view: 'landing', autostart: false };
}

function AppRouter() {
  const {
    user,
    profile,
    role,
    authReady,
    exams,
    appSettings,
    hasExamAccess,
    logout,
  } = useAuth();
  const { showToast } = useToast();

  const initialLoc = getInitialViewFromLocation();
  const [view, setView] = useState<AppView>(initialLoc.view);
  const [activeExam, setActiveExam] = useState<ExamConfig | null>(null);
  const [isDemoExam, setIsDemoExam] = useState<boolean>(false);
  const [completedPayload, setCompletedPayload] = useState<CompletedExamPayload | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'reset'>('login');

  const [checkoutPkg, setCheckoutPkg] = useState<PackageItem | null>(null);
  const [checkoutTx, setCheckoutTx] = useState<TransactionItem | null>(null);
  const [pendingBuyPkg, setPendingBuyPkg] = useState<PackageItem | null>(null);
  const [pendingStartExamId, setPendingStartExamId] = useState<string | null>(
    initialLoc.autostart ? 'exam_gratis_1' : null
  );
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);

  useEffect(() => {
    let active = true;
    fetch('/api/server-time')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json && typeof json.serverTimeMs === 'number') {
          setServerOffsetMs(json.serverTimeMs - Date.now());
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const navigate = useCallback((nextView: AppView, path: string) => {
    setView(nextView);
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({ view: nextView }, '', path);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Browser back/forward sync
  useEffect(() => {
    const onPopState = () => {
      const { view: locView } = getInitialViewFromLocation();
      setView(locView);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Keep document title synced with dynamic settings
  useEffect(() => {
    if (appSettings?.appName) {
      document.title = `${appSettings.appName} — CAT CPNS & Try Out SKD`;
    }
  }, [appSettings?.appName]);

  // Complete pending checkout once authenticated
  useEffect(() => {
    if (user && pendingBuyPkg) {
      const targetPkg = pendingBuyPkg;
      setPendingBuyPkg(null);
      if (targetPkg.promoPrice === 0) {
        navigate('dashboard', '/dashboard');
      } else {
        setCheckoutPkg(targetPkg);
        setCheckoutTx(null);
      }
    }
  }, [navigate, pendingBuyPkg, user]);

  // Protect /dashboard and /admin routes against unauthenticated direct visits
  useEffect(() => {
    if (!authReady) return;
    if ((view === 'dashboard' || view === 'admin' || view === 'exam') && !user) {
      setView('landing');
      setAuthModalMode('login');
      setAuthModalOpen(true);
    }
  }, [authReady, user, view]);

  // Prompt login immediately if URL had ?autostart=1 and user is not logged in
  useEffect(() => {
    if (!authReady) return;
    if (pendingStartExamId && !user) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
    }
  }, [authReady, pendingStartExamId, user]);

  const openAuthModal = (mode: 'login' | 'register' | 'reset') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleStartExam = useCallback(
    (exam: ExamConfig, demo = false) => {
      const nowMs = Date.now() + serverOffsetMs;
      const windowState = getExamAccessWindowState(exam, nowMs);
      if (!demo && windowState.status === 'upcoming') {
        showToast(
          `Try Out belum dibuka. Akses dibuka mulai ${formatWIB(exam.startAtMs)}.`,
          'warning'
        );
        return;
      }
      if (!demo && windowState.status === 'ended') {
        showToast(
          `Periode pengerjaan Try Out ini telah berakhir pada ${formatWIB(exam.endAtMs)}.`,
          'warning'
        );
        return;
      }

      if (!user) {
        setPendingStartExamId(exam.id);
        showToast('Silakan masuk atau daftar akun terlebih dahulu.', 'info');
        openAuthModal('login');
        return;
      }
      if (!demo && user && !user.emailVerified) {
        showToast(
          'Silakan verifikasi email Anda terlebih dahulu sebelum memulai try out resmi.',
          'warning'
        );
        navigate('dashboard', '/dashboard');
        return;
      }
      if (!demo && user && !hasExamAccess(exam)) {
        showToast('Anda belum memiliki akses untuk Try Out ini. Silakan beli paketnya.', 'warning');
        return;
      }
      setActiveExam(exam);
      setIsDemoExam(demo);
      setCompletedPayload(null);
      setView('exam');
      window.scrollTo({ top: 0 });
    },
    [hasExamAccess, navigate, serverOffsetMs, showToast, user]
  );

  // Auto-start selected exam right after user logs in or registers
  useEffect(() => {
    if (user && pendingStartExamId) {
      const targetId = pendingStartExamId;
      setPendingStartExamId(null);
      const targetExam =
        exams.find((e) => e.id === targetId) ||
        DEFAULT_EXAMS.find((e) => e.id === targetId) ||
        exams.find((e) => e.isFree) ||
        DEFAULT_EXAMS[0];
      handleStartExam(targetExam, false);
    }
  }, [exams, handleStartExam, pendingStartExamId, user]);

  const handleTryFreeCat = useCallback(() => {
    const freeExam =
      exams.find((e) => e.id === 'exam_gratis_1') ||
      exams.find((e) => e.isFree && e.examType !== 'SKD_AKBAR') ||
      DEFAULT_EXAMS[0];
    if (!user) {
      setPendingStartExamId(freeExam.id);
      showToast('Silakan masuk atau buat akun terlebih dahulu untuk mencoba Try Out Gratis.', 'info');
      openAuthModal('login');
      return;
    }
    handleStartExam(freeExam, false);
  }, [exams, handleStartExam, showToast, user]);

  const handleTryAkbarCat = useCallback(() => {
    const nowMs = Date.now() + serverOffsetMs;
    const akbarExam =
      pickFeaturedAkbarExam(exams, nowMs) ||
      pickFeaturedAkbarExam(DEFAULT_EXAMS, nowMs) ||
      DEFAULT_EXAMS[0];
    handleStartExam(akbarExam, false);
  }, [exams, handleStartExam, serverOffsetMs]);

  const handleSelectBuyPackage = (pkg: PackageItem) => {
    if (pkg.promoPrice === 0) {
      const freeExam =
        exams.find((e) => e.id === 'exam_gratis_1') ||
        exams.find((e) => e.isFree && e.examType !== 'SKD_AKBAR') ||
        DEFAULT_EXAMS[0];
      if (!user) {
        setPendingStartExamId(freeExam.id);
        showToast('Silakan daftar atau masuk akun terlebih dahulu untuk memulai Try Out Gratis.', 'info');
        openAuthModal('register');
        return;
      }
      handleStartExam(freeExam, false);
      return;
    }

    if (!user) {
      setPendingBuyPkg(pkg);
      showToast('Masuk atau daftar akun terlebih dahulu untuk membeli paket.', 'info');
      openAuthModal('login');
      return;
    }

    if (!user.emailVerified) {
      showToast('Verifikasi email Anda terlebih dahulu sebelum melakukan pembelian.', 'warning');
      navigate('dashboard', '/dashboard');
      return;
    }

    setCheckoutPkg(pkg);
    setCheckoutTx(null);
  };

  const waDigits = (appSettings.whatsappNumber || '6281234567890').replace(/\D/g, '');
  const waUrl = `https://wa.me/${waDigits}`;

  // Suspended user lockout screen
  if (user && profile?.status === 'suspended') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-red-50 text-[#EF4444] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-extrabold text-[#0F172A]">Akun Ditangguhkan</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Akun Anda saat ini sedang ditangguhkan oleh administrator. Hubungi admin via WhatsApp untuk klarifikasi lebih lanjut.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 py-2.5 px-4 rounded-xl bg-[#22C55E] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" />
              Hubungi Admin
            </a>
            <button
              type="button"
              onClick={logout}
              className="flex-1 py-2.5 px-4 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5"
            >
              <LogOut className="w-4 h-4" />
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Maintenance mode gate (Admins & Super Admins bypass to manage platform)
  if (appSettings.maintenanceMode && role === 'USER') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-[#F59E0B] flex items-center justify-center mx-auto">
            <Wrench className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-extrabold text-[#0F172A]">
            {appSettings.appName} Sedang Dalam Pemeliharaan
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Kami sedang melakukan pembaruan sistem berkala. Seluruh data peserta dan paket yang telah dibeli tetap aman dan tidak terpengaruh. Silakan kembali beberapa saat lagi.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl bg-[#22C55E] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" />
              Kontak WhatsApp
            </a>
            {!user && (
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700"
              >
                Masuk Admin
              </button>
            )}
          </div>
        </div>

        {authModalOpen && (
          <AuthModal
            key={authModalMode}
            open={authModalOpen}
            initialMode={authModalMode}
            onClose={() => setAuthModalOpen(false)}
          />
        )}
      </div>
    );
  }

  const renderMainView = () => {
    if (view === 'exam' && activeExam && user) {
      return (
        <CatExamInterface
          exam={activeExam}
          isDemoMode={isDemoExam}
          onExit={() => navigate('dashboard', '/dashboard')}
          onCompleted={(payload) => {
            setCompletedPayload(payload);
            setView('results');
            window.scrollTo({ top: 0 });
          }}
        />
      );
    }

    if (view === 'results' && completedPayload) {
      const targetExam =
        exams.find((e) => e.id === completedPayload.result.examId) || activeExam;
      const canDiscuss =
        Boolean(completedPayload.demoPrivateMap) ||
        role !== 'USER' ||
        ((targetExam?.allowDiscussion ?? true) &&
          (!targetExam || targetExam.isFree || hasExamAccess(targetExam)));

      return (
        <ExamResultView
          result={completedPayload.result}
          questions={completedPayload.questions}
          answers={completedPayload.answers}
          demoPrivateMap={completedPayload.demoPrivateMap}
          hasDiscussionAccess={canDiscuss}
          backLabel={user ? 'Kembali ke Dashboard' : 'Kembali ke Beranda'}
          onBack={() => {
            setCompletedPayload(null);
            navigate(user ? 'dashboard' : 'landing', user ? '/dashboard' : '/');
          }}
        />
      );
    }

    if (view === 'admin' && user) {
      return (
        <AdminDashboard
          onBackParticipant={() => navigate('dashboard', '/dashboard')}
          onGoHome={() => navigate('landing', '/')}
        />
      );
    }

    if (view === 'dashboard' && user) {
      return (
        <ParticipantDashboard
          onGoHome={() => navigate('landing', '/')}
          onGoAdmin={() => navigate('admin', '/admin')}
          onStartExam={(ex) => handleStartExam(ex, false)}
          serverOffsetMs={serverOffsetMs}
          onViewResult={(payload) => {
            setCompletedPayload(payload);
            setView('results');
            window.scrollTo({ top: 0 });
          }}
          onBuyPackage={handleSelectBuyPackage}
          onPayTransaction={(tx) => {
            setCheckoutTx(tx);
            setCheckoutPkg(null);
          }}
        />
      );
    }

    return (
      <LandingPage
        onOpenAuth={(mode) => openAuthModal(mode)}
        onGoDashboard={() => {
          if (!user) openAuthModal('login');
          else navigate('dashboard', '/dashboard');
        }}
        onGoAdmin={() => {
          if (!user) openAuthModal('login');
          else navigate('admin', '/admin');
        }}
        onTryFreeCat={handleTryFreeCat}
        onTryAkbar={handleTryAkbarCat}
        serverOffsetMs={serverOffsetMs}
        onSelectBuyPackage={handleSelectBuyPackage}
      />
    );
  };

  return (
    <>
      {renderMainView()}

      {authModalOpen && (
        <AuthModal
          key={authModalMode}
          open={authModalOpen}
          initialMode={authModalMode}
          onClose={() => {
            setAuthModalOpen(false);
            if (!user) {
              setPendingStartExamId(null);
            }
          }}
        />
      )}

      {(checkoutPkg || checkoutTx) && (
        <CheckoutModal
          pkg={checkoutPkg}
          existingTx={checkoutTx}
          onClose={() => {
            setCheckoutPkg(null);
            setCheckoutTx(null);
          }}
          onCompleted={() => {
            navigate('dashboard', '/dashboard');
          }}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
