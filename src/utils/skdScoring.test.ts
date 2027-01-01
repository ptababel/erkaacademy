import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CPNS_AGENCY_OPTIONS,
  TRYOUT_AKBAR_END_MS,
  TRYOUT_AKBAR_START_MS,
  buildRankedLeaderboardPage,
  calculateVoucherDiscount,
  computeRemainingSeconds,
  evaluateSkdAttempt,
  getExamAccessWindowState,
  getTkpWeight,
  isAttemptExpired,
  isValidQuestionImageUrl,
  isValidTargetAgency,
  normalizeTargetAgency,
  pickFeaturedAkbarExam,
  sanitizeQuestionImageUrl,
  shouldUpdateLeaderboard,
  sortLeaderboardEntries,
} from './skdScoring';
import { validateAndNormalizeRow } from './xlsxParser';
import {
  formatScheduleRangeWIB,
  formatShortWIB,
  syncAkbarScheduleDescription,
} from './formatters';
import type { LeaderboardEntry, QuestionPrivateAnswer, QuestionPublic } from '../types';

test('evaluateSkdAttempt scores TWK (5/0), TIU (5/0), TKP (1..5/0) and passing grade accurately', () => {
  const questions: QuestionPublic[] = [
    {
      id: 'q1',
      category: 'TWK',
      subcategory: 'Pilar Negara',
      prompt: 'Soal TWK 1',
      optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', optionE: 'E',
      difficulty: 'Mudah',
      tags: [],
      status: 'published',
    },
    {
      id: 'q2',
      category: 'TIU',
      subcategory: 'Silogisme',
      prompt: 'Soal TIU 1',
      optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', optionE: 'E',
      difficulty: 'Sedang',
      tags: [],
      status: 'published',
    },
    {
      id: 'q3',
      category: 'TKP',
      subcategory: 'Pelayanan Publik',
      prompt: 'Soal TKP 1',
      optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', optionE: 'E',
      difficulty: 'Sedang',
      tags: [],
      status: 'published',
    },
    {
      id: 'q4',
      category: 'TWK',
      subcategory: 'Integritas',
      prompt: 'Soal TWK 2',
      optionA: 'A', optionB: 'B', optionC: 'C', optionD: 'D', optionE: 'E',
      difficulty: 'Sulit',
      tags: [],
      status: 'published',
    },
  ];

  const priv: Record<string, QuestionPrivateAnswer> = {
    q1: { questionId: 'q1', category: 'TWK', correctAnswer: 'B', explanation: 'Ok' },
    q2: { questionId: 'q2', category: 'TIU', correctAnswer: 'A', explanation: 'Ok' },
    q3: {
      questionId: 'q3',
      category: 'TKP',
      correctAnswer: 'C',
      weightA: 2, weightB: 3, weightC: 5, weightD: 4, weightE: 1,
      explanation: 'Ok',
    },
    q4: { questionId: 'q4', category: 'TWK', correctAnswer: 'D', explanation: 'Ok' },
  };

  const result = evaluateSkdAttempt(
    questions,
    priv,
    { q1: 'B', q2: 'C', q3: 'D', q4: '' },
    { passingGradeTwk: 5, passingGradeTiu: 5, passingGradeTkp: 4 }
  );

  assert.equal(result.twkScore, 5);
  assert.equal(result.tiuScore, 0);
  assert.equal(result.tkpScore, 4);
  assert.equal(result.totalScore, 9);
  assert.equal(result.twkCorrect, 1);
  assert.equal(result.twkWrong, 0);
  assert.equal(result.tiuCorrect, 0);
  assert.equal(result.tiuWrong, 1);
  assert.equal(result.unansweredCount, 1);
  assert.equal(result.passedTwk, true);
  assert.equal(result.passedTiu, false);
  assert.equal(result.passedTkp, true);
  assert.equal(result.passedPassingGrade, false);
});

