import type {
  CategoryCode,
  ExamConfig,
  LeaderboardEntry,
  OptionLetter,
  QuestionPrivateAnswer,
  QuestionPublic,
} from '../types';

export interface SkdScoreSummary {
  twkScore: number;
  tiuScore: number;
  tkpScore: number;
  totalScore: number;
  passingGradeTwk: number;
  passingGradeTiu: number;
  passingGradeTkp: number;
  passedTwk: boolean;
  passedTiu: boolean;
  passedTkp: boolean;
  passedPassingGrade: boolean;
  twkCorrect: number;
  twkWrong: number;
  tiuCorrect: number;
  tiuWrong: number;
  unansweredCount: number;
  tkpWeightBreakdown: Record<string, number>;
  weakTopics: { category: CategoryCode; subcategory: string; accuracy: number }[];
}

export const TRYOUT_AKBAR_START_MS = 1797469200000; // 17 Desember 2026 08:00:00 WIB (UTC+7)
export const TRYOUT_AKBAR_END_MS = 1797512400000; // 17 Desember 2026 20:00:00 WIB (UTC+7)

export const CPNS_AGENCY_OPTIONS: string[] = [
  'Kementerian Keuangan',
  'Kementerian Hukum',
  'Kejaksaan Agung RI',
  'Mahkamah Agung RI',
  'Kementerian Kesehatan',
  'Kementerian Agama',
  'Kementerian Pendidikan Tinggi, Sains, dan Teknologi',
  'Kementerian Dalam Negeri',
  'Kementerian Perhubungan',
  'Kementerian Kehutanan',
  'Kementerian Komunikasi dan Digital',
  'Badan Kepegawaian Negara (BKN)',
  'Badan Pemeriksa Keuangan (BPK)',
  'Badan Pengawasan Keuangan dan Pembangunan (BPKP)',
  'Pemerintah Provinsi / Kabupaten / Kota (Pemda)',
];

export interface ExamAccessWindowState {
  status: 'open' | 'upcoming' | 'ended';
  startAtMs: number | null;
  endAtMs: number | null;
  remainingToStartMs: number;
  remainingToEndMs: number;
}

export function getExamAccessWindowState(
  exam: Pick<ExamConfig, 'startAtMs' | 'endAtMs'> | null | undefined,
  serverNowMs: number
): ExamAccessWindowState {
  const startAtMs =
    typeof exam?.startAtMs === 'number' && Number.isFinite(exam.startAtMs) && exam.startAtMs > 0
      ? exam.startAtMs
      : null;
  const endAtMs =
    typeof exam?.endAtMs === 'number' && Number.isFinite(exam.endAtMs) && exam.endAtMs > 0
      ? exam.endAtMs
      : null;

  if (startAtMs !== null && serverNowMs < startAtMs) {
    return {
      status: 'upcoming',
      startAtMs,
      endAtMs,
      remainingToStartMs: Math.max(0, startAtMs - serverNowMs),
      remainingToEndMs: endAtMs !== null ? Math.max(0, endAtMs - serverNowMs) : 0,
    };
  }

  if (endAtMs !== null && serverNowMs > endAtMs) {
    return {
      status: 'ended',
      startAtMs,
      endAtMs,
      remainingToStartMs: 0,
      remainingToEndMs: 0,
    };
  }

  return {
    status: 'open',
    startAtMs,
    endAtMs,
    remainingToStartMs: 0,
    remainingToEndMs: endAtMs !== null ? Math.max(0, endAtMs - serverNowMs) : 0,
  };
}

export function pickFeaturedAkbarExam(
  exams: ExamConfig[],
  serverNowMs: number
): ExamConfig | null {
  const candidates = exams.filter(
    (e) => e.examType === 'SKD_AKBAR' || e.id.startsWith('exam_tryout_akbar_')
  );
  if (candidates.length === 0) return null;

  const statusPriority: Record<ExamAccessWindowState['status'], number> = {
    open: 0,
    upcoming: 1,
    ended: 2,
  };

  const ranked = candidates
    .map((exam) => ({
      exam,
      win: getExamAccessWindowState(exam, serverNowMs),
      isDedicatedAkbarId: exam.id.startsWith('exam_tryout_akbar_') ? 0 : 1,
    }))
    .sort((a, b) => {
      if (statusPriority[a.win.status] !== statusPriority[b.win.status]) {
        return statusPriority[a.win.status] - statusPriority[b.win.status];
      }
      if (a.win.status === 'open') {
        if (a.isDedicatedAkbarId !== b.isDedicatedAkbarId) {
          return a.isDedicatedAkbarId - b.isDedicatedAkbarId;
        }
        const aEnd = a.win.endAtMs ?? 0;
        const bEnd = b.win.endAtMs ?? 0;
        if (aEnd !== bEnd) return bEnd - aEnd;
        return (b.win.startAtMs ?? 0) - (a.win.startAtMs ?? 0);
      }
      if (a.win.status === 'upcoming') {
        if (a.win.remainingToStartMs !== b.win.remainingToStartMs) {
          return a.win.remainingToStartMs - b.win.remainingToStartMs;
        }
        return a.isDedicatedAkbarId - b.isDedicatedAkbarId;
      }
      const aLatest = a.win.endAtMs ?? a.win.startAtMs ?? 0;
      const bLatest = b.win.endAtMs ?? b.win.startAtMs ?? 0;
      if (aLatest !== bLatest) return bLatest - aLatest;
      return a.isDedicatedAkbarId - b.isDedicatedAkbarId;
    });

  return ranked[0]?.exam ?? null;
}

