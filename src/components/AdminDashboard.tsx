import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Copy,
  CreditCard,
  Download,
  Eye,
  FileSpreadsheet,
  FolderKanban,
  Image as ImageIcon,
  LayoutDashboard,
  Menu,
  Package,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Tag,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { db, handleFirestoreError, OperationType, uploadImageAsset } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useToast } from './Toast';
import { formatRupiah, formatWIB, formatWibDateTimeInput, parseWibDateTimeInput } from '../utils/formatters';
import { evaluateSkdAttempt, sanitizeQuestionImageUrl, sortLeaderboardEntries } from '../utils/skdScoring';
import {
  downloadQuestionTemplateXlsx,
  exportQuestionsToXlsx,
  parseQuestionSpreadsheet,
  type ParsedQuestionRow,
} from '../utils/xlsxParser';
import { DEFAULT_CATEGORIES } from '../data/seedData';
import type {
  AppSettings,
  AuditLogItem,
  CategoryCode,
  DifficultyLevel,
  ExamAttempt,
  ExamConfig,
  ExamResult,
  LeaderboardEntry,
  NotificationItem,
  OptionLetter,
  PackageItem,
  PaymentProof,
  QuestionCombined,
  QuestionPrivateAnswer,
  QuestionPublic,
  TestimonialItem,
  TransactionItem,
  UserProfile,
  UserRoleDoc,
  UserRoleType,
  VoucherItem,
} from '../types';

type AdminMenu =
  | 'dashboard'
  | 'users'
  | 'admins'
  | 'questions'
  | 'categories'
  | 'exams'
  | 'packages'
  | 'transactions'
  | 'verifications'
  | 'vouchers'
  | 'rankings'
  | 'finance'
  | 'notifications'
  | 'settings'
  | 'audit';

interface AdminDashboardProps {
  onBackParticipant: () => void;
  onGoHome: () => void;
}