test('server-deadline countdown and expiry guard cannot be bypassed', () => {
  const deadline = 1_700_000_000_000 + 60_000;
  assert.equal(computeRemainingSeconds(deadline, 1_700_000_000_000), 60);
  assert.equal(computeRemainingSeconds(deadline, deadline + 5000), 0);
  assert.equal(isAttemptExpired(deadline, deadline + 10000, 15000), false);
  assert.equal(isAttemptExpired(deadline, deadline + 20000, 15000), true);
});

test('leaderboard sorts by highest totalScore, then fastest duration, then earlier completion', () => {
  const entries: LeaderboardEntry[] = [
    { id: '1', examId: 'e1', examTitle: 'E1', packageId: 'p1', userId: 'u1', displayName: 'Andi', twkScore: 100, tiuScore: 120, tkpScore: 180, totalScore: 400, durationSeconds: 3200, completedAt: 200 },
    { id: '2', examId: 'e1', examTitle: 'E1', packageId: 'p1', userId: 'u2', displayName: 'Budi', twkScore: 100, tiuScore: 120, tkpScore: 180, totalScore: 400, durationSeconds: 2900, completedAt: 300 },
    { id: '3', examId: 'e1', examTitle: 'E1', packageId: 'p1', userId: 'u3', displayName: 'Citra', twkScore: 110, tiuScore: 130, tkpScore: 190, totalScore: 430, durationSeconds: 4000, completedAt: 100 },
  ];
  const sorted = sortLeaderboardEntries(entries);
  assert.deepEqual(sorted.map((s) => s.displayName), ['Citra', 'Budi', 'Andi']);

  assert.equal(shouldUpdateLeaderboard(null, { totalScore: 300, durationSeconds: 2000 }), true);
  assert.equal(
    shouldUpdateLeaderboard({ totalScore: 350, durationSeconds: 2000 }, { totalScore: 380, durationSeconds: 2500 }),
    true
  );
  assert.equal(
    shouldUpdateLeaderboard({ totalScore: 350, durationSeconds: 2000 }, { totalScore: 350, durationSeconds: 1800 }),
    true
  );
  assert.equal(
    shouldUpdateLeaderboard({ totalScore: 350, durationSeconds: 2000 }, { totalScore: 320, durationSeconds: 1500 }),
    false
  );
});

test('voucher discount calculator enforces minTransaction and percentage/nominal bounds', () => {
  const pct = calculateVoucherDiscount(45000, { type: 'percentage', value: 20, minTransaction: 20000 });
  assert.equal(pct.discountAmount, 9000);
  assert.equal(pct.finalPrice, 36000);

  const belowMin = calculateVoucherDiscount(10000, { type: 'nominal', value: 5000, minTransaction: 20000 });
  assert.equal(belowMin.discountAmount, 0);
  assert.equal(belowMin.finalPrice, 10000);
});

test('xlsx row validator catches missing fields and invalid TKP weights', () => {
  const invalid = validateAndNormalizeRow({
    ID: 'q_bad',
    KATEGORI: 'TKP',
    SUBKATEGORI: 'Profesionalisme',
    PERTANYAAN: 'Contoh pertanyaan valid panjangnya',
    OPSI_A: 'A', OPSI_B: 'B', OPSI_C: 'C', OPSI_D: 'D', OPSI_E: 'E',
    KUNCI: 'Z',
    BOBOT_A: 6, BOBOT_B: 2, BOBOT_C: 3, BOBOT_D: 4, BOBOT_E: 5,
    PEMBAHASAN: '',
  }, 2);
  assert.equal(invalid.errors.length >= 3, true);
});

