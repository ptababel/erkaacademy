import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Eraser,
  Flag,
  Grid,
  Lock,
  Play,
  Send,
  WifiOff,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useToast } from './Toast';
import { ConfirmModal } from './ConfirmModal';
import { formatCountdown, formatCountdownLongID, formatWIB } from '../utils/formatters';
import {
  CPNS_AGENCY_OPTIONS,
  computeRemainingSeconds,
  evaluateSkdAttempt,
  getExamAccessWindowState,
  isValidTargetAgency,
  normalizeTargetAgency,
  shouldUpdateLeaderboard,
} from '../utils/skdScoring';
import { SEED_QUESTIONS_110 } from '../data/seedData';
import type {
  ExamAttempt,
  ExamConfig,
  ExamResult,
  OptionLetter,
  QuestionPrivateAnswer,
  QuestionPublic,
} from '../types';

interface CatExamInterfaceProps {
  exam: ExamConfig;
  isDemoMode?: boolean;
  onExit: () => void;
  onCompleted: (payload: {
    result: ExamResult;
    questions: QuestionPublic[];
    answers: Record<string, OptionLetter | ''>;
    demoPrivateMap?: Record<string, QuestionPrivateAnswer>;
  }) => void;
}

export function CatExamInterface({
  exam,
  isDemoMode = false,
  onExit,
  onCompleted,
}: CatExamInterfaceProps) {
  const { user, profile, role, appSettings, getIdToken, updateProfileData } = useAuth();
  const { showToast } = useToast();

  const [examStarted, setExamStarted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<QuestionPublic[]>([]);
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const [attemptId, setAttemptId] = useState<string>('');
  const [attemptNumber, setAttemptNumber] = useState(1);
  const [startedAtMs, setStartedAtMs] = useState<number>(Date.now());
  const [deadlineAtMs, setDeadlineAtMs] = useState<number>(
    Date.now() + exam.durationMinutes * 60 * 1000
  );
  const [sessionSignature, setSessionSignature] = useState<string>('');
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [briefingNowMs, setBriefingNowMs] = useState<number>(() => Date.now());

  const [agencyPreset, setAgencyPreset] = useState<string>(() => {
    const initial = profile?.targetAgency || '';
    if (!initial) return '';
    return CPNS_AGENCY_OPTIONS.includes(initial) ? initial : 'LAINNYA';
  });
  const [customAgency, setCustomAgency] = useState<string>(() => {
    const initial = profile?.targetAgency || '';
    return initial && !CPNS_AGENCY_OPTIONS.includes(initial) ? initial : '';
  });
  const [activeTargetAgency, setActiveTargetAgency] = useState<string>(
    normalizeTargetAgency(profile?.targetAgency)
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, OptionLetter | ''>>({});
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(exam.durationMinutes * 60);

  const [syncPending, setSyncPending] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const warnedRef = useRef<{ m10: boolean; m5: boolean; m1: boolean }>({
    m10: false,
    m5: false,
    m1: false,
  });
  const submittedOnceRef = useRef(false);

  useEffect(() => {
    const saved = profile?.targetAgency || '';
    if (!saved) return;
    if (CPNS_AGENCY_OPTIONS.includes(saved)) {
      setAgencyPreset(saved);
      setCustomAgency('');
    } else {
      setAgencyPreset('LAINNYA');
      setCustomAgency(saved);
    }
    setActiveTargetAgency((prev) => prev || normalizeTargetAgency(saved));
  }, [profile?.targetAgency]);

  // Sync server clock offset on mount for pre-exam schedule verification
  useEffect(() => {
    let active = true;
    fetch('/api/server-time')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json && typeof json.serverTimeMs === 'number') {
          const offset = json.serverTimeMs - Date.now();
          setServerOffsetMs(offset);
          setBriefingNowMs(Date.now() + offset);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (examStarted) return;
    const t = setInterval(() => {
      setBriefingNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => clearInterval(t);
  }, [examStarted, serverOffsetMs]);

  // Track online/offline state
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => {
      setIsOnline(false);
      setSyncPending(true);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Initialize questions & authoritative attempt session only after manual start click
  useEffect(() => {
    if (!examStarted) return;
    let active = true;

    async function initSession() {
      try {
        // 1. Sync authoritative server clock offset
        let offset = 0;
        try {
          const timeResp = await fetch('/api/server-time');
          if (timeResp.ok) {
            const timeJson = await timeResp.json();
            offset = timeJson.serverTimeMs - Date.now();
          }
        } catch {
          offset = 0;
        }
        if (!active) return;
        setServerOffsetMs(offset);

        const nowServerCheck = Date.now() + offset;
        const scheduleWindow = getExamAccessWindowState(exam, nowServerCheck);
        if (!isDemoMode && scheduleWindow.status !== 'open') {
          showToast(
            scheduleWindow.status === 'upcoming'
              ? `Try Out belum dibuka. Akses dimulai ${formatWIB(exam.startAtMs)}.`
              : `Periode pelaksanaan Try Out telah berakhir pada ${formatWIB(exam.endAtMs)}.`,
            'warning'
          );
          onExit();
          return;
        }

        // 2. Load questions (never fetch question_answers_private during exam!)
        const seedPubMap = new Map<string, QuestionPublic>(
          SEED_QUESTIONS_110.map(({ privateAnswer: _p, ...pub }) => [pub.id, pub])
        );
        let loadedQuestions: QuestionPublic[] = [];

        let fsQuestionsAll: QuestionPublic[] = [];
        if (!isDemoMode) {
          try {
            const qSnap = await getDocs(
              query(collection(db, 'questions'), where('status', '==', 'published'))
            );
            const fsMap = new Map<string, QuestionPublic>();
            qSnap.docs.forEach((d) => {
              const q = d.data() as QuestionPublic;
              fsMap.set(q.id, q);
            });
            fsQuestionsAll = Array.from(fsMap.values());
            if (fsMap.size > 0) {
              for (const qid of exam.questionIds || []) {
                const found = fsMap.get(qid);
                if (found) loadedQuestions.push(found);
              }
            } else {
              for (const qid of exam.questionIds || []) {
                const found = seedPubMap.get(qid);
                if (found) loadedQuestions.push(found);
              }
            }
          } catch {
            loadedQuestions = (exam.questionIds || [])
              .map((id) => seedPubMap.get(id))
              .filter(Boolean) as QuestionPublic[];
          }
        }

        if (loadedQuestions.length === 0) {
          loadedQuestions =
            fsQuestionsAll.length > 0
              ? fsQuestionsAll.slice(0, exam.totalQuestions || 110)
              : SEED_QUESTIONS_110.map(({ privateAnswer: _p, ...pub }) => pub).slice(
                  0,
                  exam.totalQuestions || 110
                );
        }

        if (isDemoMode || !user) {
          const nowServer = Date.now() + offset;
          const dl = nowServer + exam.durationMinutes * 60 * 1000;
          if (!active) return;
          setQuestions(loadedQuestions);
          setAttemptId(`demo_${Date.now()}`);
          setStartedAtMs(nowServer);
          setDeadlineAtMs(dl);
          setRemainingSeconds(computeRemainingSeconds(dl, nowServer));
          setLoading(false);
          return;
        }

        // 3. Check for existing in_progress attempt so refresh/reopen resumes seamlessly
        const existingAttemptsSnap = await getDocs(
          query(
            collection(db, 'exam_attempts'),
            where('userId', '==', user.uid),
            where('examId', '==', exam.id)
          )
        );
        const allUserAttempts = existingAttemptsSnap.docs.map((d) => d.data() as ExamAttempt);
        let activeAttempt = allUserAttempts.find((a) => a.status === 'in_progress');

        if (activeAttempt) {
          const qById = new Map(loadedQuestions.map((q) => [q.id, q]));
          const ordered =
            activeAttempt.questionOrder && activeAttempt.questionOrder.length > 0
              ? (activeAttempt.questionOrder
                  .map((id) => qById.get(id))
                  .filter(Boolean) as QuestionPublic[])
              : [];

          const isVersionStale =
            (activeAttempt.examVersion || 1) !== (exam.version || 1) &&
            (activeAttempt.answeredCount || 0) === 0;
          const isOrderBroken =
            ordered.length === 0 ||
            ((activeAttempt.answeredCount || 0) === 0 &&
              ordered.length !== loadedQuestions.length);

          if (isVersionStale || isOrderBroken) {
            try {
              await updateDoc(doc(db, 'exam_attempts', activeAttempt.id), {
                status: 'expired',
                updatedAt: serverTimestamp(),
              });
            } catch {
              // Ignore if unable to expire stale draft
            }
            activeAttempt = undefined;
          } else {
            if (!active) return;
            setQuestions(ordered.length > 0 ? ordered : loadedQuestions);
            setAttemptId(activeAttempt.id);
            setAttemptNumber(activeAttempt.attemptNumber || 1);
            setStartedAtMs(activeAttempt.startedAtMs);
            setDeadlineAtMs(activeAttempt.deadlineAtMs);
            setAnswers(activeAttempt.answers || {});
            setFlaggedIds(activeAttempt.flaggedIds || []);
            setCurrentIndex(
              Math.min(activeAttempt.currentIndex || 0, Math.max(0, ordered.length - 1))
            );
            setRemainingSeconds(
              computeRemainingSeconds(activeAttempt.deadlineAtMs, Date.now() + offset)
            );
            setLoading(false);
            return;
          }
        }

        // Check attempt limit (Admin/Super Admin can test repeatedly)
        const isAdminUser = role === 'ADMIN' || role === 'SUPER_ADMIN';
        const completedCount = allUserAttempts.filter((a) => a.status !== 'in_progress').length;
        if (!isAdminUser && exam.maxAttempts > 0 && completedCount >= exam.maxAttempts) {
          showToast(
            `Batas pengerjaan (${exam.maxAttempts}x) untuk paket ini telah tercapai.`,
            'warning'
          );
          onExit();
          return;
        }

        // 4. Create new authoritative attempt via server start-session
        const newAttemptId = `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const idToken = await getIdToken();
        let sAt = Date.now() + offset;
        let dAt = sAt + exam.durationMinutes * 60 * 1000;
        let sig = '';

        try {
          const startResp = await fetch('/api/exams/start-session', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ examId: exam.id, attemptId: newAttemptId }),
          });
          if (startResp.status === 403) {
            const errJson = await startResp.json().catch(() => null);
            showToast(errJson?.error || 'Try Out belum dapat diakses saat ini.', 'warning');
            onExit();
            return;
          }
          if (startResp.ok) {
            const startJson = await startResp.json();
            sAt = startJson.startedAtMs;
            dAt = startJson.deadlineAtMs;
            sig = startJson.sessionSignature;
          }
        } catch {
          // Fallback to server-offset derived timestamps
        }

        // Shuffle questions if configured
        const orderedQuestions = exam.shuffleQuestions
          ? [...loadedQuestions].sort(() => Math.random() - 0.5)
          : loadedQuestions;

        const nextAttemptNum = completedCount + 1;
        const resolvedAttemptAgency = normalizeTargetAgency(
          activeTargetAgency || profile?.targetAgency
        );
        const newAttempt: ExamAttempt = {
          id: newAttemptId,
          userId: user.uid,
          userName: profile?.fullName || user.displayName || 'Peserta',
          ...(resolvedAttemptAgency ? { targetAgency: resolvedAttemptAgency } : {}),
          examId: exam.id,
          examTitle: exam.title,
          examVersion: exam.version || 1,
          packageId: exam.packageId,
          attemptNumber: nextAttemptNum,
          status: 'in_progress',
          startedAtMs: sAt,
          deadlineAtMs: dAt,
          currentIndex: 0,
          answeredCount: 0,
          answers: {},
          flaggedIds: [],
          questionOrder: orderedQuestions.map((q) => q.id),
        };

        await setDoc(doc(db, 'exam_attempts', newAttemptId), {
          ...newAttempt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (!active) return;
        setQuestions(orderedQuestions);
        setAttemptId(newAttemptId);
        setAttemptNumber(nextAttemptNum);
        setStartedAtMs(sAt);
        setDeadlineAtMs(dAt);
        setSessionSignature(sig);
        setRemainingSeconds(computeRemainingSeconds(dAt, Date.now() + offset));
        setLoading(false);
      } catch (err) {
        console.error(err);
        showToast('Gagal memulai sesi ujian CAT.', 'error');
        setLoading(false);
      }
    }

    initSession();
    return () => {
      active = false;
    };
  }, [
    activeTargetAgency,
    exam,
    examStarted,
    getIdToken,
    isDemoMode,
    onExit,
    profile?.fullName,
    profile?.targetAgency,
    role,
    showToast,
    user,
  ]);

  // Auto-save helper to Firestore
  const persistProgress = useCallback(
    async (
      nextAnswers: Record<string, OptionLetter | ''>,
      nextFlagged: string[],
      nextIndex: number,
      changedQuestionId?: string
    ) => {
      if (isDemoMode || !user || !attemptId) return;
      const answeredCount = Object.values(nextAnswers).filter(Boolean).length;
      try {
        await updateDoc(doc(db, 'exam_attempts', attemptId), {
          answers: nextAnswers,
          flaggedIds: nextFlagged,
          currentIndex: nextIndex,
          answeredCount,
          updatedAt: serverTimestamp(),
        });
        if (changedQuestionId) {
          const ansDocId = `${attemptId}_${changedQuestionId}`;
          await setDoc(doc(db, 'exam_answers', ansDocId), {
            id: ansDocId,
            attemptId,
            userId: user.uid,
            examId: exam.id,
            questionId: changedQuestionId,
            selectedOption: nextAnswers[changedQuestionId] || '',
            isFlagged: nextFlagged.includes(changedQuestionId),
            updatedAt: serverTimestamp(),
          });
        }
        setSyncPending(false);
      } catch {
        setSyncPending(true);
      }
    },
    [attemptId, exam.id, isDemoMode, user]
  );

  // Submit & Evaluate Exam
  const handleFinalizeExam = useCallback(
    async (autoSubmitted = false) => {
      if (submittedOnceRef.current) return;
      submittedOnceRef.current = true;
      setSubmitting(true);
      setConfirmSubmitOpen(false);

      const nowMs = Date.now() + serverOffsetMs;
      const durationSeconds = Math.max(
        1,
        Math.min(
          exam.durationMinutes * 60,
          Math.floor((Math.min(nowMs, deadlineAtMs) - startedAtMs) / 1000)
        )
      );

      // Demo mode evaluation
      if (isDemoMode || !user) {
        const privMap: Record<string, QuestionPrivateAnswer> = {};
        for (const s of SEED_QUESTIONS_110) {
          if (s.privateAnswer) privMap[s.id] = s.privateAnswer;
        }
        const summary = evaluateSkdAttempt(questions, privMap, answers, exam);
        const demoResult: ExamResult = {
          id: `res_${attemptId}`,
          attemptId,
          userId: 'demo_guest',
          userName: 'Peserta Simulasi Tamu',
          examId: exam.id,
          examTitle: exam.title,
          packageId: exam.packageId,
          attemptNumber: 1,
          isFirstValidAttempt: false,
          ...summary,
          durationSeconds,
        };
        onCompleted({
          result: demoResult,
          questions,
          answers,
          demoPrivateMap: privMap,
        });
        return;
      }

      try {
        const answeredCount = Object.values(answers).filter(Boolean).length;
        // 1. Terminally lock attempt as completed in Firestore
        await updateDoc(doc(db, 'exam_attempts', attemptId), {
          status: autoSubmitted ? 'expired' : 'completed',
          submittedAtMs: nowMs,
          answers,
          flaggedIds,
          answeredCount,
          updatedAt: serverTimestamp(),
        });

        // 2. Create or update completed marker so Firestore rules unlock question_answers_private
        const markerId = `${user.uid}_${exam.id}`;
        try {
          const markerRef = doc(db, 'user_completed_exams', markerId);
          const markerSnap = await getDoc(markerRef);
          if (!markerSnap.exists()) {
            await setDoc(markerRef, {
              userId: user.uid,
              examId: exam.id,
              attemptId,
              completedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(markerRef, {
              attemptId,
              completedAt: serverTimestamp(),
            });
          }
        } catch {
          // Non-fatal if marker already existed or update blocked
        }

        // 3. Server-side score calculation (with complete private-answer fallback for static hosting)
        let summary = null;
        let finalDuration = durationSeconds;
        try {
          const token = await getIdToken();
          const verifyResp = await fetch('/api/exams/verify-submit', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              attemptId,
              examId: exam.id,
              startedAtMs,
              deadlineAtMs,
              sessionSignature,
              answers,
              questionIds: questions.map((q) => q.id),
              autoSubmitted,
            }),
          });
          if (verifyResp.ok) {
            const verifyJson = await verifyResp.json();
            summary = verifyJson.summary;
            finalDuration = verifyJson.durationSeconds;
          }
        } catch {
          // Fallback scoring handled below
        }

        if (!summary) {
          const privMap: Record<string, QuestionPrivateAnswer> = {};
          try {
            const freePrivSnap = await getDocs(
              query(collection(db, 'question_answers_private'), where('isFreeDrilling', '==', true))
            );
            freePrivSnap.docs.forEach((d) => {
              privMap[d.id] = d.data() as QuestionPrivateAnswer;
            });
          } catch {
            // fallback per doc below
          }
          const missingPriv = questions.filter((q) => !privMap[q.id]);
          if (missingPriv.length > 0) {
            await Promise.all(
              missingPriv.map(async (q) => {
                try {
                  const privSnap = await getDoc(doc(db, 'question_answers_private', q.id));
                  if (privSnap.exists()) {
                    privMap[q.id] = privSnap.data() as QuestionPrivateAnswer;
                  }
                } catch {
                  // ignore if protected
                }
              })
            );
          }
          for (const s of SEED_QUESTIONS_110) {
            if (!privMap[s.id] && s.privateAnswer) {
              privMap[s.id] = s.privateAnswer;
            }
          }
          summary = evaluateSkdAttempt(questions, privMap, answers, exam);
        }

        const isFirstValid = attemptNumber === 1;
        const resultId = `res_${attemptId}`;
        const rawName = profile?.fullName || user.displayName || user.email?.split('@')[0] || 'Peserta SKD';
        const displayName = rawName.trim().slice(0, 80) || 'Peserta SKD';
        const finalAgency = normalizeTargetAgency(activeTargetAgency || profile?.targetAgency);

        const finalResult: ExamResult = {
          id: resultId,
          attemptId,
          userId: user.uid,
          userName: displayName,
          ...(finalAgency ? { targetAgency: finalAgency } : {}),
          examId: exam.id,
          examTitle: exam.title,
          packageId: exam.packageId,
          attemptNumber,
          isFirstValidAttempt: isFirstValid,
          twkScore: summary.twkScore,
          tiuScore: summary.tiuScore,
          tkpScore: summary.tkpScore,
          totalScore: summary.totalScore,
          passingGradeTwk: summary.passingGradeTwk,
          passingGradeTiu: summary.passingGradeTiu,
          passingGradeTkp: summary.passingGradeTkp,
          passedPassingGrade: summary.passedPassingGrade,
          twkCorrect: summary.twkCorrect,
          twkWrong: summary.twkWrong,
          tiuCorrect: summary.tiuCorrect,
          tiuWrong: summary.tiuWrong,
          unansweredCount: summary.unansweredCount,
          tkpWeightBreakdown: summary.tkpWeightBreakdown,
          weakTopics: summary.weakTopics,
          durationSeconds: finalDuration,
        };

        await setDoc(doc(db, 'exam_results', resultId), {
          ...finalResult,
          completedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        });

        // 4. Create leaderboard entry if missing, or auto-update if new attempt improves score/speed
        const lbId = `${exam.id}_${user.uid}`;
        const lbRef = doc(db, 'leaderboards', lbId);
        let existingLb: { totalScore: number; durationSeconds: number } | null = null;
        try {
          const lbSnap = await getDoc(lbRef);
          if (lbSnap.exists()) {
            const lbData = lbSnap.data();
            existingLb = {
              totalScore: Number(lbData.totalScore ?? 0),
              durationSeconds: Number(lbData.durationSeconds ?? 0),
            };
          }
        } catch {
          existingLb = null;
        }

        if (!existingLb) {
          await setDoc(lbRef, {
            id: lbId,
            examId: exam.id,
            examTitle: exam.title,
            packageId: exam.packageId,
            userId: user.uid,
            displayName,
            ...(finalAgency ? { targetAgency: finalAgency } : {}),
            twkScore: summary.twkScore,
            tiuScore: summary.tiuScore,
            tkpScore: summary.tkpScore,
            totalScore: summary.totalScore,
            durationSeconds: finalDuration,
            completedAt: serverTimestamp(),
            createdAt: serverTimestamp(),
          });
        } else if (
          shouldUpdateLeaderboard(existingLb, {
            totalScore: summary.totalScore,
            durationSeconds: finalDuration,
          })
        ) {
          await updateDoc(lbRef, {
            examTitle: exam.title,
            displayName,
            ...(finalAgency ? { targetAgency: finalAgency } : {}),
            twkScore: summary.twkScore,
            tiuScore: summary.tiuScore,
            tkpScore: summary.tkpScore,
            totalScore: summary.totalScore,
            durationSeconds: finalDuration,
            completedAt: serverTimestamp(),
          });
        }

        showToast('Ujian selesai! Hasil nilai telah dihitung.', 'success');
        onCompleted({ result: finalResult, questions, answers });
      } catch (err) {
        submittedOnceRef.current = false;
        setSubmitting(false);
        handleFirestoreError(err, OperationType.WRITE, 'exam_results');
      }
    },
    [
      activeTargetAgency,
      answers,
      attemptId,
      attemptNumber,
      deadlineAtMs,
      exam,
      flaggedIds,
      getIdToken,
      isDemoMode,
      onCompleted,
      profile?.fullName,
      profile?.targetAgency,
      questions,
      serverOffsetMs,
      sessionSignature,
      showToast,
      startedAtMs,
      user,
    ]
  );

  // Authoritative server-synced countdown timer
  useEffect(() => {
    if (!examStarted || loading) return;
    const interval = setInterval(() => {
      const nowServer = Date.now() + serverOffsetMs;
      const secs = computeRemainingSeconds(deadlineAtMs, nowServer);
      setRemainingSeconds(secs);

      if (secs <= 600 && secs > 590 && !warnedRef.current.m10) {
        warnedRef.current.m10 = true;
        showToast('Peringatan: Waktu ujian tersisa 10 menit!', 'warning');
      }
      if (secs <= 300 && secs > 290 && !warnedRef.current.m5) {
        warnedRef.current.m5 = true;
        showToast('Peringatan: Waktu ujian tersisa 5 menit!', 'warning');
      }
      if (secs <= 60 && secs > 50 && !warnedRef.current.m1) {
        warnedRef.current.m1 = true;
        showToast('Perhatian: Waktu ujian tinggal 1 menit lagi!', 'error');
      }

      if (secs <= 0 && !submittedOnceRef.current) {
        clearInterval(interval);
        showToast('Waktu ujian habis! Sistem otomatis menyelesaikan ujian.', 'info');
        handleFinalizeExam(true);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [deadlineAtMs, examStarted, handleFinalizeExam, loading, serverOffsetMs, showToast]);

  const currentQuestion = questions[currentIndex];
  const answeredCount = useMemo(() => Object.values(answers).filter(Boolean).length, [answers]);
  const unansweredCount = Math.max(0, questions.length - answeredCount);
  const flaggedCount = flaggedIds.length;
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  const handleSelectOption = (option: OptionLetter) => {
    if (!currentQuestion) return;
    const nextAnswers = { ...answers, [currentQuestion.id]: option };
    setAnswers(nextAnswers);
    persistProgress(nextAnswers, flaggedIds, currentIndex, currentQuestion.id);
  };

  const handleClearAnswer = () => {
    if (!currentQuestion) return;
    const nextAnswers = { ...answers, [currentQuestion.id]: '' as const };
    setAnswers(nextAnswers);
    persistProgress(nextAnswers, flaggedIds, currentIndex, currentQuestion.id);
  };

  const handleToggleFlag = () => {
    if (!currentQuestion) return;
    const exists = flaggedIds.includes(currentQuestion.id);
    const nextFlagged = exists
      ? flaggedIds.filter((id) => id !== currentQuestion.id)
      : [...flaggedIds, currentQuestion.id];
    setFlaggedIds(nextFlagged);
    persistProgress(answers, nextFlagged, currentIndex, currentQuestion.id);
  };

  const handleJumpTo = (idx: number) => {
    const safeIdx = Math.max(0, Math.min(questions.length - 1, idx));
    setCurrentIndex(safeIdx);
    setMobileNavOpen(false);
    persistProgress(answers, flaggedIds, safeIdx);
  };

  const getCategoryBadgeLabel = (cat: string) => {
    if (cat === 'TWK') return 'Tes Wawasan Kebangsaan';
    if (cat === 'TIU') return 'Tes Intelegensia Umum';
    return 'Tes Karakteristik Pribadi';
  };

  if (!examStarted) {
    const briefingWindow = getExamAccessWindowState(exam, briefingNowMs);
    const scheduleLocked = !isDemoMode && briefingWindow.status !== 'open';
    const agencyRequired = Boolean(exam.requireTargetAgency || exam.examType === 'SKD_AKBAR');
    const resolvedAgency =
      agencyPreset === 'LAINNYA'
        ? normalizeTargetAgency(customAgency)
        : normalizeTargetAgency(agencyPreset);
    const agencyValid = !agencyRequired || isValidTargetAgency(resolvedAgency);

    const handleManualStart = async () => {
      if (scheduleLocked) {
        showToast(
          briefingWindow.status === 'upcoming'
            ? `Try Out belum dibuka. Akses dimulai ${formatWIB(exam.startAtMs)}.`
            : `Periode pelaksanaan Try Out telah berakhir pada ${formatWIB(exam.endAtMs)}.`,
          'warning'
        );
        return;
      }
      if (agencyRequired && !isValidTargetAgency(resolvedAgency)) {
        showToast(
          'Wajib mengisi Instansi CPNS yang akan dituju (minimal 3 karakter) sebelum memulai.',
          'warning'
        );
        return;
      }

      if (resolvedAgency) {
        setActiveTargetAgency(resolvedAgency);
        if (!isDemoMode && user && resolvedAgency !== normalizeTargetAgency(profile?.targetAgency)) {
          try {
            await updateProfileData({
              fullName: profile?.fullName || user.displayName || 'Peserta SKD',
              whatsapp: profile?.whatsapp || '',
              targetAgency: resolvedAgency,
            });
          } catch {
            // Non-blocking; targetAgency will still be persisted on attempt & result
          }
        }
      }
      setExamStarted(true);
    };

    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 sm:p-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm max-w-xl w-full p-6 sm:p-8 space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <img
                src={appSettings.logoUrl || '/assets/aistudio/ERKA_Academy_Emblem_Badge_a25e44da.png'}
                alt={`Logo ${appSettings.appName}`}
                className="w-11 h-11 rounded-full object-cover shrink-0 border border-slate-200"
              />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
                  Persiapan Simulasi CAT · {appSettings.appName}
                </p>
                <h1 className="text-lg sm:text-xl font-extrabold text-[#0F172A] mt-0.5">
                  {exam.title}
                </h1>
              </div>
            </div>
          </div>

          {exam.description && (
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{exam.description}</p>
          )}

          {(exam.startAtMs || exam.endAtMs) && (
            <div
              className={`rounded-xl border p-3.5 text-xs space-y-1 ${
                scheduleLocked
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5">
                <CalendarClock className="w-4 h-4 shrink-0" />
                <span>
                  Jadwal Pelaksanaan: {exam.startAtMs ? formatWIB(exam.startAtMs) : 'Sekarang'} –{' '}
                  {exam.endAtMs ? formatWIB(exam.endAtMs) : 'Selesai'}
                </span>
              </div>
              {briefingWindow.status === 'upcoming' && (
                <div className="font-mono-num">
                  Akses masih terkunci. Dibuka dalam{' '}
                  <strong>{formatCountdownLongID(briefingWindow.remainingToStartMs)}</strong>.
                </div>
              )}
              {briefingWindow.status === 'ended' && (
                <div>Periode pelaksanaan Try Out telah berakhir.</div>
              )}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500 font-medium">Jumlah Soal</div>
              <div className="text-base sm:text-lg font-extrabold text-[#0F172A] mt-0.5 tabular-nums">
                {exam.totalQuestions} Soal
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500 font-medium">Durasi Waktu</div>
              <div className="text-base sm:text-lg font-extrabold text-[#2563EB] mt-0.5 tabular-nums">
                {exam.durationMinutes} Menit
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500 font-medium">Peserta</div>
              <div className="text-xs sm:text-sm font-bold text-[#0F172A] mt-1 truncate">
                {profile?.fullName || user?.displayName || 'Peserta'}
              </div>
            </div>
          </div>

          {agencyRequired && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-2.5 text-xs">
              <label className="font-bold text-[#0F172A] flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-[#2563EB]" />
                <span>
                  Instansi CPNS yang Dipilih <span className="text-[#EF4444]">* (Wajib)</span>
                </span>
              </label>
              <select
                value={agencyPreset}
                onChange={(e) => setAgencyPreset(e.target.value)}
                data-testid="cpns-agency-select"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium text-[#0F172A]"
              >
                <option value="">-- Pilih Instansi CPNS Tujuan Anda --</option>
                {CPNS_AGENCY_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
                <option value="LAINNYA">Lainnya (Tulis Nama Instansi)</option>
              </select>
              {agencyPreset === 'LAINNYA' && (
                <input
                  type="text"
                  value={customAgency}
                  onChange={(e) => setCustomAgency(e.target.value)}
                  data-testid="cpns-agency-custom"
                  placeholder="Tulis nama Kementerian / Lembaga / Pemda..."
                  maxLength={120}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-[#0F172A]"
                />
              )}
              {!agencyValid && (
                <p className="text-[11px] text-[#EF4444] font-semibold">
                  Pilih atau tuliskan nama instansi CPNS yang akan dilamar (minimal 3 karakter) untuk membuka tombol mulai.
                </p>
              )}
            </div>
          )}

          <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-4 space-y-2 text-xs text-slate-700">
            <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-[#2563EB]" />
              Petunjuk Sebelum Memulai Try Out
            </div>
            <ul className="space-y-1.5 pl-1">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#14B8A6] shrink-0 mt-0.5" />
                <span>
                  Komposisi soal: TWK {exam.twkCount} (PG {exam.passingGradeTwk}), TIU{' '}
                  {exam.tiuCount} (PG {exam.passingGradeTiu}), TKP {exam.tkpCount} (PG{' '}
                  {exam.passingGradeTkp}).
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-[#2563EB] shrink-0 mt-0.5" />
                <span>
                  Timer ujian baru akan mulai berjalan setelah Anda menekan tombol{' '}
                  <strong>Mulai Kerjakan Ujian</strong> di bawah ini.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#14B8A6] shrink-0 mt-0.5" />
                <span>
                  Jawaban tersimpan otomatis ke database dan hasil terbaik Anda akan dicatat ke papan
                  peringkat nasional.
                </span>
              </li>
            </ul>
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onExit}
              className="w-full sm:w-auto px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Kembali ke Dashboard
            </button>
            <button
              type="button"
              disabled={scheduleLocked || !agencyValid}
              onClick={handleManualStart}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              {scheduleLocked ? <Lock className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {scheduleLocked ? 'Terkunci Sesuai Jadwal' : 'Mulai Kerjakan Ujian'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center space-y-3">
          <div className="w-10 h-10 border-4 border-[#2563EB] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-bold text-[#0F172A]">Mempersiapkan Ruang Ujian CAT...</p>
          <p className="text-xs text-slate-500">
            Menyinkronkan soal dan batas waktu server.
          </p>
        </div>
      </div>
    );
  }

  const questionGridContent = (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
          <Grid className="w-4 h-4 text-[#2563EB]" />
          <span>Navigasi Soal</span>
        </div>
        <span className="text-xs text-slate-500 tabular-nums">
          {answeredCount}/{questions.length}
        </span>
      </div>

      {/* 6-column question number grid with independent scrollbar matching Reference 1 */}
      <div className="p-3 overflow-y-auto cat-scroll flex-1 max-h-[380px] lg:max-h-[540px]">
        <div className="grid grid-cols-6 gap-1.5">
          {questions.map((q, idx) => {
            const isActive = idx === currentIndex;
            const isAnswered = Boolean(answers[q.id]);
            const isFlagged = flaggedIds.includes(q.id);

            let btnStyle = 'bg-[#EF4444] text-white hover:bg-red-600'; // Merah: belum dijawab
            if (isActive) {
              btnStyle = 'bg-[#F59E0B] text-white ring-2 ring-[#0F172A] ring-offset-1'; // Kuning: aktif
            } else if (isFlagged) {
              btnStyle = 'bg-[#7C3AED] text-white hover:bg-purple-700'; // Ungu: ragu-ragu
            } else if (isAnswered) {
              btnStyle = 'bg-[#22C55E] text-white hover:bg-green-600'; // Hijau: sudah dijawab
            }

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => handleJumpTo(idx)}
                aria-label={`Soal nomor ${idx + 1}${isAnswered ? ', sudah dijawab' : ', belum dijawab'}${isFlagged ? ', ragu-ragu' : ''}`}
                className={`relative h-9 rounded-lg text-xs font-bold tabular-nums transition-all flex items-center justify-center ${btnStyle}`}
              >
                {idx + 1}
                {isActive && isAnswered && (
                  <span
                    className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#22C55E] border border-white"
                    title="Aktif & Sudah Dijawab"
                  />
                )}
                {isFlagged && (
                  <Flag className="w-2.5 h-2.5 absolute bottom-0.5 right-0.5 text-white" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4-status Legend */}
      <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 space-y-1.5 text-xs text-slate-700">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444] shrink-0" />
          <span>Belum dijawab ({unansweredCount})</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#22C55E] shrink-0" />
          <span>Sudah dijawab ({answeredCount})</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] shrink-0" />
          <span>Soal aktif (No. {currentIndex + 1})</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#7C3AED] shrink-0" />
          <span>Ragu-ragu ({flaggedCount})</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* CAT Header matching Reference 1 */}
      <header className="sticky top-0 z-40 bg-gradient-to-r from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB] text-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-3 pb-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex items-center gap-3">
              <img
                src={appSettings.logoUrl || '/assets/aistudio/ERKA_Academy_Emblem_Badge_a25e44da.png'}
                alt={`Logo ${appSettings.appName}`}
                className="w-9 h-9 rounded-full object-cover shrink-0 border border-white/30 bg-[#0F172A]"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm sm:text-base font-extrabold tracking-tight">
                    {appSettings.appName}
                  </span>
                  <span className="text-blue-200 hidden sm:inline">·</span>
                  <span className="text-xs sm:text-sm font-medium text-blue-100 truncate">
                    {exam.title}
                  </span>
                </div>
                <div className="text-[11px] text-blue-100 mt-0.5">
                  Peserta: {isDemoMode ? 'Simulasi Tamu' : profile?.fullName || user?.email}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div
                data-testid="cat-timer"
                className={`px-3 py-1.5 rounded-xl border flex items-center gap-2 font-mono-num text-sm sm:text-base font-bold ${
                  remainingSeconds <= 300
                    ? 'bg-[#EF4444] border-red-300 text-white'
                    : 'bg-white/15 border-white/25 text-white'
                }`}
              >
                <Clock className="w-4 h-4 shrink-0" />
                <span>{formatCountdown(remainingSeconds)}</span>
              </div>

              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(true)}
                disabled={submitting}
                className="px-3.5 py-2 rounded-xl bg-[#EF4444] hover:bg-red-600 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Selesaikan Ujian</span>
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="mt-2.5 flex items-center gap-3">
            <div className="flex-1 h-1.5 rounded-full bg-white/25 overflow-hidden">
              <div
                className="h-full bg-white transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="text-xs font-bold tabular-nums shrink-0">
              {answeredCount}/{questions.length}
            </span>
          </div>
        </div>
      </header>

      {/* Sync / Demo Alert Strips */}
      {(!isOnline || syncPending) && !isDemoMode && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-800 flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            Koneksi internet terganggu — jawaban Anda tertunda sinkronisasi dan akan dikirim ulang otomatis saat online.
          </span>
        </div>
      )}

      {isDemoMode && (
        <div className="bg-slate-900 text-slate-200 px-4 py-1.5 text-[11px] flex items-center justify-between max-w-full">
          <span>
            Mode Preview Simulasi Tamu — Hasil tidak tersimpan permanen. Masuk untuk menyimpan ke riwayat & ranking nasional.
          </span>
          <button
            type="button"
            onClick={onExit}
            className="text-white font-bold underline ml-3 shrink-0"
          >
            Keluar Preview
          </button>
        </div>
      )}

      {/* Mobile Question Navigator Trigger */}
      <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-[#0F172A]"
        >
          <Grid className="w-4 h-4 text-[#2563EB]" />
          Navigasi Soal ({currentIndex + 1}/{questions.length})
        </button>
        <span className="text-xs text-slate-500 tabular-nums">
          Terjawab: {answeredCount} · Ragu: {flaggedCount}
        </span>
      </div>

      {/* Main CAT Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto bg-white lg:my-4 lg:rounded-2xl lg:border lg:border-slate-200 overflow-hidden flex">
        {/* Left Navigation Panel (Desktop) */}
        <aside className="hidden lg:block w-80 shrink-0 border-r border-slate-200 bg-white">
          {questionGridContent}
        </aside>

        {/* Right Question Content Area */}
        {currentQuestion && (
          <section className="flex-1 p-5 sm:p-8 flex flex-col justify-between min-w-0">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                <h1 className="text-lg sm:text-xl font-bold text-[#0F172A] tabular-nums">
                  Soal {currentIndex + 1} dari {questions.length}
                </h1>
                <div className="text-xs font-semibold text-[#2563EB] bg-blue-50 px-3 py-1 rounded-lg">
                  {getCategoryBadgeLabel(currentQuestion.category)} · {currentQuestion.subcategory}
                </div>
              </div>

              <div className="mt-5 text-sm sm:text-base text-[#0F172A] leading-relaxed whitespace-pre-line">
                {currentQuestion.prompt}
              </div>

              {currentQuestion.imageUrl && (
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => setZoomedImageUrl(currentQuestion.imageUrl || null)}
                    className="group relative inline-block rounded-xl border border-slate-200 bg-slate-50/70 p-2 hover:border-[#2563EB] transition-colors"
                    aria-label="Perbesar gambar soal"
                  >
                    <img
                      src={currentQuestion.imageUrl}
                      alt={`Ilustrasi soal ${currentIndex + 1}`}
                      referrerPolicy="no-referrer"
                      className="max-h-72 rounded-lg object-contain"
                    />
                    <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 group-hover:text-[#2563EB]">
                      <ZoomIn className="w-3.5 h-3.5" />
                      Klik untuk perbesar gambar
                    </span>
                  </button>
                </div>
              )}

              {currentQuestion.formulaText && (
                <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200 font-mono-num text-xs text-slate-700">
                  {currentQuestion.formulaText}
                </div>
              )}

              {/* Five Options A - E */}
              <div className="mt-6 space-y-2.5" role="radiogroup" aria-label="Pilihan Jawaban">
                {(['A', 'B', 'C', 'D', 'E'] as OptionLetter[]).map((letter) => {
                  const optText = currentQuestion[`option${letter}` as keyof QuestionPublic] as string;
                  const optImg = currentQuestion[
                    `option${letter}ImageUrl` as keyof QuestionPublic
                  ] as string | undefined;
                  const isSelected = answers[currentQuestion.id] === letter;
                  return (
                    <label
                      key={letter}
                      className={`flex items-start gap-3.5 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                        isSelected
                          ? 'border-[#2563EB] bg-blue-50/70'
                          : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100/70'
                      }`}
                    >
                      <input
                        type="radio"
                        name={`q_${currentQuestion.id}`}
                        value={letter}
                        checked={isSelected}
                        onChange={() => handleSelectOption(letter)}
                        className="sr-only"
                      />
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                          isSelected
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-white border border-slate-300 text-slate-700'
                        }`}
                      >
                        {letter}
                      </span>
                      <div className="space-y-2 min-w-0">
                        {optText && (
                          <span className="block text-sm text-[#0F172A] leading-snug">{optText}</span>
                        )}
                        {optImg && (
                          <img
                            src={optImg}
                            alt={`Ilustrasi opsi ${letter}`}
                            referrerPolicy="no-referrer"
                            className="max-h-28 rounded-lg border border-slate-200 bg-white object-contain"
                          />
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Bottom Action Buttons matching Reference 1 */}
            <div className="mt-8 pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleJumpTo(currentIndex - 1)}
                  disabled={currentIndex === 0}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Kembali
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = currentIndex < questions.length - 1 ? currentIndex + 1 : currentIndex;
                    handleJumpTo(nextIdx);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                >
                  {currentIndex < questions.length - 1 ? 'Simpan & Lanjut' : 'Simpan Jawaban'}
                </button>

                <button
                  type="button"
                  onClick={handleToggleFlag}
                  className={`px-4 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                    flaggedIds.includes(currentQuestion.id)
                      ? 'bg-[#7C3AED] border-[#7C3AED] text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  Ragu-ragu
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (currentIndex < questions.length - 1) {
                      handleJumpTo(currentIndex + 1);
                    }
                  }}
                  disabled={currentIndex >= questions.length - 1}
                  className="px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                >
                  Lewatkan
                </button>
              </div>

              <button
                type="button"
                onClick={handleClearAnswer}
                disabled={!answers[currentQuestion.id]}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#EF4444] hover:bg-red-50 inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                <Eraser className="w-3.5 h-3.5" />
                Hapus Jawaban
              </button>
            </div>
          </section>
        )}
      </main>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-[#0F172A]/60 flex justify-start">
          <div className="w-80 max-w-[85vw] bg-white h-full flex flex-col shadow-xl">
            <div className="p-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-bold text-[#0F172A]">Daftar Nomor Soal</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Tutup navigasi soal"
                className="p-1 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{questionGridContent}</div>
          </div>
        </div>
      )}

      {/* Pre-Submit Confirmation Modal */}
      <ConfirmModal
        open={confirmSubmitOpen}
        title="Apakah Anda yakin ingin menyelesaikan ujian?"
        description="Setelah diselesaikan, jawaban tidak dapat diubah lagi dan nilai Anda akan dihitung secara otomatis oleh sistem."
        confirmLabel="Ya, Selesaikan Ujian"
        cancelLabel="Kembali Mengerjakan"
        loading={submitting}
        onConfirm={() => handleFinalizeExam(false)}
        onCancel={() => setConfirmSubmitOpen(false)}
      >
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-3 rounded-xl bg-green-50 border border-green-200">
            <div className="text-lg font-extrabold text-[#22C55E] tabular-nums">{answeredCount}</div>
            <div className="text-[11px] font-semibold text-slate-600">Dijawab</div>
          </div>
          <div className="p-3 rounded-xl bg-red-50 border border-red-200">
            <div className="text-lg font-extrabold text-[#EF4444] tabular-nums">{unansweredCount}</div>
            <div className="text-[11px] font-semibold text-slate-600">Belum Dijawab</div>
          </div>
          <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
            <div className="text-lg font-extrabold text-[#7C3AED] tabular-nums">{flaggedCount}</div>
            <div className="text-[11px] font-semibold text-slate-600">Ragu-ragu</div>
          </div>
        </div>
        {unansweredCount > 0 && (
          <div className="mt-3 flex items-center gap-2 text-xs text-amber-700 bg-amber-50 p-2.5 rounded-lg border border-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Masih ada {unansweredCount} soal yang belum dijawab.</span>
          </div>
        )}
      </ConfirmModal>

      {/* Lightbox Zoom Image Modal */}
      {zoomedImageUrl && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0F172A]/80 p-4"
          onClick={() => setZoomedImageUrl(null)}
        >
          <div
            className="relative max-w-4xl w-full bg-white rounded-2xl p-3 border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomedImageUrl(null)}
              aria-label="Tutup perbesaran gambar"
              className="absolute top-3 right-3 p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={zoomedImageUrl}
              alt="Tampilan penuh gambar soal"
              referrerPolicy="no-referrer"
              className="max-h-[82vh] w-full object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