export function normalizeTargetAgency(value: string | null | undefined): string {
  return (value || '').trim().replace(/\s+/g, ' ').slice(0, 120);
}

export function isValidTargetAgency(value: string | null | undefined): boolean {
  const clean = normalizeTargetAgency(value);
  return clean.length >= 3 && clean.length <= 120;
}

export function sanitizeQuestionImageUrl(value: string | null | undefined, maxChars = 450000): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  if (trimmed.length > maxChars) return '';
  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith('/') ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }
  return '';
}

export function isValidQuestionImageUrl(value: string | null | undefined, maxChars = 450000): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return true;
  return sanitizeQuestionImageUrl(trimmed, maxChars) !== '';
}

export function computeRemainingSeconds(deadlineAtMs: number, serverNowMs: number): number {
  return Math.max(0, Math.floor((deadlineAtMs - serverNowMs) / 1000));
}

export function isAttemptExpired(deadlineAtMs: number, serverNowMs: number, graceMs = 15000): boolean {
  return serverNowMs > deadlineAtMs + graceMs;
}

export function getTkpWeight(answerPriv: QuestionPrivateAnswer | undefined, option: OptionLetter | ''): number {
  if (!answerPriv || !option) return 0;

  const weightsMap: Record<OptionLetter, number | undefined> = {
    A: answerPriv.weightA,
    B: answerPriv.weightB,
    C: answerPriv.weightC,
    D: answerPriv.weightD,
    E: answerPriv.weightE,
  };

  const definedWeights = (Object.values(weightsMap) as (number | undefined)[]).filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  );

  const allEqual =
    definedWeights.length > 0 && definedWeights.every((v) => v === definedWeights[0]);
  const maxDefined = definedWeights.length > 0 ? Math.max(...definedWeights) : 0;

  if (definedWeights.length < 5 || allEqual || maxDefined <= 1) {
    return option === answerPriv.correctAnswer ? 5 : 0;
  }

  const raw = weightsMap[option];
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  return option === answerPriv.correctAnswer ? 5 : 0;
}

export function evaluateSkdAttempt(
  questions: QuestionPublic[],
  privateAnswersMap: Record<string, QuestionPrivateAnswer>,
  userAnswers: Record<string, OptionLetter | ''>,
  examConfig: Pick<ExamConfig, 'passingGradeTwk' | 'passingGradeTiu' | 'passingGradeTkp'>
): SkdScoreSummary {
  let twkScore = 0;
  let tiuScore = 0;
  let tkpScore = 0;
  let twkCorrect = 0;
  let twkWrong = 0;
  let tiuCorrect = 0;
  let tiuWrong = 0;
  let unansweredCount = 0;

  const tkpWeightBreakdown: Record<string, number> = {
    '5': 0,
    '4': 0,
    '3': 0,
    '2': 0,
    '1': 0,
    '0': 0,
  };

  const topicStats: Record<string, { category: CategoryCode; earned: number; maxPossible: number }> = {};

  for (const q of questions) {
    const selected = userAnswers[q.id] || '';
    const priv = privateAnswersMap[q.id];
    const topicKey = `${q.category}::${q.subcategory}`;
    if (!topicStats[topicKey]) {
      topicStats[topicKey] = { category: q.category, earned: 0, maxPossible: 0 };
    }
    topicStats[topicKey].maxPossible += 5;

    if (!selected) {
      unansweredCount += 1;
      if (q.category === 'TKP') {
        tkpWeightBreakdown['0'] += 1;
      }
      continue;
    }

    if (q.category === 'TWK') {
      if (priv && selected === priv.correctAnswer) {
        twkScore += 5;
        twkCorrect += 1;
        topicStats[topicKey].earned += 5;
      } else {
        twkWrong += 1;
      }
    } else if (q.category === 'TIU') {
      if (priv && selected === priv.correctAnswer) {
        tiuScore += 5;
        tiuCorrect += 1;
        topicStats[topicKey].earned += 5;
      } else {
        tiuWrong += 1;
      }
    } else if (q.category === 'TKP') {
      const weight = getTkpWeight(priv, selected);
      tkpScore += weight;
      topicStats[topicKey].earned += weight;
      const key = String(Math.min(5, Math.max(0, weight)));
      tkpWeightBreakdown[key] = (tkpWeightBreakdown[key] || 0) + 1;
    }
  }

  const passingGradeTwk = examConfig.passingGradeTwk ?? 65;
  const passingGradeTiu = examConfig.passingGradeTiu ?? 80;
  const passingGradeTkp = examConfig.passingGradeTkp ?? 166;

  const passedTwk = twkScore >= passingGradeTwk;
  const passedTiu = tiuScore >= passingGradeTiu;
  const passedTkp = tkpScore >= passingGradeTkp;
  const passedPassingGrade = passedTwk && passedTiu && passedTkp;
  const totalScore = twkScore + tiuScore + tkpScore;

  const weakTopics = Object.entries(topicStats)
    .map(([key, stat]) => {
      const [, subcategory] = key.split('::');
      const accuracy = stat.maxPossible > 0 ? Math.round((stat.earned / stat.maxPossible) * 100) : 0;
      return { category: stat.category, subcategory, accuracy };
    })
    .filter((t) => t.accuracy < 70)
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, 6);

  return {
    twkScore,
    tiuScore,
    tkpScore,
    totalScore,
    passingGradeTwk,
    passingGradeTiu,
    passingGradeTkp,
    passedTwk,
    passedTiu,
    passedTkp,
    passedPassingGrade,
    twkCorrect,
    twkWrong,
    tiuCorrect,
    tiuWrong,
    unansweredCount,
    tkpWeightBreakdown,
    weakTopics,
  };
}