test('Try Out Akbar schedule window enforces 17 Dec 2026 08:00-20:00 WIB accurately', () => {
  assert.equal(TRYOUT_AKBAR_START_MS, Date.parse('2026-12-17T08:00:00+07:00'));
  assert.equal(TRYOUT_AKBAR_END_MS, Date.parse('2026-12-17T20:00:00+07:00'));

  const akbarSchedule = {
    startAtMs: TRYOUT_AKBAR_START_MS,
    endAtMs: TRYOUT_AKBAR_END_MS,
  };

  // Before 08:00 WIB (e.g., 17 Dec 2026 07:59:59 WIB) -> upcoming / locked
  const beforeStart = getExamAccessWindowState(akbarSchedule, TRYOUT_AKBAR_START_MS - 1000);
  assert.equal(beforeStart.status, 'upcoming');
  assert.equal(beforeStart.remainingToStartMs, 1000);

  // Inside 08:00 - 20:00 WIB -> open
  const atStart = getExamAccessWindowState(akbarSchedule, TRYOUT_AKBAR_START_MS);
  assert.equal(atStart.status, 'open');

  const midday = getExamAccessWindowState(akbarSchedule, Date.parse('2026-12-17T14:00:00+07:00'));
  assert.equal(midday.status, 'open');

  const atEnd = getExamAccessWindowState(akbarSchedule, TRYOUT_AKBAR_END_MS);
  assert.equal(atEnd.status, 'open');

  // After 20:00 WIB -> ended
  const afterEnd = getExamAccessWindowState(akbarSchedule, TRYOUT_AKBAR_END_MS + 1000);
  assert.equal(afterEnd.status, 'ended');

  // Unscheduled exams remain open
  assert.equal(getExamAccessWindowState({}, Date.now()).status, 'open');
});

test('CPNS target agency validation requires non-empty institution >= 3 characters', () => {
  assert.equal(isValidTargetAgency(''), false);
  assert.equal(isValidTargetAgency('  ab  '), false);
  assert.equal(isValidTargetAgency('Kementerian Keuangan'), true);
  assert.equal(CPNS_AGENCY_OPTIONS.includes('Kementerian Kehutanan'), true);
  assert.equal(isValidTargetAgency('Kementerian Kehutanan'), true);
  assert.equal(normalizeTargetAgency('   Kejaksaan   Agung   RI  '), 'Kejaksaan Agung RI');
});

test('question image URL sanitizer accepts safe URLs, local paths, and base64 data URLs while rejecting unsafe schemes', () => {
  assert.equal(isValidQuestionImageUrl('https://cdn.example.com/figural.png'), true);
  assert.equal(isValidQuestionImageUrl('/assets/figural-01.png'), true);
  assert.equal(isValidQuestionImageUrl('data:image/webp;base64,UklGRh4AAABXRUJQ'), true);
  assert.equal(isValidQuestionImageUrl('javascript:alert(1)'), false);
  assert.equal(sanitizeQuestionImageUrl('  javascript:alert(1) '), '');

  const imported = validateAndNormalizeRow({
    ID: 'q_figural_01',
    KATEGORI: 'TIU',
    SUBKATEGORI: 'Kemampuan Figural',
    PERTANYAAN: 'Perhatikan gambar pola berikut!',
    OPSI_A: 'Gambar A',
    OPSI_B: 'Gambar B',
    OPSI_C: 'Gambar C',
    OPSI_D: 'Gambar D',
    OPSI_E: 'Gambar E',
    KUNCI: 'B',
    PEMBAHASAN: 'Rotasi 90 derajat searah jarum jam.',
    GAMBAR_SOAL: 'https://cdn.example.com/figural-42.png',
  }, 2);
  assert.equal(imported.errors.length, 0);
  assert.equal(imported.imageUrl, 'https://cdn.example.com/figural-42.png');
});