export function AdminDashboard({ onBackParticipant, onGoHome }: AdminDashboardProps) {
  const { user, role, appSettings, seedInitialPlatformData } = useAuth();
  const { showToast } = useToast();

  const [menu, setMenu] = useState<AdminMenu>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);

  // Live collections
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [rolesMap, setRolesMap] = useState<Record<string, UserRoleDoc>>({});
  const [questions, setQuestions] = useState<QuestionCombined[]>([]);
  const [examsList, setExamsList] = useState<ExamConfig[]>([]);
  const [packagesList, setPackagesList] = useState<PackageItem[]>([]);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [proofsMap, setProofsMap] = useState<Record<string, PaymentProof>>({});
  const [vouchers, setVouchers] = useState<VoucherItem[]>([]);
  const [resultsList, setResultsList] = useState<ExamResult[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [testimonials, setTestimonials] = useState<TestimonialItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  // Search / filters
  const [searchText, setSearchText] = useState('');
  const [qCategoryFilter, setQCategoryFilter] = useState<string>('ALL');
  const [txStatusFilter, setTxStatusFilter] = useState<string>('ALL');

  // Modals / forms
  const [qModalOpen, setQModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<Partial<QuestionCombined> | null>(null);
  const [uploadingQImage, setUploadingQImage] = useState(false);
  const [uploadingOptImage, setUploadingOptImage] = useState<OptionLetter | null>(null);
  const [showOptionImages, setShowOptionImages] = useState(false);
  const [deletingQuestion, setDeletingQuestion] = useState<QuestionCombined | null>(null);
  const [assignToFreeExam, setAssignToFreeExam] = useState<boolean>(true);
  const [showAllQuestions, setShowAllQuestions] = useState<boolean>(false);
  const [previewQuestion, setPreviewQuestion] = useState<QuestionCombined | null>(null);
  const [importRows, setImportRows] = useState<ParsedQuestionRow[]>([]);
  const [importSyncMode, setImportSyncMode] = useState<'none' | 'append' | 'replace'>('append');
  const [importing, setImporting] = useState(false);

  const [examModalOpen, setExamModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<Partial<ExamConfig> | null>(null);
  const [examQSearch, setExamQSearch] = useState('');
  const [examQCategory, setExamQCategory] = useState<'ALL' | CategoryCode | 'CUSTOM'>('ALL');

  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<Partial<PackageItem> | null>(null);

  const [voucherModalOpen, setVoucherModalOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState<Partial<VoucherItem> | null>(null);

  const [inspectProofTx, setInspectProofTx] = useState<TransactionItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const [rankingExamFilter, setRankingExamFilter] = useState<string>('ALL');
  const [editingRanking, setEditingRanking] = useState<LeaderboardEntry | null>(null);
  const [deletingRanking, setDeletingRanking] = useState<LeaderboardEntry | null>(null);
  const [savingRanking, setSavingRanking] = useState(false);

  // Settings & Testimonials forms
  const [settingsDraft, setSettingsDraft] = useState<AppSettings>(appSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingQris, setUploadingQris] = useState(false);
  const [newTesti, setNewTesti] = useState({ authorName: '', roleLabel: '', quote: '' });

  useEffect(() => {
    setSettingsDraft(appSettings);
  }, [appSettings]);

  const writeAudit = async (
    action: string,
    targetCollection: string,
    targetId: string,
    summary: string
  ) => {
    if (!user) return;
    const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await setDoc(doc(db, 'audit_logs', logId), {
        id: logId,
        actorUid: user.uid,
        actorEmail: user.email || '',
        actorRole: role,
        action,
        targetCollection,
        targetId,
        summary,
        createdAt: serverTimestamp(),
      });
    } catch {
      // ignore audit failure on non-admin
    }
  };

  useEffect(() => {
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') return;

    const unsubs = [
      onSnapshot(collection(db, 'users'), (s) =>
        setUsersList(s.docs.map((d) => d.data() as UserProfile))
      ),
      onSnapshot(collection(db, 'user_roles'), (s) => {
        const m: Record<string, UserRoleDoc> = {};
        s.docs.forEach((d) => {
          const r = d.data() as UserRoleDoc;
          m[r.uid] = r;
        });
        setRolesMap(m);
      }),
      onSnapshot(collection(db, 'exams'), (s) =>
        setExamsList(s.docs.map((d) => d.data() as ExamConfig))
      ),
      onSnapshot(collection(db, 'packages'), (s) =>
        setPackagesList(
          s.docs
            .map((d) => d.data() as PackageItem)
            .sort((a, b) => (a.orderIndex ?? 99) - (b.orderIndex ?? 99))
        )
      ),
      onSnapshot(query(collection(db, 'transactions'), orderBy('createdAt', 'desc')), (s) =>
        setTransactions(s.docs.map((d) => d.data() as TransactionItem))
      ),
      onSnapshot(collection(db, 'payment_proofs'), (s) => {
        const m: Record<string, PaymentProof> = {};
        s.docs.forEach((d) => {
          const p = d.data() as PaymentProof;
          m[p.id] = p;
        });
        setProofsMap(m);
      }),
      onSnapshot(collection(db, 'vouchers'), (s) =>
        setVouchers(s.docs.map((d) => d.data() as VoucherItem))
      ),
      onSnapshot(collection(db, 'exam_results'), (s) =>
        setResultsList(s.docs.map((d) => d.data() as ExamResult))
      ),
      onSnapshot(collection(db, 'leaderboards'), (s) =>
        setLeaderboard(sortLeaderboardEntries(s.docs.map((d) => d.data() as LeaderboardEntry)))
      ),
      onSnapshot(query(collection(db, 'notifications'), orderBy('createdAt', 'desc')), (s) =>
        setNotifications(s.docs.map((d) => d.data() as NotificationItem))
      ),
      onSnapshot(collection(db, 'testimonials'), (s) =>
        setTestimonials(s.docs.map((d) => d.data() as TestimonialItem))
      ),
      onSnapshot(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc')), (s) =>
        setAuditLogs(s.docs.map((d) => d.data() as AuditLogItem))
      ),
    ];

    // Load questions + private answers
    Promise.all([
      getDocs(collection(db, 'questions')),
      getDocs(collection(db, 'question_answers_private')),
    ])
      .then(([qSnap, pSnap]) => {
        const privMap = new Map<string, QuestionPrivateAnswer>();
        pSnap.docs.forEach((d) => privMap.set(d.id, d.data() as QuestionPrivateAnswer));
        const combined = qSnap.docs.map((d) => {
          const q = d.data() as QuestionPublic;
          return { ...q, privateAnswer: privMap.get(q.id) };
        });
        setQuestions(combined);
      })
      .catch(() => {});

    return () => unsubs.forEach((u) => u());
  }, [role]);

  // Strict RBAC guard
  if (role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-8 text-center">
          <ShieldCheck className="w-10 h-10 text-[#EF4444] mx-auto mb-3" />
          <h1 className="text-xl font-extrabold text-[#0F172A]">Akses Ditolak (403)</h1>
          <p className="mt-2 text-sm text-slate-600">
            Halaman ini hanya dapat diakses oleh Administrator atau Super Admin yang berwenang.
          </p>
          <button
            type="button"
            onClick={onBackParticipant}
            className="mt-5 px-5 py-2.5 rounded-xl bg-[#2563EB] text-white text-xs font-bold"
          >
            Kembali ke Dashboard Peserta
          </button>
        </div>
      </div>
    );
  }

  // Computed Admin KPIs from real Firestore records
  const analytics = useMemo(() => {
    const paidTxs = transactions.filter((t) => t.status === 'Paid');
    const waitingTxs = transactions.filter((t) => t.status === 'Waiting Verification');
    const totalRevenue = paidTxs.reduce((acc, t) => acc + (t.finalPrice || 0), 0);

    const now = new Date();
    const todayKey = now.toISOString().slice(0, 10);
    const monthKey = now.toISOString().slice(0, 7);

    let todayRevenue = 0;
    let monthRevenue = 0;
    const pkgCounts: Record<string, { title: string; count: number; revenue: number }> = {};

    paidTxs.forEach((t) => {
      const dt = t.verifiedAt?.toDate ? t.verifiedAt.toDate() : t.createdAt?.toDate?.();
      if (dt) {
        const iso = dt.toISOString();
        if (iso.startsWith(todayKey)) todayRevenue += t.finalPrice || 0;
        if (iso.startsWith(monthKey)) monthRevenue += t.finalPrice || 0;
      }
      if (!pkgCounts[t.packageId]) {
        pkgCounts[t.packageId] = { title: t.packageTitle, count: 0, revenue: 0 };
      }
      pkgCounts[t.packageId].count += 1;
      pkgCounts[t.packageId].revenue += t.finalPrice || 0;
    });

    const bestSeller = Object.values(pkgCounts).sort((a, b) => b.count - a.count)[0];
    const uniqueBuyers = new Set(paidTxs.map((t) => t.userId)).size;

    return {
      totalUsers: usersList.length,
      activeUsers: usersList.filter((u) => u.status === 'active').length,
      uniqueBuyers,
      waitingVerification: waitingTxs.length,
      todayRevenue,
      monthRevenue,
      totalRevenue,
      bestSellerTitle: bestSeller ? `${bestSeller.title} (${bestSeller.count}x)` : '-',
      completedTryouts: resultsList.length,
      salesByPackage: Object.values(pkgCounts),
    };
  }, [resultsList.length, transactions, usersList]);

  // --- Admin Action Handlers ---
  const handleToggleUserStatus = async (u: UserProfile) => {
    const nextStatus = u.status === 'active' ? 'suspended' : 'active';
    try {
      await updateDoc(doc(db, 'users', u.uid), { status: nextStatus });
      await writeAudit('UPDATE_USER_STATUS', 'users', u.uid, `Status ${u.email} diubah ke ${nextStatus}`);
      showToast(`Status ${u.fullName} diubah menjadi ${nextStatus}.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${u.uid}`);
    }
  };

  const handleChangeRole = async (targetUid: string, targetEmail: string, nextRole: UserRoleType) => {
    if (role !== 'SUPER_ADMIN') {
      showToast('Hanya Super Admin yang dapat mengubah role pengguna.', 'error');
      return;
    }
    try {
      await setDoc(doc(db, 'user_roles', targetUid), {
        uid: targetUid,
        role: nextRole,
        updatedAt: serverTimestamp(),
        updatedBy: user?.uid || '',
      });
      await writeAudit('CHANGE_ROLE', 'user_roles', targetUid, `Role ${targetEmail} diubah menjadi ${nextRole}`);
      showToast(`Role ${targetEmail} diperbarui menjadi ${nextRole}.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `user_roles/${targetUid}`);
    }
  };

  // Atomic & Idempotent Payment Verification
  const handleApprovePayment = async (tx: TransactionItem) => {
    if (tx.status === 'Paid') {
      showToast('Transaksi ini sudah diverifikasi sebelumnya.', 'info');
      return;
    }
    const pkg = packagesList.find((p) => p.id === tx.packageId);
    if (!pkg) {
      showToast('Paket transaksi tidak ditemukan.', 'error');
      return;
    }

    setVerifyingId(tx.id);
    try {
      const batch = writeBatch(db);
      const txRef = doc(db, 'transactions', tx.id);
      batch.update(txRef, {
        status: 'Paid',
        verifiedBy: user?.uid || '',
        verifiedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const entId = `${tx.userId}_${tx.packageId}`;
      batch.set(doc(db, 'user_entitlements', entId), {
        id: entId,
        userId: tx.userId,
        packageId: tx.packageId,
        packageTitle: pkg.title,
        examIds: pkg.tryOutIds,
        isLifetime: pkg.isLifetime,
        maxAttempts: pkg.maxAttempts,
        transactionId: tx.id,
        grantedAt: serverTimestamp(),
        grantedBy: user?.uid || 'admin',
      });

      const notifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        targetRole: 'USER',
        targetUserId: tx.userId,
        title: `Pembayaran Disetujui (${tx.invoiceCode})`,
        message: `Paket ${pkg.title} telah aktif di menu Paket Saya dengan akses selamanya.`,
        type: 'payment_approved',
        relatedId: tx.id,
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      await writeAudit(
        'APPROVE_PAYMENT',
        'transactions',
        tx.id,
        `Menyetujui pembayaran ${tx.invoiceCode} (${formatRupiah(tx.finalPrice)}) untuk ${tx.userEmail}`
      );
      setInspectProofTx(null);
      showToast(`Pembayaran ${tx.invoiceCode} disetujui & paket diaktifkan atomik!`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `transactions/${tx.id}`);
    } finally {
      setVerifyingId(null);
    }
  };

  const handleRejectPayment = async (tx: TransactionItem) => {
    if (!rejectReason.trim()) {
      showToast('Masukkan alasan penolakan pembayaran.', 'warning');
      return;
    }
    setVerifyingId(tx.id);
    try {
      await updateDoc(doc(db, 'transactions', tx.id), {
        status: 'Rejected',
        rejectionReason: rejectReason.trim(),
        verifiedBy: user?.uid || '',
        verifiedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAudit(
        'REJECT_PAYMENT',
        'transactions',
        tx.id,
        `Menolak pembayaran ${tx.invoiceCode}: ${rejectReason.trim()}`
      );
      setInspectProofTx(null);
      setRejectReason('');
      showToast(`Pembayaran ${tx.invoiceCode} ditolak.`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
    } finally {
      setVerifyingId(null);
    }
  };

  const freeExam = useMemo(
    () => examsList.find((ex) => ex.isFree || ex.id === 'exam_gratis_1') || null,
    [examsList]
  );

  const isSeedQuestionId = (id: string) => /^(twk|tiu|tkp)_\d{3}$/.test(id);

  const syncQuestionIdsToExam = async (
    targetExam: ExamConfig,
    nextQuestionIds: string[],
    questionPoolOverride?: QuestionCombined[]
  ) => {
    const cleanIds = Array.from(new Set(nextQuestionIds)).slice(0, 150);
    const pool = questionPoolOverride || questions;
    const poolMap = new Map(pool.map((q) => [q.id, q]));
    let twkCount = 0;
    let tiuCount = 0;
    let tkpCount = 0;
    for (const qid of cleanIds) {
      const cat = poolMap.get(qid)?.category;
      if (cat === 'TWK') twkCount++;
      else if (cat === 'TIU') tiuCount++;
      else if (cat === 'TKP') tkpCount++;
    }
    const nextVersion = (targetExam.version || 1) + 1;
    await setDoc(
      doc(db, 'exams', targetExam.id),
      {
        ...targetExam,
        questionIds: cleanIds,
        totalQuestions: cleanIds.length,
        twkCount: twkCount || targetExam.twkCount || 0,
        tiuCount: tiuCount || targetExam.tiuCount || 0,
        tkpCount: tkpCount || targetExam.tkpCount || 0,
        version: nextVersion,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await setDoc(doc(db, 'exam_versions', `${targetExam.id}_v${nextVersion}`), {
      id: `${targetExam.id}_v${nextVersion}`,
      examId: targetExam.id,
      version: nextVersion,
      questionIds: cleanIds,
      createdAt: serverTimestamp(),
    });
  };

  // Bank Soal CRUD
  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQuestion) return;
    const rawId = (editingQuestion.id || `q_${Date.now()}`).trim();
    const qId = rawId.replace(/[^a-zA-Z0-9_-]/g, '_') || `q_${Date.now()}`;
    const cat = (editingQuestion.category || 'TWK') as CategoryCode;
    const correct = (editingQuestion.privateAnswer?.correctAnswer || 'A') as OptionLetter;

    const sanitizeOptImg = (val?: string) => sanitizeQuestionImageUrl(val, 200000);
    const optTextOrDefault = (opt: OptionLetter, rawText?: string, optImg?: string) => {
      const cleaned = (rawText || '').trim();
      if (cleaned) return cleaned;
      return optImg ? `Gambar ${opt}` : '';
    };

    const optAImg = sanitizeOptImg(editingQuestion.optionAImageUrl);
    const optBImg = sanitizeOptImg(editingQuestion.optionBImageUrl);
    const optCImg = sanitizeOptImg(editingQuestion.optionCImageUrl);
    const optDImg = sanitizeOptImg(editingQuestion.optionDImageUrl);
    const optEImg = sanitizeOptImg(editingQuestion.optionEImageUrl);

    const pubDoc: QuestionPublic = {
      id: qId,
      category: cat,
      subcategory: (editingQuestion.subcategory || 'Pilar Negara').trim(),
      prompt: (editingQuestion.prompt || '').trim(),
      imageUrl: sanitizeQuestionImageUrl(editingQuestion.imageUrl, 450000),
      optionA: optTextOrDefault('A', editingQuestion.optionA, optAImg),
      optionB: optTextOrDefault('B', editingQuestion.optionB, optBImg),
      optionC: optTextOrDefault('C', editingQuestion.optionC, optCImg),
      optionD: optTextOrDefault('D', editingQuestion.optionD, optDImg),
      optionE: optTextOrDefault('E', editingQuestion.optionE, optEImg),
      ...(optAImg ? { optionAImageUrl: optAImg } : {}),
      ...(optBImg ? { optionBImageUrl: optBImg } : {}),
      ...(optCImg ? { optionCImageUrl: optCImg } : {}),
      ...(optDImg ? { optionDImageUrl: optDImg } : {}),
      ...(optEImg ? { optionEImageUrl: optEImg } : {}),
      difficulty: (editingQuestion.difficulty || 'Sedang') as DifficultyLevel,
      tags: editingQuestion.tags || ['Reguler'],
      status: (editingQuestion.status || 'published') as 'draft' | 'published' | 'archived',
      isFreeDrilling: editingQuestion.isFreeDrilling ?? true,
    };

    const rawWeights: Record<OptionLetter, number> = {
      A: Number(editingQuestion.privateAnswer?.weightA ?? (correct === 'A' ? 5 : 0)),
      B: Number(editingQuestion.privateAnswer?.weightB ?? (correct === 'B' ? 5 : 0)),
      C: Number(editingQuestion.privateAnswer?.weightC ?? (correct === 'C' ? 5 : 0)),
      D: Number(editingQuestion.privateAnswer?.weightD ?? (correct === 'D' ? 5 : 0)),
      E: Number(editingQuestion.privateAnswer?.weightE ?? (correct === 'E' ? 5 : 0)),
    };

    if (cat === 'TKP') {
      const vals = Object.values(rawWeights);
      const allEq = vals.every((v) => v === vals[0]);
      const maxVal = Math.max(...vals);
      if (allEq || maxVal <= 1) {
        (['A', 'B', 'C', 'D', 'E'] as OptionLetter[]).forEach((o) => {
          rawWeights[o] = o === correct ? 5 : 0;
        });
      }
    }

    const privDoc: QuestionPrivateAnswer = {
      questionId: qId,
      category: cat,
      correctAnswer: correct,
      weightA: rawWeights.A,
      weightB: rawWeights.B,
      weightC: rawWeights.C,
      weightD: rawWeights.D,
      weightE: rawWeights.E,
      explanation: (editingQuestion.privateAnswer?.explanation || 'Pembahasan tersedia.').trim(),
      quickTip: editingQuestion.privateAnswer?.quickTip || '',
      reference: editingQuestion.privateAnswer?.reference || '',
      isFreeDrilling: pubDoc.isFreeDrilling,
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'questions', qId), {
        ...pubDoc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'question_answers_private', qId), {
        ...privDoc,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      const combined = { ...pubDoc, privateAnswer: privDoc };
      const updatedQuestions = (() => {
        const idx = questions.findIndex((p) => p.id === qId);
        if (idx >= 0) {
          const next = [...questions];
          next[idx] = combined;
          return next;
        }
        return [combined, ...questions];
      })();
      setQuestions(updatedQuestions);

      if (freeExam) {
        const currentlyInFree = (freeExam.questionIds || []).includes(qId);
        if (assignToFreeExam && !currentlyInFree) {
          await syncQuestionIdsToExam(
            freeExam,
            [qId, ...(freeExam.questionIds || [])],
            updatedQuestions
          );
        } else if (!assignToFreeExam && currentlyInFree) {
          await syncQuestionIdsToExam(
            freeExam,
            (freeExam.questionIds || []).filter((id) => id !== qId),
            updatedQuestions
          );
        } else if (currentlyInFree) {
          await syncQuestionIdsToExam(freeExam, freeExam.questionIds || [], updatedQuestions);
        }
      }

      await writeAudit('SAVE_QUESTION', 'questions', qId, `Menyimpan soal ${qId} (${cat})`);
      setQModalOpen(false);
      setEditingQuestion(null);
      showToast(
        assignToFreeExam && freeExam
          ? 'Soal disimpan dan disinkronkan ke Try Out SKD Gratis.'
          : 'Soal berhasil disimpan ke bank soal.',
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `questions/${qId}`);
    }
  };

  const handleDeleteQuestion = async () => {
    if (!deletingQuestion) return;
    const qId = deletingQuestion.id;
    try {
      await Promise.all([
        deleteDoc(doc(db, 'questions', qId)),
        deleteDoc(doc(db, 'question_answers_private', qId)),
      ]);
      const remaining = questions.filter((q) => q.id !== qId);
      setQuestions(remaining);
      for (const ex of examsList) {
        if ((ex.questionIds || []).includes(qId)) {
          await syncQuestionIdsToExam(
            ex,
            (ex.questionIds || []).filter((id) => id !== qId),
            remaining
          );
        }
      }
      await writeAudit('DELETE_QUESTION', 'questions', qId, `Menghapus soal ${qId}`);
      setDeletingQuestion(null);
      showToast(`Soal ${qId} berhasil dihapus.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `questions/${qId}`);
    }
  };

  const handleConfirmImportRows = async () => {
    const validRows = importRows.filter((r) => r.errors.length === 0);
    if (validRows.length === 0) {
      showToast('Tidak ada baris valid untuk diimpor.', 'warning');
      return;
    }
    setImporting(true);
    try {
      const chunkSize = 50;
      const importedCombined: QuestionCombined[] = [];
      for (let i = 0; i < validRows.length; i += chunkSize) {
        const slice = validRows.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const r of slice) {
          const pub: QuestionPublic = {
            id: r.id,
            category: r.category,
            subcategory: r.subcategory,
            prompt: r.prompt,
            ...(r.imageUrl ? { imageUrl: sanitizeQuestionImageUrl(r.imageUrl, 450000) } : {}),
            optionA: r.optionA,
            optionB: r.optionB,
            optionC: r.optionC,
            optionD: r.optionD,
            optionE: r.optionE,
            difficulty: r.difficulty,
            tags: r.tags,
            status: 'published',
            isFreeDrilling: true,
          };
          const priv: QuestionPrivateAnswer = {
            questionId: r.id,
            category: r.category,
            correctAnswer: r.correctAnswer,
            weightA: r.weightA,
            weightB: r.weightB,
            weightC: r.weightC,
            weightD: r.weightD,
            weightE: r.weightE,
            explanation: r.explanation,
            reference: r.reference,
            isFreeDrilling: true,
          };
          batch.set(doc(db, 'questions', r.id), {
            ...pub,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'question_answers_private', r.id), {
            ...priv,
            updatedAt: serverTimestamp(),
          });
          importedCombined.push({ ...pub, privateAnswer: priv });
        }
        await batch.commit();
      }

      const mergedMap = new Map(questions.map((q) => [q.id, q]));
      for (const imp of importedCombined) {
        mergedMap.set(imp.id, imp);
      }
      const nextQuestions = Array.from(mergedMap.values());
      setQuestions(nextQuestions);

      if (freeExam && importSyncMode !== 'none') {
        const importedIds = importedCombined.map((q) => q.id);
        const targetIds =
          importSyncMode === 'replace'
            ? importedIds
            : Array.from(new Set([...importedIds, ...(freeExam.questionIds || [])]));
        await syncQuestionIdsToExam(freeExam, targetIds, nextQuestions);
      }

      await writeAudit(
        'IMPORT_QUESTIONS',
        'questions',
        'bulk',
        `Mengimpor ${validRows.length} soal via XLSX/CSV (mode: ${importSyncMode})`
      );
      setImportRows([]);
      showToast(
        importSyncMode === 'replace' && freeExam
          ? `${validRows.length} soal berhasil diimpor dan dijadikan daftar soal Try Out Gratis!`
          : importSyncMode === 'append' && freeExam
            ? `${validRows.length} soal berhasil diimpor dan disinkronkan ke Try Out Gratis!`
            : `${validRows.length} soal berhasil diimpor ke database!`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'questions');
    } finally {
      setImporting(false);
    }
  };

  // Package Save
  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPkg) return;
    const pkgId = editingPkg.id || `pkg_${Date.now()}`;
    const payload: PackageItem = {
      id: pkgId,
      title: editingPkg.title || 'Paket Baru',
      subtitle: editingPkg.subtitle || 'HOTS · FR 2026',
      description: editingPkg.description || '',
      examCountLabel: editingPkg.examCountLabel || '1',
      normalPrice: Number(editingPkg.normalPrice ?? 0),
      promoPrice: Number(editingPkg.promoPrice ?? 0),
      tryOutIds: editingPkg.tryOutIds || [],
      bonusList: editingPkg.bonusList || ['Akses selamanya', 'Pembahasan lengkap'],
      maxAttempts: Number(editingPkg.maxAttempts ?? 0),
      validityDays: null,
      isLifetime: true,
      isActive: editingPkg.isActive ?? true,
      isFeatured: editingPkg.isFeatured ?? false,
      promoLabel: editingPkg.promoLabel || '',
      badgeText: editingPkg.badgeText || '',
      orderIndex: Number(editingPkg.orderIndex ?? packagesList.length + 1),
    };
    try {
      await setDoc(doc(db, 'packages', pkgId), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      await writeAudit('SAVE_PACKAGE', 'packages', pkgId, `Menyimpan paket ${payload.title}`);
      setPkgModalOpen(false);
      setEditingPkg(null);
      showToast('Paket berhasil disimpan.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `packages/${pkgId}`);
    }
  };

  // Exam Save with Versioning
  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExam) return;
    const examId = editingExam.id || `exam_${Date.now()}`;
    const nextVersion = (editingExam.version || 0) + 1;
    const rawIds =
      editingExam.questionIds && editingExam.questionIds.length > 0
        ? editingExam.questionIds
        : questions.filter((q) => q.status === 'published').slice(0, 110).map((q) => q.id);
    const qIds = Array.from(new Set(rawIds)).slice(0, 150);

    const qMap = new Map(questions.map((q) => [q.id, q]));
    let twkCnt = 0;
    let tiuCnt = 0;
    let tkpCnt = 0;
    for (const qid of qIds) {
      const c = qMap.get(qid)?.category;
      if (c === 'TWK') twkCnt++;
      else if (c === 'TIU') tiuCnt++;
      else if (c === 'TKP') tkpCnt++;
    }

    const payload: ExamConfig = {
      id: examId,
      title: editingExam.title || 'Try Out Baru',
      description: editingExam.description || '',
      examType: editingExam.examType || 'SKD_FR',
      year: Number(editingExam.year || 2026),
      packageId: editingExam.packageId || 'pkg_fr_satuan',
      questionIds: qIds,
      durationMinutes: Number(editingExam.durationMinutes || 100),
      totalQuestions: Math.max(1, qIds.length),
      twkCount: twkCnt || Number(editingExam.twkCount || 0),
      tiuCount: tiuCnt || Number(editingExam.tiuCount || 0),
      tkpCount: tkpCnt || Number(editingExam.tkpCount || 0),
      passingGradeTwk: Number(editingExam.passingGradeTwk ?? 65),
      passingGradeTiu: Number(editingExam.passingGradeTiu ?? 80),
      passingGradeTkp: Number(editingExam.passingGradeTkp ?? 166),
      isFree: Boolean(editingExam.isFree),
      maxAttempts: Number(editingExam.maxAttempts ?? 0),
      startAtMs: editingExam.startAtMs ?? null,
      endAtMs: editingExam.endAtMs ?? null,
      requireTargetAgency: Boolean(editingExam.requireTargetAgency),
      allowDiscussion: editingExam.allowDiscussion ?? true,
      shuffleQuestions: Boolean(editingExam.shuffleQuestions),
      shuffleOptions: Boolean(editingExam.shuffleOptions),
      status: editingExam.status || 'published',
      version: nextVersion,
    };

    try {
      await setDoc(doc(db, 'exams', examId), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'exam_versions', `${examId}_v${nextVersion}`), {
        id: `${examId}_v${nextVersion}`,
        examId,
        version: nextVersion,
        questionIds: qIds,
        createdAt: serverTimestamp(),
      });
      await writeAudit('SAVE_EXAM', 'exams', examId, `Menyimpan Try Out ${payload.title} (v${nextVersion})`);
      setExamModalOpen(false);
      setEditingExam(null);
      showToast('Try Out & snapshot versi soal berhasil disimpan.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `exams/${examId}`);
    }
  };

  // Voucher Save
  const handleSaveVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVoucher || !editingVoucher.code) return;
    const code = editingVoucher.code.trim().toUpperCase();
    const vId = editingVoucher.id || `v_${code.toLowerCase()}`;
    const payload: VoucherItem = {
      id: vId,
      code,
      type: editingVoucher.type || 'percentage',
      value: Number(editingVoucher.value || 0),
      validUntil: editingVoucher.validUntil || '2026-12-31',
      maxQuota: Number(editingVoucher.maxQuota || 100),
      usedCount: Number(editingVoucher.usedCount || 0),
      maxPerUser: Number(editingVoucher.maxPerUser || 1),
      applicablePackageIds: editingVoucher.applicablePackageIds || [],
      minTransaction: Number(editingVoucher.minTransaction || 0),
      isActive: editingVoucher.isActive ?? true,
    };
    try {
      await setDoc(doc(db, 'vouchers', vId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
      await writeAudit('SAVE_VOUCHER', 'vouchers', vId, `Menyimpan voucher ${code}`);
      setVoucherModalOpen(false);
      setEditingVoucher(null);
      showToast(`Voucher ${code} berhasil disimpan.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `vouchers/${vId}`);
    }
  };

  // Settings Save
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (role !== 'SUPER_ADMIN') {
      showToast('Hanya Super Admin yang dapat mengubah pengaturan website global.', 'error');
      return;
    }
    setSavingSettings(true);
    try {
      await setDoc(doc(db, 'app_settings', 'global'), {
        ...settingsDraft,
        updatedAt: serverTimestamp(),
      });
      await writeAudit('UPDATE_SETTINGS', 'app_settings', 'global', 'Memperbarui konfigurasi website dinamis');
      showToast('Pengaturan website berhasil disimpan permanen.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan pengaturan website.';
      showToast(`Gagal menyimpan: ${msg}`, 'error');
      handleFirestoreError(err, OperationType.WRITE, 'app_settings/global');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveRanking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRanking) return;
    const displayName = editingRanking.displayName.trim();
    if (!displayName) {
      showToast('Nama tampilan peserta tidak boleh kosong.', 'warning');
      return;
    }
    const twk = Math.max(0, Math.min(250, Number(editingRanking.twkScore) || 0));
    const tiu = Math.max(0, Math.min(250, Number(editingRanking.tiuScore) || 0));
    const tkp = Math.max(0, Math.min(300, Number(editingRanking.tkpScore) || 0));
    const total = twk + tiu + tkp;
    const duration = Math.max(0, Number(editingRanking.durationSeconds) || 0);

    setSavingRanking(true);
    try {
      await updateDoc(doc(db, 'leaderboards', editingRanking.id), {
        displayName,
        twkScore: twk,
        tiuScore: tiu,
        tkpScore: tkp,
        totalScore: total,
        durationSeconds: duration,
      });
      await writeAudit(
        'UPDATE_LEADERBOARD',
        'leaderboards',
        editingRanking.id,
        `Mengubah entri ranking ${displayName} (${total})`
      );
      setEditingRanking(null);
      showToast('Data ranking peserta berhasil diperbarui.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memperbarui ranking.';
      showToast(msg, 'error');
      handleFirestoreError(err, OperationType.UPDATE, `leaderboards/${editingRanking.id}`);
    } finally {
      setSavingRanking(false);
    }
  };

  const handleDeleteRanking = async () => {
    if (!deletingRanking) return;
    setSavingRanking(true);
    try {
      await deleteDoc(doc(db, 'leaderboards', deletingRanking.id));
      await writeAudit(
        'DELETE_LEADERBOARD',
        'leaderboards',
        deletingRanking.id,
        `Menghapus entri ranking ${deletingRanking.displayName}`
      );
      setDeletingRanking(null);
      showToast('Entri ranking peserta berhasil dihapus.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus entri ranking.';
      showToast(msg, 'error');
      handleFirestoreError(err, OperationType.DELETE, `leaderboards/${deletingRanking.id}`);
    } finally {
      setSavingRanking(false);
    }
  };

  const handleSyncRankingsFromResults = async () => {
    if (resultsList.length === 0) {
      showToast('Belum ada riwayat hasil ujian untuk disinkronkan.', 'info');
      return;
    }
    setSavingRanking(true);
    try {
      const existingMap = new Map<string, LeaderboardEntry>();
      leaderboard.forEach((l) => existingMap.set(`${l.examId}_${l.userId}`, l));

      const bestByPair = new Map<string, ExamResult>();
      resultsList.forEach((r) => {
        const key = `${r.examId}_${r.userId}`;
        const prev = bestByPair.get(key);
        if (
          !prev ||
          r.totalScore > prev.totalScore ||
          (r.totalScore === prev.totalScore && r.durationSeconds < prev.durationSeconds)
        ) {
          bestByPair.set(key, r);
        }
      });

      const batch = writeBatch(db);
      let syncedCount = 0;
      bestByPair.forEach((r, key) => {
        const current = existingMap.get(key);
        if (
          !current ||
          r.totalScore > current.totalScore ||
          (r.totalScore === current.totalScore && r.durationSeconds < current.durationSeconds)
        ) {
          const safeName = (r.userName || 'Peserta SKD').trim().slice(0, 80) || 'Peserta SKD';
          batch.set(doc(db, 'leaderboards', key), {
            id: key,
            examId: r.examId,
            examTitle: r.examTitle,
            packageId: r.packageId,
            userId: r.userId,
            displayName: safeName,
            ...(r.targetAgency ? { targetAgency: r.targetAgency } : {}),
            twkScore: r.twkScore,
            tiuScore: r.tiuScore,
            tkpScore: r.tkpScore,
            totalScore: r.totalScore,
            durationSeconds: r.durationSeconds,
            completedAt: r.completedAt || serverTimestamp(),
            createdAt: serverTimestamp(),
          });
          syncedCount += 1;
        }
      });

      if (syncedCount === 0) {
        showToast('Seluruh ranking peserta sudah sinkron dengan hasil ujian.', 'info');
      } else {
        await batch.commit();
        await writeAudit(
          'SYNC_LEADERBOARD',
          'leaderboards',
          'bulk',
          `Menyinkronkan ${syncedCount} entri ranking dari riwayat hasil ujian`
        );
        showToast(`${syncedCount} data ranking berhasil disinkronkan otomatis!`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan ranking.';
      showToast(msg, 'error');
      handleFirestoreError(err, OperationType.WRITE, 'leaderboards');
    } finally {
      setSavingRanking(false);
    }
  };

  const handleRecalculateResultsFromAttempts = async () => {
    if (role !== 'SUPER_ADMIN') {
      showToast('Hanya Super Admin yang dapat melakukan rekalkulasi nilai ujian.', 'warning');
      return;
    }
    setSavingRanking(true);
    try {
      const [attSnap, qSnap, pSnap] = await Promise.all([
        getDocs(collection(db, 'exam_attempts')),
        getDocs(collection(db, 'questions')),
        getDocs(collection(db, 'question_answers_private')),
      ]);

      const attemptMap = new Map<string, ExamAttempt>();
      attSnap.docs.forEach((d) => {
        attemptMap.set(d.id, d.data() as ExamAttempt);
      });

      const qPubMap = new Map<string, QuestionPublic>();
      qSnap.docs.forEach((d) => {
        qPubMap.set(d.id, d.data() as QuestionPublic);
      });

      const privMap: Record<string, QuestionPrivateAnswer> = {};
      pSnap.docs.forEach((d) => {
        privMap[d.id] = d.data() as QuestionPrivateAnswer;
      });
      questions.forEach((q) => {
        if (!qPubMap.has(q.id)) qPubMap.set(q.id, q);
        if (!privMap[q.id] && q.privateAnswer) privMap[q.id] = q.privateAnswer;
      });

      const examsById = new Map(examsList.map((e) => [e.id, e]));
      const updatedResults: ExamResult[] = [];

      const batch = writeBatch(db);
      let updatedCount = 0;

      for (const res of resultsList) {
        const att = attemptMap.get(res.attemptId);
        if (!att) {
          updatedResults.push(res);
          continue;
        }
        const examCfg = examsById.get(res.examId);
        const qIds =
          att.questionOrder && att.questionOrder.length > 0
            ? att.questionOrder
            : examCfg?.questionIds || [];
        const attemptQuestions = qIds
          .map((id) => qPubMap.get(id))
          .filter(Boolean) as QuestionPublic[];

        if (attemptQuestions.length === 0) {
          updatedResults.push(res);
          continue;
        }

        const summary = evaluateSkdAttempt(attemptQuestions, privMap, att.answers || {}, {
          passingGradeTwk: res.passingGradeTwk ?? examCfg?.passingGradeTwk ?? 65,
          passingGradeTiu: res.passingGradeTiu ?? examCfg?.passingGradeTiu ?? 80,
          passingGradeTkp: res.passingGradeTkp ?? examCfg?.passingGradeTkp ?? 166,
        });

        const nextRes: ExamResult = {
          ...res,
          twkScore: summary.twkScore,
          tiuScore: summary.tiuScore,
          tkpScore: summary.tkpScore,
          totalScore: summary.totalScore,
          passedPassingGrade: summary.passedPassingGrade,
          twkCorrect: summary.twkCorrect,
          twkWrong: summary.twkWrong,
          tiuCorrect: summary.tiuCorrect,
          tiuWrong: summary.tiuWrong,
          unansweredCount: summary.unansweredCount,
          tkpWeightBreakdown: summary.tkpWeightBreakdown,
          weakTopics: summary.weakTopics,
        };
        updatedResults.push(nextRes);

        if (
          nextRes.twkScore !== res.twkScore ||
          nextRes.tiuScore !== res.tiuScore ||
          nextRes.tkpScore !== res.tkpScore ||
          nextRes.totalScore !== res.totalScore
        ) {
          batch.update(doc(db, 'exam_results', res.id), {
            twkScore: nextRes.twkScore,
            tiuScore: nextRes.tiuScore,
            tkpScore: nextRes.tkpScore,
            totalScore: nextRes.totalScore,
            passedPassingGrade: nextRes.passedPassingGrade,
            twkCorrect: nextRes.twkCorrect,
            twkWrong: nextRes.twkWrong,
            tiuCorrect: nextRes.tiuCorrect,
            tiuWrong: nextRes.tiuWrong,
            unansweredCount: nextRes.unansweredCount,
            tkpWeightBreakdown: nextRes.tkpWeightBreakdown,
            weakTopics: nextRes.weakTopics,
          });
          updatedCount += 1;
        }
      }

      const bestByPair = new Map<string, ExamResult>();
      updatedResults.forEach((r) => {
        const key = `${r.examId}_${r.userId}`;
        const prev = bestByPair.get(key);
        if (
          !prev ||
          r.totalScore > prev.totalScore ||
          (r.totalScore === prev.totalScore && r.durationSeconds < prev.durationSeconds)
        ) {
          bestByPair.set(key, r);
        }
      });

      const existingLbMap = new Map<string, LeaderboardEntry>();
      leaderboard.forEach((l) => existingLbMap.set(`${l.examId}_${l.userId}`, l));

      let lbSynced = 0;
      bestByPair.forEach((r, key) => {
        const cur = existingLbMap.get(key);
        if (
          !cur ||
          cur.tkpScore !== r.tkpScore ||
          cur.totalScore !== r.totalScore ||
          cur.twkScore !== r.twkScore ||
          cur.tiuScore !== r.tiuScore
        ) {
          const safeName = (r.userName || 'Peserta SKD').trim().slice(0, 80) || 'Peserta SKD';
          batch.set(doc(db, 'leaderboards', key), {
            id: key,
            examId: r.examId,
            examTitle: r.examTitle,
            packageId: r.packageId,
            userId: r.userId,
            displayName: safeName,
            ...(r.targetAgency ? { targetAgency: r.targetAgency } : {}),
            twkScore: r.twkScore,
            tiuScore: r.tiuScore,
            tkpScore: r.tkpScore,
            totalScore: r.totalScore,
            durationSeconds: r.durationSeconds,
            completedAt: r.completedAt || serverTimestamp(),
            createdAt: serverTimestamp(),
          });
          lbSynced += 1;
        }
      });

      if (updatedCount === 0 && lbSynced === 0) {
        showToast('Semua skor TKP dan ranking peserta sudah sesuai.', 'info');
      } else {
        await batch.commit();
        await writeAudit(
          'RECALCULATE_SCORES',
          'exam_results',
          'bulk',
          `Merekalkulasi ulang ${updatedCount} hasil ujian dan ${lbSynced} ranking peserta`
        );
        showToast(
          `Rekalkulasi selesai! ${updatedCount} hasil ujian & ${lbSynced} ranking diperbarui.`,
          'success'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal merekalkulasi nilai ujian.';
      showToast(msg, 'error');
      handleFirestoreError(err, OperationType.WRITE, 'exam_results');
    } finally {
      setSavingRanking(false);
    }
  };

  const handleExportTransactionsXlsx = () => {
    const rows = transactions.map((t) => ({
      Invoice: t.invoiceCode,
      Nama: t.userName,
      Email: t.userEmail,
      Paket: t.packageTitle,
      HargaDasar: t.basePrice,
      Diskon: t.discountAmount,
      TotalAkhir: t.finalPrice,
      Metode: t.paymentMethod,
      Status: t.status,
      Tanggal: formatWIB(t.createdAt),
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Transaksi_ERKA');
    XLSX.writeFile(wb, `Transaksi_ERKA_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const adminNav: { id: AdminMenu; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dashboard', label: 'Dashboard Admin', icon: LayoutDashboard },
    { id: 'users', label: 'Manajemen Pengguna', icon: Users },
    { id: 'admins', label: 'Manajemen Administrator', icon: ShieldCheck },
    { id: 'questions', label: 'Bank Soal', icon: BookOpen },
    { id: 'categories', label: 'Kategori Soal', icon: FolderKanban },
    { id: 'exams', label: 'Manajemen Try Out', icon: ClipboardList },
    { id: 'packages', label: 'Manajemen Paket', icon: Package },
    { id: 'transactions', label: 'Transaksi', icon: CreditCard },
    { id: 'verifications', label: 'Verifikasi Pembayaran', icon: CheckCircle2 },
    { id: 'vouchers', label: 'Voucher dan Promo', icon: Tag },
    { id: 'rankings', label: 'Ranking Peserta', icon: Trophy },
    { id: 'finance', label: 'Laporan Keuangan', icon: FileSpreadsheet },
    { id: 'notifications', label: 'Notifikasi', icon: Bell },
    { id: 'settings', label: 'Pengaturan Website', icon: Settings },
    { id: 'audit', label: 'Audit Log', icon: Activity },
  ];

  const filteredQuestions = questions.filter((q) => {
    const matchCat = qCategoryFilter === 'ALL' || q.category === qCategoryFilter;
    const needle = searchText.toLowerCase();
    const matchText =
      !needle ||
      q.id.toLowerCase().includes(needle) ||
      q.prompt.toLowerCase().includes(needle) ||
      q.subcategory.toLowerCase().includes(needle);
    return matchCat && matchText;
  });

  const filteredTransactions = transactions.filter((t) => {
    const matchStatus = txStatusFilter === 'ALL' || t.status === txStatusFilter;
    const matchText =
      !searchText ||
      t.invoiceCode.toLowerCase().includes(searchText.toLowerCase()) ||
      t.userEmail.toLowerCase().includes(searchText.toLowerCase()) ||
      t.userName.toLowerCase().includes(searchText.toLowerCase());
    return matchStatus && matchText;
  });

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-[#0F172A] text-slate-200 flex-col justify-between sticky top-0 h-screen">
        <div className="overflow-y-auto">
          <div className="h-16 px-5 border-b border-slate-800 flex items-center justify-between">
            <span className="inline-flex items-center gap-2.5 text-sm font-extrabold text-white min-w-0">
              <img
                src={appSettings.logoUrl || '/assets/aistudio/ERKA_Academy_Emblem_Badge_a25e44da.png'}
                alt={`Logo ${appSettings.appName}`}
                className="w-8 h-8 rounded-full object-cover shrink-0 border border-slate-700"
              />
              <span className="truncate">ADMIN · {appSettings.appName}</span>
            </span>
          </div>
          <nav className="p-3 space-y-1">
            {adminNav.map((item) => {
              const Icon = item.icon;
              const active = menu === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMenu(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'verifications' && analytics.waitingVerification > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#F59E0B] text-white text-[10px] font-bold">
                      {analytics.waitingVerification}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onBackParticipant}
            className="w-full flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-teal-300 hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
            Ke Dashboard Peserta
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-[#0F172A]/60 flex">
          <div className="w-64 bg-[#0F172A] text-white h-full p-4 overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <span className="inline-flex items-center gap-2 text-sm font-extrabold">
                <img
                  src={appSettings.logoUrl || '/assets/aistudio/ERKA_Academy_Emblem_Badge_a25e44da.png'}
                  alt={`Logo ${appSettings.appName}`}
                  className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-700"
                />
                <span>Panel Admin</span>
              </span>
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Tutup">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="mt-3 space-y-1">
              {adminNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMenu(item.id);
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold ${
                      menu === item.id ? 'bg-[#2563EB] text-white' : 'text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Menu Admin"
              className="lg:hidden p-2 rounded-lg text-slate-700"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-extrabold text-[#0F172A]">
              {adminNav.find((n) => n.id === menu)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            {questions.length === 0 && (
              <button
                type="button"
                onClick={async () => {
                  await seedInitialPlatformData();
                  showToast('Bank soal 110 item & paket awal berhasil diinisialisasi.', 'success');
                }}
                className="px-3 py-1.5 rounded-lg bg-[#14B8A6] text-white text-xs font-bold"
              >
                Inisialisasi Data Awal
              </button>
            )}
            <button
              type="button"
              onClick={onGoHome}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
            >
              Beranda
            </button>
          </div>
        </header>

        <main className="p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
          {/* 1. DASHBOARD ADMIN */}
          {menu === 'dashboard' && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Pengguna Terdaftar</div>
                  <div className="mt-1 text-2xl font-extrabold tabular-nums">{analytics.totalUsers}</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Pengguna Aktif</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#14B8A6] tabular-nums">
                    {analytics.activeUsers}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Total Pembeli</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#2563EB] tabular-nums">
                    {analytics.uniqueBuyers}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Menunggu Verifikasi</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#F59E0B] tabular-nums">
                    {analytics.waitingVerification}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Try Out Selesai</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#22C55E] tabular-nums">
                    {analytics.completedTryouts}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Pendapatan Hari Ini</div>
                  <div className="mt-1 text-xl font-extrabold tabular-nums">
                    {formatRupiah(analytics.todayRevenue)}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Pendapatan Bulan Ini</div>
                  <div className="mt-1 text-xl font-extrabold tabular-nums">
                    {formatRupiah(analytics.monthRevenue)}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Total Pendapatan</div>
                  <div className="mt-1 text-xl font-extrabold text-[#2563EB] tabular-nums">
                    {formatRupiah(analytics.totalRevenue)}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs text-slate-500">Paket Paling Laris</div>
                  <div className="mt-1 text-sm font-bold text-[#0F172A] truncate">
                    {analytics.bestSellerTitle}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-sm font-bold text-[#0F172A] mb-4">
                  Penjualan Paket (Data Aktual)
                </h2>
                {analytics.salesByPackage.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    Belum ada transaksi berstatus Paid.
                  </p>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.salesByPackage}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="title" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Bar dataKey="revenue" name="Pendapatan (Rp)" fill="#2563EB" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </>
          )}

          {/* 2. MANAJEMEN PENGGUNA */}
          {menu === 'users' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 max-w-xs">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Cari nama atau email..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <span className="text-xs text-slate-500">Total: {usersList.length} pengguna</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th className="py-3 px-4">Nama</th>
                      <th className="py-3 px-4">Email</th>
                      <th className="py-3 px-4">WhatsApp</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {usersList
                      .filter(
                        (u) =>
                          !searchText ||
                          u.fullName.toLowerCase().includes(searchText.toLowerCase()) ||
                          u.email.toLowerCase().includes(searchText.toLowerCase())
                      )
                      .map((u) => (
                        <tr key={u.uid}>
                          <td className="py-3 px-4 font-bold text-[#0F172A]">{u.fullName}</td>
                          <td className="py-3 px-4">{u.email}</td>
                          <td className="py-3 px-4">{u.whatsapp || '-'}</td>
                          <td className="py-3 px-4 font-semibold">
                            {rolesMap[u.uid]?.role || 'USER'}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`font-bold ${
                                u.status === 'active' ? 'text-[#22C55E]' : 'text-[#EF4444]'
                              }`}
                            >
                              {u.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleUserStatus(u)}
                              className="px-3 py-1 rounded-lg border border-slate-300 font-semibold hover:bg-slate-50"
                            >
                              {u.status === 'active' ? 'Tangguhkan' : 'Aktifkan'}
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3. MANAJEMEN ADMINISTRATOR */}
          {menu === 'admins' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div>
                <h2 className="text-base font-extrabold text-[#0F172A]">
                  Manajemen Hak Akses Administrator
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Hanya Super Admin yang dapat menetapkan atau mencabut hak akses Admin pada koleksi otoritatif <code>user_roles</code>.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th className="py-3 px-4">Pengguna</th>
                      <th className="py-3 px-4">Email</th>
                      <th className="py-3 px-4">Role Saat Ini</th>
                      <th className="py-3 px-4 text-right">Ubah Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {usersList.map((u) => {
                      const currentRole = rolesMap[u.uid]?.role || 'USER';
                      return (
                        <tr key={u.uid}>
                          <td className="py-3 px-4 font-bold">{u.fullName}</td>
                          <td className="py-3 px-4">{u.email}</td>
                          <td className="py-3 px-4 font-bold text-[#2563EB]">{currentRole}</td>
                          <td className="py-3 px-4 text-right space-x-1.5">
                            {(['USER', 'ADMIN', 'SUPER_ADMIN'] as UserRoleType[]).map((r) => (
                              <button
                                key={r}
                                type="button"
                                disabled={role !== 'SUPER_ADMIN' || currentRole === r}
                                onClick={() => handleChangeRole(u.uid, u.email, r)}
                                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                                  currentRole === r
                                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                                    : 'border-slate-300 hover:bg-slate-50 disabled:opacity-40'
                                }`}
                              >
                                {r}
                              </button>
                            ))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4. BANK SOAL (CRUD + XLSX/CSV Import + CAT Preview) */}
          {menu === 'questions' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Cari ID, soal, atau subkategori..."
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs w-60"
                  />
                  <select
                    value={qCategoryFilter}
                    onChange={(e) => setQCategoryFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="ALL">Semua Kategori ({questions.length})</option>
                    <option value="TWK">TWK</option>
                    <option value="TIU">TIU</option>
                    <option value="TKP">TKP</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {freeExam && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingExam(freeExam);
                        setExamQSearch('');
                        setExamQCategory('ALL');
                        setExamModalOpen(true);
                      }}
                      className="px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 text-[#2563EB] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-blue-100"
                    >
                      <ClipboardList className="w-3.5 h-3.5" />
                      Atur Soal Try Out Gratis ({freeExam.questionIds?.length || 0})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={downloadQuestionTemplateXlsx}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-slate-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Template Excel
                  </button>
                  <label className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Import XLSX / CSV
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const parsed = await parseQuestionSpreadsheet(f);
                        setImportRows(parsed);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => exportQuestionsToXlsx(questions)}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-slate-50"
                  >
                    Export Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingQuestion({
                        category: 'TWK',
                        subcategory: 'Pilar Negara',
                        difficulty: 'Sedang',
                        status: 'published',
                        isFreeDrilling: true,
                        tags: ['Reguler'],
                        privateAnswer: {
                          questionId: '',
                          category: 'TWK',
                          correctAnswer: 'A',
                          explanation: '',
                        },
                      });
                      setShowOptionImages(false);
                      setAssignToFreeExam(true);
                      setQModalOpen(true);
                    }}
                    className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Soal
                  </button>
                </div>
              </div>

              {/* Bulk Import Preview & Error Report */}
              {importRows.length > 0 && (
                <div className="bg-white rounded-2xl border border-blue-300 p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#0F172A]">
                        Preview Hasil Import ({importRows.length} baris)
                      </h3>
                      <p className="text-xs text-slate-600">
                        Valid: {importRows.filter((r) => r.errors.length === 0).length} · Bermasalah:{' '}
                        {importRows.filter((r) => r.errors.length > 0).length}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {freeExam && (
                        <select
                          value={importSyncMode}
                          onChange={(e) =>
                            setImportSyncMode(e.target.value as 'none' | 'append' | 'replace')
                          }
                          className="px-3 py-1.5 rounded-lg border border-blue-300 bg-blue-50 text-xs font-semibold text-[#0F172A]"
                        >
                          <option value="append">Tambahkan ke Try Out Gratis</option>
                          <option value="replace">Jadikan Seluruh Soal Try Out Gratis</option>
                          <option value="none">Simpan ke Bank Soal Saja</option>
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => setImportRows([])}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmImportRows}
                        disabled={importing}
                        className="px-4 py-1.5 rounded-lg bg-[#14B8A6] text-white text-xs font-bold"
                      >
                        {importing ? 'Mengimpor...' : 'Simpan Soal Valid'}
                      </button>
                    </div>
                  </div>
                  <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3">Baris</th>
                          <th className="py-2 px-3">ID</th>
                          <th className="py-2 px-3">Kategori</th>
                          <th className="py-2 px-3">Pertanyaan</th>
                          <th className="py-2 px-3">Status Validasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {importRows.map((r) => (
                          <tr key={r.rowIndex}>
                            <td className="py-2 px-3 font-mono-num">#{r.rowIndex}</td>
                            <td className="py-2 px-3 font-mono-num text-[11px]">{r.id}</td>
                            <td className="py-2 px-3 font-bold">{r.category}</td>
                            <td className="py-2 px-3 truncate max-w-xs">{r.prompt}</td>
                            <td className="py-2 px-3">
                              {r.errors.length === 0 ? (
                                <span className="text-[#22C55E] font-bold">Valid</span>
                              ) : (
                                <span className="text-[#EF4444]">{r.errors.join('; ')}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th className="py-3 px-4">ID</th>
                      <th className="py-3 px-4">Kategori</th>
                      <th className="py-3 px-4">Pertanyaan</th>
                      <th className="py-3 px-4">Kunci</th>
                      <th className="py-3 px-4">Status / Paket</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(showAllQuestions ? filteredQuestions : filteredQuestions.slice(0, 60)).map(
                      (q) => {
                        const inFree = freeExam?.questionIds?.includes(q.id);
                        return (
                          <tr key={q.id}>
                            <td className="py-3 px-4 font-mono-num text-[11px]">{q.id}</td>
                            <td className="py-3 px-4">
                              <span className="font-bold text-[#2563EB]">{q.category}</span>
                              <div className="text-[11px] text-slate-500">{q.subcategory}</div>
                            </td>
                            <td className="py-3 px-4 max-w-md">
                              <div className="flex items-center gap-2.5">
                                {q.imageUrl && (
                                  <img
                                    src={q.imageUrl}
                                    alt={`Gambar ${q.id}`}
                                    className="w-10 h-10 rounded-lg border border-slate-200 object-cover shrink-0 bg-slate-50"
                                  />
                                )}
                                <div className="min-w-0">
                                  <div className="truncate">{q.prompt}</div>
                                  {(q.imageUrl ||
                                    q.optionAImageUrl ||
                                    q.optionBImageUrl ||
                                    q.optionCImageUrl ||
                                    q.optionDImageUrl ||
                                    q.optionEImageUrl) && (
                                    <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                      <ImageIcon className="w-2.5 h-2.5" />
                                      Soal Bergambar
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 font-bold">
                              {q.privateAnswer?.correctAnswer || '-'}
                            </td>
                            <td className="py-3 px-4 space-y-1">
                              <div>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    q.status === 'published'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {q.status}
                                </span>
                              </div>
                              {inFree && (
                                <div>
                                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#2563EB] text-[10px] font-bold">
                                    Try Out Gratis
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setPreviewQuestion(q)}
                                className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 inline-flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" />
                                Preview
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingQuestion(q);
                                  setShowOptionImages(
                                    Boolean(
                                      q.optionAImageUrl ||
                                        q.optionBImageUrl ||
                                        q.optionCImageUrl ||
                                        q.optionDImageUrl ||
                                        q.optionEImageUrl
                                    )
                                  );
                                  setAssignToFreeExam(
                                    Boolean(freeExam?.questionIds?.includes(q.id))
                                  );
                                  setQModalOpen(true);
                                }}
                                className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-50"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingQuestion({
                                    ...q,
                                    id: `${q.id}_copy_${Date.now().toString().slice(-4)}`,
                                  });
                                  setShowOptionImages(
                                    Boolean(
                                      q.optionAImageUrl ||
                                        q.optionBImageUrl ||
                                        q.optionCImageUrl ||
                                        q.optionDImageUrl ||
                                        q.optionEImageUrl
                                    )
                                  );
                                  setAssignToFreeExam(true);
                                  setQModalOpen(true);
                                }}
                                className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 inline-flex items-center gap-1"
                              >
                                <Copy className="w-3 h-3" />
                                Duplikasi
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingQuestion(q)}
                                className="px-2 py-1 rounded border border-red-200 text-[#EF4444] hover:bg-red-50 inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3 h-3" />
                                Hapus
                              </button>
                            </td>
                          </tr>
                        );
                      }
                    )}
                  </tbody>
                </table>
                {filteredQuestions.length > 60 && (
                  <div className="p-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
                    <span className="text-slate-600">
                      Menampilkan {showAllQuestions ? filteredQuestions.length : 60} dari{' '}
                      {filteredQuestions.length} soal
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllQuestions((v) => !v)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-bold text-[#2563EB] hover:bg-slate-100"
                    >
                      {showAllQuestions
                        ? 'Tampilkan 60 Soal Teratas'
                        : `Tampilkan Semua (${filteredQuestions.length} Soal)`}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 5. KATEGORI SOAL */}
          {menu === 'categories' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {DEFAULT_CATEGORIES.map((cat) => (
                <div key={cat.id} className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="text-xs font-bold text-[#2563EB]">{cat.code}</div>
                  <h3 className="text-base font-extrabold text-[#0F172A] mt-1">{cat.name}</h3>
                  <div className="mt-2 text-xs text-slate-500">
                    Default: {cat.defaultQuestionCount} Soal · PG {cat.defaultPassingGrade}
                  </div>
                  <ul className="mt-4 space-y-1.5 text-xs text-slate-700">
                    {cat.subcategories.map((sub) => (
                      <li key={sub} className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                        {sub}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {/* 6. MANAJEMEN TRY OUT */}
          {menu === 'exams' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setEditingExam({
                      title: 'Try Out SKD Baru 2026',
                      examType: 'SKD_FR',
                      year: 2026,
                      packageId: 'pkg_fr_satuan',
                      questionIds: questions
                        .filter((q) => q.status === 'published')
                        .slice(0, 110)
                        .map((q) => q.id),
                      durationMinutes: 100,
                      passingGradeTwk: 65,
                      passingGradeTiu: 80,
                      passingGradeTkp: 166,
                      allowDiscussion: true,
                      status: 'published',
                    });
                    setExamQSearch('');
                    setExamQCategory('ALL');
                    setExamModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Buat Try Out Baru
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {examsList.map((ex) => (
                  <div key={ex.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex justify-between text-xs text-slate-500">
                        <span className="font-bold text-[#2563EB]">
                          {ex.examType} · v{ex.version}
                        </span>
                        <span>{ex.status}</span>
                      </div>
                      <h3 className="mt-1 text-base font-bold text-[#0F172A]">{ex.title}</h3>
                      <p className="mt-1 text-xs text-slate-600">{ex.description}</p>
                      <div className="mt-3 text-xs text-slate-500 space-y-1">
                        <div>
                          {ex.questionIds?.length || ex.totalQuestions} Soal Terpasang ·{' '}
                          {ex.durationMinutes} Menit · PG ({ex.passingGradeTwk}/{ex.passingGradeTiu}/
                          {ex.passingGradeTkp})
                        </div>
                        {(ex.startAtMs || ex.endAtMs) && (
                          <div className="text-[11px] font-semibold text-[#2563EB]">
                            Jadwal: {ex.startAtMs ? formatWIB(ex.startAtMs) : 'Sekarang'} –{' '}
                            {ex.endAtMs ? formatWIB(ex.endAtMs) : 'Selesai'}
                          </div>
                        )}
                        {ex.requireTargetAgency && (
                          <div className="text-[11px] font-semibold text-[#14B8A6]">
                            Wajib isi instansi CPNS tujuan sebelum mulai
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingExam(ex);
                        setExamQSearch('');
                        setExamQCategory('ALL');
                        setExamModalOpen(true);
                      }}
                      className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold hover:bg-slate-50"
                    >
                      Edit Konfigurasi, Soal & Passing Grade
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 7. MANAJEMEN PAKET */}
          {menu === 'packages' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPkg({
                      title: '',
                      subtitle: 'HOTS · FR 2026',
                      normalPrice: 30000,
                      promoPrice: 20000,
                      examCountLabel: '2',
                      isLifetime: true,
                      isActive: true,
                      maxAttempts: 0,
                      bonusList: ['Akses selamanya', 'Pembahasan lengkap'],
                    });
                    setPkgModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Paket Penjualan
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {packagesList.map((p) => (
                  <div key={p.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-[#14B8A6]">{p.subtitle}</div>
                      <h3 className="text-base font-extrabold text-[#0F172A] mt-1">{p.title}</h3>
                      <div className="mt-2 text-xl font-extrabold tabular-nums">
                        {formatRupiah(p.promoPrice)}
                      </div>
                      <div className="text-xs text-slate-400 line-through tabular-nums">
                        {formatRupiah(p.normalPrice)}
                      </div>
                      <div className="mt-2 text-xs text-slate-600">
                        Status: <strong>{p.isActive ? 'Aktif' : 'Nonaktif'}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPkg(p);
                        setPkgModalOpen(true);
                      }}
                      className="w-full py-2 rounded-xl border border-slate-300 text-xs font-bold hover:bg-slate-50"
                    >
                      Edit Paket
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 8. TRANSAKSI & 9. VERIFIKASI PEMBAYARAN */}
          {(menu === 'transactions' || menu === 'verifications') && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Cari invoice / email..."
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                  {menu === 'transactions' && (
                    <select
                      value={txStatusFilter}
                      onChange={(e) => setTxStatusFilter(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                    >
                      <option value="ALL">Semua Status</option>
                      <option value="Pending Payment">Pending Payment</option>
                      <option value="Waiting Verification">Waiting Verification</option>
                      <option value="Paid">Paid</option>
                      <option value="Rejected">Rejected</option>
                    </select>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleExportTransactionsXlsx}
                  className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Excel
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th className="py-3 px-4">Invoice</th>
                      <th className="py-3 px-4">Peserta</th>
                      <th className="py-3 px-4">Paket</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(menu === 'verifications'
                      ? filteredTransactions.filter((t) => t.status === 'Waiting Verification')
                      : filteredTransactions
                    ).map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-3 px-4 font-mono-num font-bold">{tx.invoiceCode}</td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-[#0F172A]">{tx.userName}</div>
                          <div className="text-[11px] text-slate-500">{tx.userEmail}</div>
                        </td>
                        <td className="py-3 px-4 font-semibold">{tx.packageTitle}</td>
                        <td className="py-3 px-4 text-right font-bold tabular-nums">
                          {formatRupiah(tx.finalPrice)}
                        </td>
                        <td className="py-3 px-4 font-bold">{tx.status}</td>
                        <td className="py-3 px-4 text-right">
                          {tx.status === 'Waiting Verification' ? (
                            <button
                              type="button"
                              onClick={() => setInspectProofTx(tx)}
                              className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white font-bold"
                            >
                              Periksa Bukti
                            </button>
                          ) : (
                            <span className="text-slate-400">{formatWIB(tx.updatedAt)}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 10. VOUCHER DAN PROMO */}
          {menu === 'vouchers' && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setEditingVoucher({
                      code: '',
                      type: 'percentage',
                      value: 15,
                      validUntil: '2026-12-31',
                      maxQuota: 100,
                      maxPerUser: 1,
                      minTransaction: 10000,
                      isActive: true,
                    });
                    setVoucherModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Buat Voucher Baru
                </button>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th className="py-3 px-4">Kode</th>
                      <th className="py-3 px-4">Jenis</th>
                      <th className="py-3 px-4">Nilai</th>
                      <th className="py-3 px-4">Kuota</th>
                      <th className="py-3 px-4">Berlaku Hingga</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vouchers.map((v) => (
                      <tr key={v.id}>
                        <td className="py-3 px-4 font-mono-num font-bold text-[#2563EB]">{v.code}</td>
                        <td className="py-3 px-4">{v.type}</td>
                        <td className="py-3 px-4 font-bold">
                          {v.type === 'percentage' ? `${v.value}%` : formatRupiah(v.value)}
                        </td>
                        <td className="py-3 px-4 tabular-nums">
                          {v.usedCount} / {v.maxQuota}
                        </td>
                        <td className="py-3 px-4">{v.validUntil}</td>
                        <td className="py-3 px-4 font-bold">{v.isActive ? 'Aktif' : 'Nonaktif'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 11. RANKING PESERTA */}
          {menu === 'rankings' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-extrabold text-[#0F172A]">
                    Manajemen Ranking Peserta Try Out SKD
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Edit nama tampilan, koreksi skor, atau hapus entri uji coba dari papan peringkat publik.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {role === 'SUPER_ADMIN' && (
                    <button
                      type="button"
                      disabled={savingRanking}
                      onClick={handleRecalculateResultsFromAttempts}
                      className="px-3 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                    >
                      {savingRanking ? 'Memproses...' : 'Rekalkulasi Skor TKP (×5)'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingRanking}
                    onClick={handleSyncRankingsFromResults}
                    className="px-3 py-2 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-white text-xs font-bold disabled:opacity-50"
                  >
                    {savingRanking ? 'Menyinkronkan...' : 'Sinkronkan dari Hasil Ujian'}
                  </button>
                  <select
                    value={rankingExamFilter}
                    onChange={(e) => setRankingExamFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="ALL">Semua Try Out ({leaderboard.length})</option>
                    {examsList.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                    <tr>
                      <th className="py-3 px-4">Rank</th>
                      <th className="py-3 px-4">Peserta</th>
                      <th className="py-3 px-4">Try Out</th>
                      <th className="py-3 px-4 text-right">TWK</th>
                      <th className="py-3 px-4 text-right">TIU</th>
                      <th className="py-3 px-4 text-right">TKP</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4 text-right">Durasi</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leaderboard
                      .filter(
                        (l) =>
                          (rankingExamFilter === 'ALL' || l.examId === rankingExamFilter) &&
                          (!searchText ||
                            l.displayName.toLowerCase().includes(searchText.toLowerCase()) ||
                            l.examTitle.toLowerCase().includes(searchText.toLowerCase()))
                      )
                      .map((l, idx) => (
                        <tr key={l.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-bold">#{idx + 1}</td>
                          <td className="py-3 px-4 font-semibold text-[#0F172A]">
                            <div>{l.displayName}</div>
                            {l.targetAgency && (
                              <div className="text-[11px] font-normal text-slate-500">
                                {l.targetAgency}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-600">{l.examTitle}</td>
                          <td className="py-3 px-4 text-right tabular-nums">{l.twkScore}</td>
                          <td className="py-3 px-4 text-right tabular-nums">{l.tiuScore}</td>
                          <td className="py-3 px-4 text-right tabular-nums">{l.tkpScore}</td>
                          <td className="py-3 px-4 text-right font-extrabold text-[#2563EB] tabular-nums">
                            {l.totalScore}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-slate-500">
                            {Math.floor(l.durationSeconds / 60)}m {l.durationSeconds % 60}d
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingRanking({ ...l })}
                              className="px-2.5 py-1 rounded-lg bg-blue-50 text-[#2563EB] font-bold inline-flex items-center gap-1 hover:bg-blue-100"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingRanking(l)}
                              className="px-2.5 py-1 rounded-lg bg-red-50 text-[#EF4444] font-bold inline-flex items-center gap-1 hover:bg-red-100"
                            >
                              <Trash2 className="w-3 h-3" />
                              Hapus
                            </button>
                          </td>
                        </tr>
                      ))}
                    {leaderboard.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-500">
                          Belum ada data ranking peserta.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 12. LAPORAN KEUANGAN */}
          {menu === 'finance' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-[#0F172A]">
                  Ringkasan Laporan Keuangan
                </h2>
                <button
                  type="button"
                  onClick={handleExportTransactionsXlsx}
                  className="px-4 py-2 rounded-xl bg-[#0F172A] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh Laporan Excel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">Total Pendapatan Terverifikasi</div>
                  <div className="text-2xl font-extrabold text-[#22C55E] tabular-nums mt-1">
                    {formatRupiah(analytics.totalRevenue)}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">Pendapatan Bulan Ini</div>
                  <div className="text-2xl font-extrabold text-[#2563EB] tabular-nums mt-1">
                    {formatRupiah(analytics.monthRevenue)}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">Total Transaksi Paid</div>
                  <div className="text-2xl font-extrabold text-[#0F172A] tabular-nums mt-1">
                    {transactions.filter((t) => t.status === 'Paid').length}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 13. NOTIFIKASI */}
          {menu === 'notifications' && (
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {notifications.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada notifikasi sistem.
                </div>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className="p-4 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-xs font-bold text-[#0F172A]">{n.title}</div>
                      <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
                      <div className="text-[11px] text-slate-400 mt-1">{formatWIB(n.createdAt)}</div>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => updateDoc(doc(db, 'notifications', n.id), { isRead: true })}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 text-[11px] font-bold"
                      >
                        Tandai Dibaca
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* 14. PENGATURAN WEBSITE DINAMIS + TESTIMONI */}
          {menu === 'settings' && (
            <div className="space-y-6">
              <form
                onSubmit={handleSaveSettings}
                className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
              >
                <h2 className="text-base font-extrabold text-[#0F172A]">
                  Pengaturan Website & Pembayaran
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block font-bold mb-1">Nama Aplikasi</label>
                    <input
                      type="text"
                      value={settingsDraft.appName}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, appName: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Tagline</label>
                    <input
                      type="text"
                      value={settingsDraft.tagline}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, tagline: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Nomor WhatsApp Admin</label>
                    <input
                      type="text"
                      value={settingsDraft.whatsappNumber}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, whatsappNumber: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Nama Bank</label>
                    <input
                      type="text"
                      value={settingsDraft.bankName}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, bankName: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Nomor Rekening</label>
                    <input
                      type="text"
                      value={settingsDraft.bankAccountNumber}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, bankAccountNumber: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Nama Pemilik Rekening</label>
                    <input
                      type="text"
                      value={settingsDraft.bankAccountHolder}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, bankAccountHolder: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-bold mb-1">Banner Promosi</label>
                    <input
                      type="text"
                      value={settingsDraft.promoBannerText}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, promoBannerText: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <label className="block font-bold text-[#0F172A]">
                      Gambar QRIS Merchant
                    </label>
                    <div className="flex flex-col sm:flex-row items-start gap-4">
                      <div className="w-32 h-32 rounded-xl border border-slate-200 bg-white p-1.5 flex items-center justify-center shrink-0 overflow-hidden">
                        <img
                          src={settingsDraft.qrisImageUrl || '/qris-erka.png'}
                          alt="Preview QRIS"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const img = e.currentTarget;
                            if (!img.src.endsWith('/qris-erka.png')) {
                              img.src = '/qris-erka.png';
                            }
                          }}
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <div className="flex-1 w-full space-y-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Unggah File Gambar QRIS (JPG, PNG, WEBP maks. 5 MB)
                          </label>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={uploadingQris}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              setUploadingQris(true);
                              try {
                                const res = await uploadImageAsset(file, 'branding');
                                setSettingsDraft((prev) => ({ ...prev, qrisImageUrl: res.url }));
                                showToast(
                                  'Preview QRIS diperbarui. Klik "Simpan Pengaturan Website" untuk menerapkan.',
                                  'info'
                                );
                              } catch (err) {
                                showToast(
                                  err instanceof Error
                                    ? err.message
                                    : 'Gagal memproses gambar QRIS.',
                                  'error'
                                );
                              } finally {
                                setUploadingQris(false);
                                e.target.value = '';
                              }
                            }}
                            className="text-xs block w-full"
                          />
                          {uploadingQris && (
                            <p className="text-[11px] font-semibold text-[#2563EB] mt-1">
                              Sedang memproses gambar QRIS...
                            </p>
                          )}
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Atau Masukkan URL / Path Gambar QRIS (contoh: /qris-erka.png)
                          </label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={settingsDraft.qrisImageUrl}
                              onChange={(e) =>
                                setSettingsDraft((prev) => ({
                                  ...prev,
                                  qrisImageUrl: e.target.value,
                                }))
                              }
                              placeholder="/qris-erka.png atau https://..."
                              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setSettingsDraft((prev) => ({
                                  ...prev,
                                  qrisImageUrl: '/qris-erka.png',
                                }));
                                showToast(
                                  'QRIS direset ke /qris-erka.png. Klik "Simpan Pengaturan Website" untuk menyimpan.',
                                  'info'
                                );
                              }}
                              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-100 shrink-0"
                            >
                              Gunakan Default (/qris-erka.png)
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={settingsDraft.maintenanceMode}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, maintenanceMode: e.target.checked })
                    }
                  />
                  Aktifkan Maintenance Mode
                </label>
                <button
                  type="submit"
                  disabled={savingSettings || uploadingQris}
                  className="px-5 py-2.5 rounded-xl bg-[#2563EB] text-white text-xs font-bold disabled:opacity-50"
                >
                  {uploadingQris
                    ? 'Memproses QRIS...'
                    : savingSettings
                      ? 'Menyimpan...'
                      : 'Simpan Pengaturan Website'}
                </button>
              </form>

              {/* Admin-managed Testimonials */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <h3 className="text-sm font-extrabold text-[#0F172A]">
                  Kelola Testimoni Terverifikasi
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <input
                    type="text"
                    placeholder="Nama Peserta"
                    value={newTesti.authorName}
                    onChange={(e) => setNewTesti({ ...newTesti, authorName: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-slate-300"
                  />
                  <input
                    type="text"
                    placeholder="Formasi / Keterangan"
                    value={newTesti.roleLabel}
                    onChange={(e) => setNewTesti({ ...newTesti, roleLabel: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-slate-300"
                  />
                  <input
                    type="text"
                    placeholder="Kutipan Testimoni"
                    value={newTesti.quote}
                    onChange={(e) => setNewTesti({ ...newTesti, quote: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!newTesti.authorName || !newTesti.quote) return;
                    const tId = `testi_${Date.now()}`;
                    await setDoc(doc(db, 'testimonials', tId), {
                      id: tId,
                      ...newTesti,
                      isPublished: true,
                      createdAt: serverTimestamp(),
                    });
                    setNewTesti({ authorName: '', roleLabel: '', quote: '' });
                    showToast('Testimoni ditambahkan.', 'success');
                  }}
                  className="px-4 py-2 rounded-xl bg-[#14B8A6] text-white text-xs font-bold"
                >
                  Tambah Testimoni
                </button>
                {testimonials.length > 0 && (
                  <div className="space-y-2 pt-2">
                    {testimonials.map((t) => (
                      <div key={t.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex justify-between">
                        <div>
                          <strong>{t.authorName}</strong> ({t.roleLabel}): "{t.quote}"
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 15. AUDIT LOG */}
          {menu === 'audit' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                  <tr>
                    <th className="py-3 px-4">Waktu</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Aksi</th>
                    <th className="py-3 px-4">Ringkasan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-3 px-4 text-slate-500">{formatWIB(log.createdAt)}</td>
                      <td className="py-3 px-4 font-semibold">
                        {log.actorEmail} ({log.actorRole})
                      </td>
                      <td className="py-3 px-4 font-mono-num font-bold text-[#2563EB]">
                        {log.action}
                      </td>
                      <td className="py-3 px-4">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>

      {/* Inspect Payment Proof Modal */}
      {inspectProofTx && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0F172A]/60 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-extrabold text-[#0F172A]">
                Verifikasi Pembayaran {inspectProofTx.invoiceCode}
              </h3>
              <button type="button" onClick={() => setInspectProofTx(null)} aria-label="Tutup">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="text-xs space-y-1 text-slate-600">
              <div>Peserta: <strong>{inspectProofTx.userName}</strong> ({inspectProofTx.userEmail})</div>
              <div>Paket: <strong>{inspectProofTx.packageTitle}</strong></div>
              <div>Total Tagihan: <strong className="text-[#2563EB]">{formatRupiah(inspectProofTx.finalPrice)}</strong></div>
            </div>
            {inspectProofTx.paymentProofId && proofsMap[inspectProofTx.paymentProofId] ? (
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2">
                <div className="text-xs text-slate-600">
                  Pengirim: <strong>{proofsMap[inspectProofTx.paymentProofId].senderName}</strong> ({proofsMap[inspectProofTx.paymentProofId].bankName})
                </div>
                <img
                  src={proofsMap[inspectProofTx.paymentProofId].imageUrl}
                  alt="Bukti Transfer"
                  referrerPolicy="no-referrer"
                  className="max-h-72 w-full object-contain rounded-lg bg-white"
                />
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-amber-50 text-xs text-amber-800">
                Bukti gambar belum terlampir atau sedang dimuat.
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Alasan Penolakan (jika ditolak)
              </label>
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Contoh: Nominal transfer tidak sesuai"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={verifyingId === inspectProofTx.id}
                onClick={() => handleRejectPayment(inspectProofTx)}
                className="px-4 py-2 rounded-xl bg-[#EF4444] text-white text-xs font-bold inline-flex items-center gap-1"
              >
                <XCircle className="w-3.5 h-3.5" />
                Tolak
              </button>
              <button
                type="button"
                disabled={verifyingId === inspectProofTx.id}
                onClick={() => handleApprovePayment(inspectProofTx)}
                className="px-4 py-2 rounded-xl bg-[#22C55E] text-white text-xs font-bold inline-flex items-center gap-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Setujui & Aktifkan Paket
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Question Editor Modal */}
      {qModalOpen && editingQuestion && (
        <div className="fixed inset-0 z-[95] flex items-start sm:items-center justify-center bg-[#0F172A]/60 p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveQuestion}
            onPaste={async (e) => {
              const items = e.clipboardData?.items;
              if (!items) return;
              for (let i = 0; i < items.length; i++) {
                const item = items[i];
                if (item.type.startsWith('image/')) {
                  const file = item.getAsFile();
                  if (!file) continue;
                  e.preventDefault();
                  setUploadingQImage(true);
                  try {
                    const res = await uploadImageAsset(file, 'question_images', {
                      maxDim: 960,
                      maxChars: 380000,
                    });
                    setEditingQuestion((prev) =>
                      prev ? { ...prev, imageUrl: res.url } : prev
                    );
                    showToast('Gambar dari clipboard berhasil ditempel ke soal.', 'success');
                  } catch (err) {
                    showToast(
                      err instanceof Error ? err.message : 'Gagal memproses gambar clipboard.',
                      'error'
                    );
                  } finally {
                    setUploadingQImage(false);
                  }
                  break;
                }
              }
            }}
            className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-6 space-y-3 my-auto max-h-[92vh] overflow-y-auto text-xs"
          >
            <div className="flex justify-between items-center">
              <div>
                <h3 className="text-base font-extrabold text-[#0F172A]">Editor Soal SKD</h3>
                {editingQuestion.id && (
                  <p className="text-[11px] text-slate-500 font-mono-num">ID: {editingQuestion.id}</p>
                )}
              </div>
              <button type="button" onClick={() => setQModalOpen(false)} aria-label="Tutup">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold mb-1">Kategori</label>
                <select
                  value={editingQuestion.category || 'TWK'}
                  onChange={(e) =>
                    setEditingQuestion({ ...editingQuestion, category: e.target.value as CategoryCode })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300"
                >
                  <option value="TWK">TWK</option>
                  <option value="TIU">TIU</option>
                  <option value="TKP">TKP</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Subkategori</label>
                <input
                  type="text"
                  required
                  value={editingQuestion.subcategory || ''}
                  onChange={(e) =>
                    setEditingQuestion({ ...editingQuestion, subcategory: e.target.value })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Kunci Jawaban</label>
                <select
                  value={editingQuestion.privateAnswer?.correctAnswer || 'A'}
                  onChange={(e) => {
                    const nextKey = e.target.value as OptionLetter;
                    const prevPriv = editingQuestion.privateAnswer || {
                      questionId: editingQuestion.id || '',
                      category: (editingQuestion.category || 'TWK') as CategoryCode,
                      correctAnswer: 'A' as OptionLetter,
                      explanation: '',
                    };
                    const prevKey = prevPriv.correctAnswer;
                    const nextPriv: QuestionPrivateAnswer = {
                      ...prevPriv,
                      correctAnswer: nextKey,
                    };
                    if ((editingQuestion.category || 'TWK') === 'TKP') {
                      const prevKeyWeightKey = `weight${prevKey}` as
                        | 'weightA'
                        | 'weightB'
                        | 'weightC'
                        | 'weightD'
                        | 'weightE';
                      const nextKeyWeightKey = `weight${nextKey}` as
                        | 'weightA'
                        | 'weightB'
                        | 'weightC'
                        | 'weightD'
                        | 'weightE';
                      const oldNextWeight = prevPriv[nextKeyWeightKey] ?? 0;
                      nextPriv[nextKeyWeightKey] = 5;
                      if (prevKey !== nextKey && (prevPriv[prevKeyWeightKey] ?? 0) === 5) {
                        nextPriv[prevKeyWeightKey] = oldNextWeight === 5 ? 0 : oldNextWeight;
                      }
                    }
                    setEditingQuestion({
                      ...editingQuestion,
                      privateAnswer: nextPriv,
                    });
                  }}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300"
                >
                  {(['A', 'B', 'C', 'D', 'E'] as OptionLetter[]).map((o) => (
                    <option key={o} value={o}>
                      Opsi {o}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Status</label>
                <select
                  value={editingQuestion.status || 'published'}
                  onChange={(e) =>
                    setEditingQuestion({
                      ...editingQuestion,
                      status: e.target.value as 'draft' | 'published' | 'archived',
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300"
                >
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold mb-1">Teks Pertanyaan</label>
              <textarea
                required
                rows={3}
                value={editingQuestion.prompt || ''}
                onChange={(e) => setEditingQuestion({ ...editingQuestion, prompt: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>

            {/* Upload / URL Gambar Soal (Figural / Grafik / Ilustrasi) */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-[#0F172A]">
                  <ImageIcon className="w-4 h-4 text-[#2563EB]" />
                  <span>Gambar Soal (Opsional — Figural / Grafik / Pola)</span>
                </div>
                <div className="flex items-center gap-2">
                  <label className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingQImage ? 'Mengunggah...' : 'Upload Gambar'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingQImage}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setUploadingQImage(true);
                        try {
                          const res = await uploadImageAsset(file, 'question_images', {
                            maxDim: 960,
                            maxChars: 380000,
                          });
                          setEditingQuestion((prev) =>
                            prev ? { ...prev, imageUrl: res.url } : prev
                          );
                          showToast('Gambar soal berhasil diunggah.', 'success');
                        } catch (err) {
                          showToast(
                            err instanceof Error ? err.message : 'Gagal mengunggah gambar soal.',
                            'error'
                          );
                        } finally {
                          setUploadingQImage(false);
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                  {editingQuestion.imageUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingQuestion((prev) => (prev ? { ...prev, imageUrl: '' } : prev))
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-red-50 text-[#EF4444] hover:bg-red-100 font-bold"
                    >
                      Hapus Gambar
                    </button>
                  )}
                </div>
              </div>

              <p className="text-[11px] text-slate-500">
                Upload JPG/PNG/WEBP, tempel langsung screenshot dengan <strong>Ctrl+V</strong> di form ini, atau tempel tautan URL gambar di bawah.
              </p>

              <input
                type="text"
                value={
                  editingQuestion.imageUrl?.startsWith('data:image/')
                    ? ''
                    : editingQuestion.imageUrl || ''
                }
                onChange={(e) =>
                  setEditingQuestion({ ...editingQuestion, imageUrl: e.target.value })
                }
                placeholder={
                  editingQuestion.imageUrl?.startsWith('data:image/')
                    ? 'Gambar terunggah tersimpan langsung (isi URL jika ingin mengganti dengan tautan)'
                    : 'Atau tempel URL gambar soal (https://...)'
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              />

              {editingQuestion.imageUrl && (
                <div className="p-2 bg-white rounded-xl border border-slate-200 flex justify-center">
                  <img
                    src={editingQuestion.imageUrl}
                    alt="Preview gambar soal"
                    referrerPolicy="no-referrer"
                    className="max-h-56 rounded-lg object-contain"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(['A', 'B', 'C', 'D', 'E'] as OptionLetter[]).map((opt) => {
                const imgKey = `option${opt}ImageUrl` as
                  | 'optionAImageUrl'
                  | 'optionBImageUrl'
                  | 'optionCImageUrl'
                  | 'optionDImageUrl'
                  | 'optionEImageUrl';
                const hasOptImg = Boolean(editingQuestion[imgKey]);
                return (
                  <div key={opt}>
                    <label className="block font-bold mb-0.5">Opsi {opt}</label>
                    <input
                      type="text"
                      required={!hasOptImg}
                      value={(editingQuestion[`option${opt}` as keyof QuestionPublic] as string) || ''}
                      placeholder={hasOptImg ? `Label teks opsi ${opt} (opsional)` : ''}
                      onChange={(e) =>
                        setEditingQuestion({ ...editingQuestion, [`option${opt}`]: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                    />
                  </div>
                );
              })}
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowOptionImages((v) => !v)}
                className="text-[11px] font-bold text-[#2563EB] hover:underline inline-flex items-center gap-1"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                {showOptionImages
                  ? 'Sembunyikan Gambar Pilihan Jawaban (A–E)'
                  : '+ Tambah Gambar di Pilihan Jawaban A–E (Opsional)'}
              </button>

              {showOptionImages && (
                <div className="mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(['A', 'B', 'C', 'D', 'E'] as OptionLetter[]).map((opt) => {
                    const imgKey = `option${opt}ImageUrl` as
                      | 'optionAImageUrl'
                      | 'optionBImageUrl'
                      | 'optionCImageUrl'
                      | 'optionDImageUrl'
                      | 'optionEImageUrl';
                    const optUrl = (editingQuestion[imgKey] as string) || '';
                    return (
                      <div
                        key={opt}
                        className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#0F172A]">Gambar Opsi {opt}</span>
                          <div className="flex items-center gap-1.5">
                            <label className="px-2 py-1 rounded bg-blue-50 text-[#2563EB] hover:bg-blue-100 font-bold cursor-pointer">
                              {uploadingOptImage === opt ? 'Upload...' : 'Upload'}
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                disabled={uploadingOptImage === opt}
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  if (!file) return;
                                  setUploadingOptImage(opt);
                                  try {
                                    const res = await uploadImageAsset(file, 'question_images', {
                                      maxDim: 420,
                                      maxChars: 160000,
                                    });
                                    setEditingQuestion((prev) =>
                                      prev ? { ...prev, [imgKey]: res.url } : prev
                                    );
                                    showToast(`Gambar opsi ${opt} berhasil diunggah.`, 'success');
                                  } catch (err) {
                                    showToast(
                                      err instanceof Error
                                        ? err.message
                                        : `Gagal mengunggah gambar opsi ${opt}.`,
                                      'error'
                                    );
                                  } finally {
                                    setUploadingOptImage(null);
                                  }
                                }}
                                className="hidden"
                              />
                            </label>
                            {optUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingQuestion((prev) =>
                                    prev ? { ...prev, [imgKey]: '' } : prev
                                  )
                                }
                                className="px-2 py-1 rounded bg-red-50 text-[#EF4444] font-bold"
                              >
                                Hapus
                              </button>
                            )}
                          </div>
                        </div>
                        <input
                          type="text"
                          value={optUrl.startsWith('data:image/') ? '' : optUrl}
                          onChange={(e) =>
                            setEditingQuestion((prev) =>
                              prev ? { ...prev, [imgKey]: e.target.value } : prev
                            )
                          }
                          placeholder={
                            optUrl.startsWith('data:image/')
                              ? 'Gambar terunggah tersimpan'
                              : `URL gambar opsi ${opt} (opsional)`
                          }
                          className="w-full px-2 py-1 rounded border border-slate-300 text-[11px]"
                        />
                        {optUrl && (
                          <img
                            src={optUrl}
                            alt={`Preview opsi ${opt}`}
                            referrerPolicy="no-referrer"
                            className="max-h-24 rounded border border-slate-100 object-contain"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {editingQuestion.category === 'TKP' && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-[#0F172A]">Bobot Nilai TKP per Opsi (0–5)</div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const key = editingQuestion.privateAnswer?.correctAnswer || 'A';
                        setEditingQuestion({
                          ...editingQuestion,
                          privateAnswer: {
                            ...(editingQuestion.privateAnswer || {
                              questionId: editingQuestion.id || '',
                              category: 'TKP',
                              correctAnswer: key,
                              explanation: '',
                            }),
                            weightA: key === 'A' ? 5 : 0,
                            weightB: key === 'B' ? 5 : 0,
                            weightC: key === 'C' ? 5 : 0,
                            weightD: key === 'D' ? 5 : 0,
                            weightE: key === 'E' ? 5 : 0,
                          },
                        });
                      }}
                      className="px-2 py-1 rounded-lg bg-blue-50 text-[#2563EB] hover:bg-blue-100 text-[11px] font-bold"
                    >
                      Benar = 5, Salah = 0
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const key = editingQuestion.privateAnswer?.correctAnswer || 'A';
                        const others = (['A', 'B', 'C', 'D', 'E'] as OptionLetter[]).filter(
                          (o) => o !== key
                        );
                        const weights: Record<OptionLetter, number> = {
                          A: 1,
                          B: 2,
                          C: 3,
                          D: 4,
                          E: 1,
                        };
                        weights[key] = 5;
                        const desc = [4, 3, 2, 1];
                        others.forEach((o, i) => {
                          weights[o] = desc[i] ?? 1;
                        });
                        setEditingQuestion({
                          ...editingQuestion,
                          privateAnswer: {
                            ...(editingQuestion.privateAnswer || {
                              questionId: editingQuestion.id || '',
                              category: 'TKP',
                              correctAnswer: key,
                              explanation: '',
                            }),
                            weightA: weights.A,
                            weightB: weights.B,
                            weightC: weights.C,
                            weightD: weights.D,
                            weightE: weights.E,
                          },
                        });
                      }}
                      className="px-2 py-1 rounded-lg bg-slate-200 text-slate-700 hover:bg-slate-300 text-[11px] font-bold"
                    >
                      Skala BKN (5–4–3–2–1)
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  Jika jawaban benar sesuai kunci tanpa skala berbeda, nilai otomatis dihitung <strong>5 poin</strong> per soal benar.
                </p>
                <div className="grid grid-cols-5 gap-2">
                  {(['A', 'B', 'C', 'D', 'E'] as OptionLetter[]).map((opt) => {
                    const weightKey = `weight${opt}` as
                      | 'weightA'
                      | 'weightB'
                      | 'weightC'
                      | 'weightD'
                      | 'weightE';
                    const fallbackW =
                      (editingQuestion.privateAnswer?.correctAnswer || 'A') === opt ? 5 : 0;
                    return (
                      <div key={opt}>
                        <label className="block text-[11px] font-bold mb-0.5">Bobot {opt}</label>
                        <input
                          type="number"
                          min={0}
                          max={5}
                          value={editingQuestion.privateAnswer?.[weightKey] ?? fallbackW}
                          onChange={(e) =>
                            setEditingQuestion({
                              ...editingQuestion,
                              privateAnswer: {
                                ...(editingQuestion.privateAnswer || {
                                  questionId: editingQuestion.id || '',
                                  category: 'TKP',
                                  correctAnswer: 'A',
                                  explanation: '',
                                }),
                                [weightKey]: Number(e.target.value),
                              },
                            })
                          }
                          className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="block font-bold mb-1">Pembahasan Lengkap</label>
              <textarea
                required
                rows={2}
                value={editingQuestion.privateAnswer?.explanation || ''}
                onChange={(e) =>
                  setEditingQuestion({
                    ...editingQuestion,
                    privateAnswer: {
                      ...(editingQuestion.privateAnswer || {
                        questionId: editingQuestion.id || '',
                        category: (editingQuestion.category || 'TWK') as CategoryCode,
                        correctAnswer: 'A',
                      }),
                      explanation: e.target.value,
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>

            {freeExam && (
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-blue-50 border border-blue-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={assignToFreeExam}
                  onChange={(e) => setAssignToFreeExam(e.target.checked)}
                  className="rounded border-slate-300 text-[#2563EB]"
                />
                <span className="font-semibold text-[#0F172A]">
                  Masukkan soal ini ke <strong>{freeExam.title}</strong>
                </span>
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={uploadingQImage || Boolean(uploadingOptImage)}
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-white font-bold disabled:opacity-50"
              >
                {uploadingQImage || uploadingOptImage ? 'Mengunggah Gambar...' : 'Simpan Soal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CAT Preview Modal */}
      {previewQuestion && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0F172A]/60 p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full p-6 space-y-4 my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-[#2563EB]">
                Preview Tampilan CAT · {previewQuestion.category} ({previewQuestion.subcategory})
              </span>
              <button type="button" onClick={() => setPreviewQuestion(null)} aria-label="Tutup">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <p className="text-sm text-[#0F172A] leading-relaxed whitespace-pre-line">
              {previewQuestion.prompt}
            </p>
            {previewQuestion.imageUrl && (
              <div className="flex justify-center bg-slate-50 p-2 rounded-xl border border-slate-200">
                <img
                  src={previewQuestion.imageUrl}
                  alt="Ilustrasi soal preview"
                  referrerPolicy="no-referrer"
                  className="max-h-64 rounded-lg object-contain"
                />
              </div>
            )}
            <div className="space-y-2">
              {(['A', 'B', 'C', 'D', 'E'] as OptionLetter[]).map((opt) => {
                const optImg = previewQuestion[
                  `option${opt}ImageUrl` as keyof QuestionPublic
                ] as string | undefined;
                const optText = previewQuestion[`option${opt}` as keyof QuestionPublic] as string;
                return (
                  <div
                    key={opt}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs flex items-start gap-3"
                  >
                    <span className="w-6 h-6 rounded-full bg-white border border-slate-300 flex items-center justify-center font-bold shrink-0">
                      {opt}
                    </span>
                    <div className="space-y-1.5">
                      {optText && <div>{optText}</div>}
                      {optImg && (
                        <img
                          src={optImg}
                          alt={`Opsi ${opt}`}
                          referrerPolicy="no-referrer"
                          className="max-h-24 rounded border border-slate-200 object-contain bg-white"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Package Editor Modal */}
      {pkgModalOpen && editingPkg && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0F172A]/60 p-4">
          <form
            onSubmit={handleSavePackage}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-3 text-xs"
          >
            <h3 className="text-base font-extrabold text-[#0F172A]">Konfigurasi Paket</h3>
            <div>
              <label className="block font-bold mb-1">Nama Paket</label>
              <input
                type="text"
                required
                value={editingPkg.title || ''}
                onChange={(e) => setEditingPkg({ ...editingPkg, title: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">Harga Normal (Rp)</label>
                <input
                  type="number"
                  required
                  value={editingPkg.normalPrice ?? 0}
                  onChange={(e) => setEditingPkg({ ...editingPkg, normalPrice: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Harga Promo (Rp)</label>
                <input
                  type="number"
                  required
                  value={editingPkg.promoPrice ?? 0}
                  onChange={(e) => setEditingPkg({ ...editingPkg, promoPrice: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div>
              <label className="block font-bold mb-1">
                Batas Pengerjaan (0 = Tanpa Batas)
              </label>
              <input
                type="number"
                min={0}
                value={editingPkg.maxAttempts ?? 0}
                onChange={(e) =>
                  setEditingPkg({ ...editingPkg, maxAttempts: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Deskripsi</label>
              <textarea
                rows={2}
                value={editingPkg.description || ''}
                onChange={(e) => setEditingPkg({ ...editingPkg, description: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPkgModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-white font-bold"
              >
                Simpan Paket
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Exam Editor Modal */}
      {examModalOpen && editingExam && (() => {
        const selectedIds = editingExam.questionIds || [];
        const selectedSet = new Set(selectedIds);
        const qMap = new Map(questions.map((q) => [q.id, q]));
        const selTwk = selectedIds.filter((id) => qMap.get(id)?.category === 'TWK').length;
        const selTiu = selectedIds.filter((id) => qMap.get(id)?.category === 'TIU').length;
        const selTkp = selectedIds.filter((id) => qMap.get(id)?.category === 'TKP').length;

        const publishedPool = questions.filter((q) => q.status === 'published');
        const customPool = publishedPool.filter((q) => !isSeedQuestionId(q.id));
        const modalFiltered = publishedPool.filter((q) => {
          const matchCat =
            examQCategory === 'ALL'
              ? true
              : examQCategory === 'CUSTOM'
                ? !isSeedQuestionId(q.id)
                : q.category === examQCategory;
          const needle = examQSearch.trim().toLowerCase();
          const matchText =
            !needle ||
            q.id.toLowerCase().includes(needle) ||
            q.prompt.toLowerCase().includes(needle) ||
            q.subcategory.toLowerCase().includes(needle);
          return matchCat && matchText;
        });

        const toggleExamQ = (qId: string) => {
          const next = selectedSet.has(qId)
            ? selectedIds.filter((id) => id !== qId)
            : [...selectedIds, qId].slice(0, 150);
          setEditingExam({ ...editingExam, questionIds: next });
        };

        return (
          <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0F172A]/60 p-4 overflow-y-auto">
            <form
              onSubmit={handleSaveExam}
              className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full p-6 space-y-4 my-auto text-xs max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-[#0F172A]">
                  Pengaturan Try Out SKD & Daftar Soal
                </h3>
                <button
                  type="button"
                  onClick={() => setExamModalOpen(false)}
                  aria-label="Tutup"
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div>
                <label className="block font-bold mb-1">Judul Try Out</label>
                <input
                  type="text"
                  required
                  value={editingExam.title || ''}
                  onChange={(e) => setEditingExam({ ...editingExam, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                <div>
                  <label className="block font-bold mb-1">Durasi (Menit)</label>
                  <input
                    type="number"
                    required
                    min={5}
                    max={300}
                    value={editingExam.durationMinutes ?? 100}
                    onChange={(e) =>
                      setEditingExam({ ...editingExam, durationMinutes: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Batas (0=Bebas)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingExam.maxAttempts ?? 0}
                    onChange={(e) =>
                      setEditingExam({ ...editingExam, maxAttempts: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Status</label>
                  <select
                    value={editingExam.status || 'published'}
                    onChange={(e) =>
                      setEditingExam({
                        ...editingExam,
                        status: e.target.value as 'draft' | 'published',
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">PG TWK</label>
                  <input
                    type="number"
                    value={editingExam.passingGradeTwk ?? 65}
                    onChange={(e) =>
                      setEditingExam({ ...editingExam, passingGradeTwk: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">PG TIU</label>
                  <input
                    type="number"
                    value={editingExam.passingGradeTiu ?? 80}
                    onChange={(e) =>
                      setEditingExam({ ...editingExam, passingGradeTiu: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">PG TKP</label>
                  <input
                    type="number"
                    value={editingExam.passingGradeTkp ?? 166}
                    onChange={(e) =>
                      setEditingExam({ ...editingExam, passingGradeTkp: Number(e.target.value) })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label className="block font-bold mb-1">Tipe Try Out</label>
                  <select
                    value={editingExam.examType || 'SKD_FR'}
                    onChange={(e) =>
                      setEditingExam({
                        ...editingExam,
                        examType: e.target.value as ExamConfig['examType'],
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="SKD_GRATIS">SKD Gratis</option>
                    <option value="SKD_AKBAR">SKD Akbar Se-Indonesia</option>
                    <option value="SKD_FR">SKD Eksklusif FR</option>
                    <option value="SKD_REGULER">SKD Reguler</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Jadwal Mulai (WIB)</label>
                  <input
                    type="datetime-local"
                    value={formatWibDateTimeInput(editingExam.startAtMs)}
                    onChange={(e) =>
                      setEditingExam({
                        ...editingExam,
                        startAtMs: parseWibDateTimeInput(e.target.value),
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Jadwal Selesai (WIB)</label>
                  <input
                    type="datetime-local"
                    value={formatWibDateTimeInput(editingExam.endAtMs)}
                    onChange={(e) =>
                      setEditingExam({
                        ...editingExam,
                        endAtMs: parseWibDateTimeInput(e.target.value),
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                </div>
                <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editingExam.isFree)}
                        onChange={(e) =>
                          setEditingExam({ ...editingExam, isFree: e.target.checked })
                        }
                        className="rounded border-slate-300 text-[#2563EB]"
                      />
                      <span>Gratis (Bisa Diakses Semua Akun)</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editingExam.requireTargetAgency)}
                        onChange={(e) =>
                          setEditingExam({
                            ...editingExam,
                            requireTargetAgency: e.target.checked,
                          })
                        }
                        className="rounded border-slate-300 text-[#2563EB]"
                      />
                      <span>Wajib Isi Instansi CPNS Sebelum Mulai</span>
                    </label>
                  </div>
                  {(editingExam.startAtMs || editingExam.endAtMs) && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingExam({ ...editingExam, startAtMs: null, endAtMs: null })
                      }
                      className="text-[11px] font-bold text-[#EF4444] hover:underline"
                    >
                      Hapus Batas Jadwal
                    </button>
                  )}
                </div>
              </div>

              {/* Question Selector from Bank Soal */}
              <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#0F172A]">
                      Pilih Soal dari Bank Soal ({selectedIds.length} soal terpilih)
                    </div>
                    <div className="text-[11px] text-slate-600">
                      TWK: <strong>{selTwk}</strong> · TIU: <strong>{selTiu}</strong> · TKP:{' '}
                      <strong>{selTkp}</strong> (Maksimal 150 soal per Try Out)
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {customPool.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingExam({
                            ...editingExam,
                            questionIds: customPool.slice(0, 150).map((q) => q.id),
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white font-bold text-[11px]"
                      >
                        Pakai Soal Tambahan/Import ({customPool.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setEditingExam({
                          ...editingExam,
                          questionIds: publishedPool.slice(0, 110).map((q) => q.id),
                        })
                      }
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 font-bold text-[11px] hover:bg-slate-100"
                    >
                      Pilih 110 Soal Published
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingExam({
                          ...editingExam,
                          questionIds: Array.from(
                            new Set([...selectedIds, ...modalFiltered.map((q) => q.id)])
                          ).slice(0, 150),
                        })
                      }
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 font-bold text-[11px] hover:bg-slate-100"
                    >
                      + Tambah Hasil Filter
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingExam({ ...editingExam, questionIds: [] })}
                      className="px-2.5 py-1 rounded-lg bg-white border border-red-200 text-[#EF4444] font-bold text-[11px] hover:bg-red-50"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={examQSearch}
                    onChange={(e) => setExamQSearch(e.target.value)}
                    placeholder="Cari ID atau teks soal..."
                    className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                  <select
                    value={examQCategory}
                    onChange={(e) =>
                      setExamQCategory(e.target.value as 'ALL' | CategoryCode | 'CUSTOM')
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="ALL">Semua Published ({publishedPool.length})</option>
                    <option value="CUSTOM">Tambahan / Import ({customPool.length})</option>
                    <option value="TWK">TWK</option>
                    <option value="TIU">TIU</option>
                    <option value="TKP">TKP</option>
                  </select>
                </div>

                <div className="max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {modalFiltered.length === 0 ? (
                    <div className="p-4 text-center text-slate-500">
                      Tidak ada soal published yang cocok dengan filter.
                    </div>
                  ) : (
                    modalFiltered.map((q) => {
                      const checked = selectedSet.has(q.id);
                      return (
                        <label
                          key={q.id}
                          className={`flex items-start gap-2.5 p-2.5 cursor-pointer hover:bg-slate-50 ${
                            checked ? 'bg-blue-50/50' : ''
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleExamQ(q.id)}
                            className="mt-0.5 rounded border-slate-300 text-[#2563EB]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono-num text-[11px] text-slate-500">
                                {q.id}
                              </span>
                              <span className="font-bold text-[#2563EB]">{q.category}</span>
                              <span className="text-slate-500 truncate">{q.subcategory}</span>
                              {!isSeedQuestionId(q.id) && (
                                <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 text-[10px] font-bold">
                                  Baru/Import
                                </span>
                              )}
                            </div>
                            <p className="text-slate-700 line-clamp-1 mt-0.5">{q.prompt}</p>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExamModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#2563EB] text-white font-bold"
                >
                  Simpan Try Out ({selectedIds.length} Soal)
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Voucher Editor Modal */}
      {voucherModalOpen && editingVoucher && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0F172A]/60 p-4">
          <form
            onSubmit={handleSaveVoucher}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-3 text-xs"
          >
            <h3 className="text-base font-extrabold text-[#0F172A]">Buat / Edit Voucher</h3>
            <div>
              <label className="block font-bold mb-1">Kode Voucher</label>
              <input
                type="text"
                required
                value={editingVoucher.code || ''}
                onChange={(e) =>
                  setEditingVoucher({ ...editingVoucher, code: e.target.value.toUpperCase() })
                }
                placeholder="ASN2026"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 uppercase"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">Tipe</label>
                <select
                  value={editingVoucher.type || 'percentage'}
                  onChange={(e) =>
                    setEditingVoucher({
                      ...editingVoucher,
                      type: e.target.value as VoucherItem['type'],
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                >
                  <option value="percentage">Persentase (%)</option>
                  <option value="nominal">Potongan Nominal (Rp)</option>
                  <option value="free_package">Gratis Paket</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Nilai</label>
                <input
                  type="number"
                  required
                  value={editingVoucher.value ?? 0}
                  onChange={(e) =>
                    setEditingVoucher({ ...editingVoucher, value: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">Kuota Maksimal</label>
                <input
                  type="number"
                  value={editingVoucher.maxQuota ?? 100}
                  onChange={(e) =>
                    setEditingVoucher({ ...editingVoucher, maxQuota: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Berlaku Hingga</label>
                <input
                  type="date"
                  value={editingVoucher.validUntil || '2026-12-31'}
                  onChange={(e) =>
                    setEditingVoucher({ ...editingVoucher, validUntil: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVoucherModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-white font-bold"
              >
                Simpan Voucher
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Ranking Editor Modal */}
      {editingRanking && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0F172A]/60 p-4">
          <form
            onSubmit={handleSaveRanking}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#0F172A]">Edit Ranking Peserta</h3>
              <button
                type="button"
                onClick={() => setEditingRanking(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-500">{editingRanking.examTitle}</p>
            <div>
              <label className="block font-bold mb-1">Nama Tampilan Peserta</label>
              <input
                type="text"
                required
                value={editingRanking.displayName}
                onChange={(e) =>
                  setEditingRanking({ ...editingRanking, displayName: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-bold mb-1">Skor TWK</label>
                <input
                  type="number"
                  min={0}
                  max={250}
                  value={editingRanking.twkScore}
                  onChange={(e) =>
                    setEditingRanking({ ...editingRanking, twkScore: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Skor TIU</label>
                <input
                  type="number"
                  min={0}
                  max={250}
                  value={editingRanking.tiuScore}
                  onChange={(e) =>
                    setEditingRanking({ ...editingRanking, tiuScore: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Skor TKP</label>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={editingRanking.tkpScore}
                  onChange={(e) =>
                    setEditingRanking({ ...editingRanking, tkpScore: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 items-end">
              <div>
                <label className="block font-bold mb-1">Durasi (detik)</label>
                <input
                  type="number"
                  min={0}
                  value={editingRanking.durationSeconds}
                  onChange={(e) =>
                    setEditingRanking({
                      ...editingRanking,
                      durationSeconds: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="p-2.5 rounded-xl bg-blue-50 text-right">
                <div className="text-[11px] text-slate-500">Total Otomatis</div>
                <div className="text-base font-extrabold text-[#2563EB] tabular-nums">
                  {(Number(editingRanking.twkScore) || 0) +
                    (Number(editingRanking.tiuScore) || 0) +
                    (Number(editingRanking.tkpScore) || 0)}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRanking(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingRanking}
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-white font-bold disabled:opacity-50"
              >
                {savingRanking ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Ranking Confirmation Modal */}
      {deletingRanking && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0F172A]/60 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-6 space-y-4 text-xs">
            <h3 className="text-base font-extrabold text-[#0F172A]">Hapus Entri Ranking?</h3>
            <p className="text-slate-600 leading-relaxed">
              Anda yakin ingin menghapus ranking <strong>{deletingRanking.displayName}</strong> (Total{' '}
              <strong>{deletingRanking.totalScore}</strong>) dari papan peringkat?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingRanking(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingRanking}
                onClick={handleDeleteRanking}
                className="px-4 py-2 rounded-xl bg-[#EF4444] text-white font-bold disabled:opacity-50"
              >
                {savingRanking ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Question Confirmation Modal */}
      {deletingQuestion && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0F172A]/60 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-6 space-y-4 text-xs">
            <h3 className="text-base font-extrabold text-[#0F172A]">Hapus Soal dari Bank Soal?</h3>
            <p className="text-slate-600 leading-relaxed">
              Anda yakin ingin menghapus soal{' '}
              <strong className="font-mono-num">{deletingQuestion.id}</strong> ({deletingQuestion.category})?
              Soal ini juga akan dilepas dari daftar paket Try Out terkait.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingQuestion(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDeleteQuestion}
                className="px-4 py-2 rounded-xl bg-[#EF4444] text-white font-bold"
              >
                Ya, Hapus Soal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