export function sortLeaderboardEntries(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (a.durationSeconds !== b.durationSeconds) return a.durationSeconds - b.durationSeconds;
    const aTime = typeof a.completedAt === 'number' ? a.completedAt : (a.completedAt?.seconds ?? 0);
    const bTime = typeof b.completedAt === 'number' ? b.completedAt : (b.completedAt?.seconds ?? 0);
    return aTime - bTime;
  });
}

export interface RankedLeaderboardRow {
  entry: LeaderboardEntry;
  rank: number;
}

export function buildRankedLeaderboardPage(
  entries: LeaderboardEntry[],
  options: {
    examFilter?: string;
    searchQuery?: string;
    page?: number;
    pageSize?: number;
  } = {}
): {
  totalBeforeSearch: number;
  totalFiltered: number;
  totalPages: number;
  currentPage: number;
  pageSize: number;
  rows: RankedLeaderboardRow[];
} {
  const examFilter = options.examFilter || 'ALL';
  const search = (options.searchQuery || '').trim().toLowerCase();
  const pageSize = Math.max(1, options.pageSize ?? 10);

  const byExam =
    examFilter === 'ALL' ? entries : entries.filter((e) => e.examId === examFilter);
  const ranked: RankedLeaderboardRow[] = sortLeaderboardEntries(byExam).map((entry, idx) => ({
    entry,
    rank: idx + 1,
  }));

  const matched = search
    ? ranked.filter(
        ({ entry }) =>
          entry.displayName.toLowerCase().includes(search) ||
          (entry.targetAgency || '').toLowerCase().includes(search) ||
          (entry.examTitle || '').toLowerCase().includes(search)
      )
    : ranked;

  const totalFiltered = matched.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const currentPage = Math.min(totalPages, Math.max(1, Math.floor(options.page ?? 1)));
  const start = (currentPage - 1) * pageSize;

  return {
    totalBeforeSearch: ranked.length,
    totalFiltered,
    totalPages,
    currentPage,
    pageSize,
    rows: matched.slice(start, start + pageSize),
  };
}

export function shouldUpdateLeaderboard(
  existing: Pick<LeaderboardEntry, 'totalScore' | 'durationSeconds'> | null | undefined,
  candidate: Pick<LeaderboardEntry, 'totalScore' | 'durationSeconds'>
): boolean {
  if (!existing) return true;
  if (candidate.totalScore > existing.totalScore) return true;
  if (
    candidate.totalScore === existing.totalScore &&
    candidate.durationSeconds < existing.durationSeconds
  ) {
    return true;
  }
  return false;
}

export function calculateVoucherDiscount(
  basePrice: number,
  voucher: { type: 'nominal' | 'percentage' | 'free_package'; value: number; minTransaction: number }
): { discountAmount: number; finalPrice: number } {
  if (basePrice < voucher.minTransaction) {
    return { discountAmount: 0, finalPrice: basePrice };
  }
  if (voucher.type === 'free_package') {
    return { discountAmount: basePrice, finalPrice: 0 };
  }
  if (voucher.type === 'percentage') {
    const pct = Math.min(100, Math.max(0, voucher.value));
    const discountAmount = Math.round((basePrice * pct) / 100);
    return { discountAmount, finalPrice: Math.max(0, basePrice - discountAmount) };
  }
  const discountAmount = Math.min(basePrice, Math.max(0, voucher.value));
  return { discountAmount, finalPrice: Math.max(0, basePrice - discountAmount) };
}