test('TKP scoring multiplies correct answer by 5 when weights are flat or 0/1-scaled while keeping BKN 1-5 weights intact', () => {
  const flatTkp: QuestionPrivateAnswer = {
    questionId: 'tkp_flat',
    category: 'TKP',
    correctAnswer: 'B',
    weightA: 1,
    weightB: 1,
    weightC: 1,
    weightD: 1,
    weightE: 1,
    explanation: 'Opsi B paling tepat',
  };
  assert.equal(getTkpWeight(flatTkp, 'B'), 5);
  assert.equal(getTkpWeight(flatTkp, 'A'), 0);
  assert.equal(getTkpWeight(flatTkp, ''), 0);

  const binaryOneZero: QuestionPrivateAnswer = {
    questionId: 'tkp_bin',
    category: 'TKP',
    correctAnswer: 'D',
    weightA: 0,
    weightB: 0,
    weightC: 0,
    weightD: 1,
    weightE: 0,
    explanation: 'Opsi D paling tepat',
  };
  assert.equal(getTkpWeight(binaryOneZero, 'D'), 5);
  assert.equal(getTkpWeight(binaryOneZero, 'C'), 0);

  const bknScale: QuestionPrivateAnswer = {
    questionId: 'tkp_bkn',
    category: 'TKP',
    correctAnswer: 'C',
    weightA: 2,
    weightB: 3,
    weightC: 5,
    weightD: 4,
    weightE: 1,
    explanation: 'Skala 1-5',
  };
  assert.equal(getTkpWeight(bknScale, 'C'), 5);
  assert.equal(getTkpWeight(bknScale, 'D'), 4);
  assert.equal(getTkpWeight(bknScale, 'E'), 1);

  const tkpBlankExcel = validateAndNormalizeRow({
    ID: 'tkp_excel_1',
    KATEGORI: 'TKP',
    SUBKATEGORI: 'Pelayanan Publik',
    PERTANYAAN: 'Contoh soal TKP dari Excel tanpa bobot',
    OPSI_A: 'Opsi A',
    OPSI_B: 'Opsi B',
    OPSI_C: 'Opsi C',
    OPSI_D: 'Opsi D',
    OPSI_E: 'Opsi E',
    KUNCI: 'E',
    BOBOT_A: '',
    BOBOT_B: '',
    BOBOT_C: '',
    BOBOT_D: '',
    BOBOT_E: '',
    PEMBAHASAN: 'Pembahasan lengkap',
  }, 3);
  assert.equal(tkpBlankExcel.errors.length, 0);
  assert.equal(tkpBlankExcel.weightE, 5);
  assert.equal(tkpBlankExcel.weightA, 0);
});

test('dynamic WIB schedule formatters reflect updated 19 Dec 2026 schedule and replace stale 17 Dec text', () => {
  const dec19Start = Date.parse('2026-12-19T08:00:00+07:00');
  const dec19End = Date.parse('2026-12-19T20:00:00+07:00');
  const dec21End = Date.parse('2026-12-21T00:00:00+07:00');

  assert.equal(formatShortWIB(dec19Start), '19 Des 08.00 WIB');
  assert.equal(
    formatScheduleRangeWIB(dec19Start, dec19End),
    '19 Desember 2026 · 08.00 – 20.00 WIB'
  );
  assert.equal(
    formatScheduleRangeWIB(dec19Start, dec21End),
    '19 Desember 2026, 08.00 WIB – 21 Desember 2026, 00.00 WIB'
  );
  assert.equal(
    syncAkbarScheduleDescription(
      'Simulasi SKD CPNS serentak nasional se-Indonesia. Dibuka khusus pada 17 Desember 2026 pukul 08.00 - 20.00 WIB dengan wajib mengisi instansi tujuan CPNS sebelum mulai.',
      dec19Start,
      dec21End
    ),
    'Simulasi SKD CPNS serentak nasional se-Indonesia. Dibuka khusus pada 19 Desember 2026, 08.00 WIB – 21 Desember 2026, 00.00 WIB dengan wajib mengisi instansi tujuan CPNS sebelum mulai.'
  );
});

test('pickFeaturedAkbarExam chooses open or upcoming Batch 2 over ended SKD_AKBAR exams', () => {
  const baseExam = {
    description: '',
    year: 2026,
    packageId: 'pkg',
    questionIds: [],
    durationMinutes: 100,
    totalQuestions: 110,
    twkCount: 30,
    tiuCount: 35,
    tkpCount: 45,
    passingGradeTwk: 65,
    passingGradeTiu: 80,
    passingGradeTkp: 166,
    isFree: true,
    maxAttempts: 3,
    allowDiscussion: true,
    shuffleQuestions: false,
    shuffleOptions: false,
    status: 'published' as const,
    version: 1,
  };

  const endedGratis = {
    ...baseExam,
    id: 'exam_gratis_1',
    title: 'Try Out SKD Gratis — Simulasi CAT Nasional 2026',
    examType: 'SKD_AKBAR' as const,
    startAtMs: Date.parse('2026-12-19T08:00:00+07:00'),
    endAtMs: Date.parse('2026-12-21T00:00:00+07:00'),
  };

  const batch2 = {
    ...baseExam,
    id: 'exam_tryout_akbar_2026',
    title: 'Try Out Akbar SKD Se-Indonesia — Batch 2',
    examType: 'SKD_AKBAR' as const,
    startAtMs: Date.parse('2027-01-02T08:00:00+07:00'),
    endAtMs: Date.parse('2027-01-05T00:00:00+07:00'),
  };

  const nowDec29 = Date.parse('2026-12-29T16:35:00+07:00');
  assert.equal(pickFeaturedAkbarExam([endedGratis, batch2], nowDec29)?.id, 'exam_tryout_akbar_2026');

  const nowJan3 = Date.parse('2027-01-03T10:00:00+07:00');
  assert.equal(pickFeaturedAkbarExam([endedGratis, batch2], nowJan3)?.id, 'exam_tryout_akbar_2026');

  const nowJan10 = Date.parse('2027-01-10T10:00:00+07:00');
  assert.equal(pickFeaturedAkbarExam([endedGratis, batch2], nowJan10)?.id, 'exam_tryout_akbar_2026');
});

test('buildRankedLeaderboardPage paginates 10 rows per page and preserves true overall rank on search and page 2', () => {
  const entries: LeaderboardEntry[] = Array.from({ length: 23 }, (_, i) => ({
    id: `lb_${i}`,
    examId: i % 5 === 0 ? 'exam_akbar' : 'exam_gratis',
    examTitle: i % 5 === 0 ? 'Try Out Akbar' : 'Try Out Gratis',
    packageId: 'pkg',
    userId: `u_${i}`,
    displayName: `Peserta ${String(i + 1).padStart(2, '0')}`,
    targetAgency: i === 12 ? 'Kementerian Kehutanan' : 'Kementerian Keuangan',
    twkScore: 100,
    tiuScore: 100,
    tkpScore: 200,
    totalScore: 500 - i * 5,
    durationSeconds: 1800 + i * 10,
    completedAt: 1000 + i,
  }));

  const p1 = buildRankedLeaderboardPage(entries, { page: 1, pageSize: 10 });
  assert.equal(p1.totalBeforeSearch, 23);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.rows.length, 10);
  assert.equal(p1.rows[0].rank, 1);
  assert.equal(p1.rows[9].rank, 10);

  const p2 = buildRankedLeaderboardPage(entries, { page: 2, pageSize: 10 });
  assert.equal(p2.rows.length, 10);
  assert.equal(p2.rows[0].rank, 11);
  assert.equal(p2.rows[9].rank, 20);

  const search = buildRankedLeaderboardPage(entries, {
    searchQuery: 'kehutanan',
    page: 1,
    pageSize: 10,
  });
  assert.equal(search.totalFiltered, 1);
  assert.equal(search.rows[0].entry.displayName, 'Peserta 13');
  assert.equal(search.rows[0].rank, 13);

  const filteredExam = buildRankedLeaderboardPage(entries, {
    examFilter: 'exam_akbar',
    page: 99,
    pageSize: 10,
  });
  assert.equal(filteredExam.totalBeforeSearch, 5);
  assert.equal(filteredExam.currentPage, 1);
  assert.equal(filteredExam.rows[0].rank, 1);
});
