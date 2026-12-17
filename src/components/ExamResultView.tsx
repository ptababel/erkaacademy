import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  Printer,
  ShieldAlert,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { formatDurationID, formatWIB } from '../utils/formatters';
import { sortLeaderboardEntries } from '../utils/skdScoring';
import { SEED_QUESTIONS_110 } from '../data/seedData';
import type {
  ExamResult,
  LeaderboardEntry,
  OptionLetter,
  QuestionPrivateAnswer,
  QuestionPublic,
} from '../types';

interface ExamResultViewProps {
  result: ExamResult;
  questions: QuestionPublic[];
  answers: Record<string, OptionLetter | ''>;
  demoPrivateMap?: Record<string, QuestionPrivateAnswer>;
  hasDiscussionAccess: boolean;
  backLabel?: string;
  onBack: () => void;
}

type DiscussionFilter = 'ALL' | 'CORRECT' | 'WRONG' | 'UNANSWERED' | 'TWK' | 'TIU' | 'TKP';

export function ExamResultView({
  result,
  questions,
  answers,
  demoPrivateMap,
  hasDiscussionAccess,
  backLabel = 'Kembali ke Dashboard',
  onBack,
}: ExamResultViewProps) {
  const [activeTab, setActiveTab] = useState<'summary' | 'discussion'>('summary');
  const [filter, setFilter] = useState<DiscussionFilter>('ALL');
  const [privateMap, setPrivateMap] = useState<Record<string, QuestionPrivateAnswer>>(
    demoPrivateMap || {}
  );
  const [rankPosition, setRankPosition] = useState<number | null>(null);
  const [totalParticipants, setTotalParticipants] = useState<number>(0);

  useEffect(() => {
    async function loadPrivateAndRank() {
      // Load ranking position for this exam
      try {
        const lbSnap = await getDocs(
          query(collection(db, 'leaderboards'), where('examId', '==', result.examId))
        );
        const sorted = sortLeaderboardEntries(
          lbSnap.docs.map((d) => d.data() as LeaderboardEntry)
        );
        setTotalParticipants(sorted.length);
        const idx = sorted.findIndex((e) => e.userId === result.userId);
        if (idx >= 0) setRankPosition(idx + 1);
      } catch {
        // ignore if offline
      }

      if (demoPrivateMap || !hasDiscussionAccess) return;

      const seedPriv = new Map<string, QuestionPrivateAnswer>();
      SEED_QUESTIONS_110.forEach((q) => {
        if (q.privateAnswer) seedPriv.set(q.id, q.privateAnswer);
      });

      const fsPriv = new Map<string, QuestionPrivateAnswer>();
      try {
        const freePrivSnap = await getDocs(
          query(collection(db, 'question_answers_private'), where('isFreeDrilling', '==', true))
        );
        freePrivSnap.docs.forEach((d) => {
          fsPriv.set(d.id, d.data() as QuestionPrivateAnswer);
        });
      } catch {
        // Fallback to per-doc lookup below
      }

      const missingIds = questions.filter((q) => !fsPriv.has(q.id)).map((q) => q.id);
      if (missingIds.length > 0) {
        await Promise.all(
          missingIds.map(async (qid) => {
            try {
              const snap = await getDoc(doc(db, 'question_answers_private', qid));
              if (snap.exists()) {
                fsPriv.set(qid, snap.data() as QuestionPrivateAnswer);
              }
            } catch {
              // Protected by security rules if user hasn't unlocked
            }
          })
        );
      }

      const resolved: Record<string, QuestionPrivateAnswer> = {};
      for (const q of questions) {
        if (fsPriv.has(q.id)) {
          resolved[q.id] = fsPriv.get(q.id)!;
        } else if (seedPriv.has(q.id)) {
          resolved[q.id] = seedPriv.get(q.id)!;
        }
      }
      setPrivateMap(resolved);
    }

    loadPrivateAndRank();
  }, [demoPrivateMap, hasDiscussionAccess, questions, result.examId, result.userId]);

  const barData = [
    { name: 'TWK', Nilai: result.twkScore, PassingGrade: result.passingGradeTwk },
    { name: 'TIU', Nilai: result.tiuScore, PassingGrade: result.passingGradeTiu },
    { name: 'TKP', Nilai: result.tkpScore, PassingGrade: result.passingGradeTkp },
  ];

  const radarData = [
    { subject: 'TWK', Persentase: Math.min(100, Math.round((result.twkScore / 150) * 100)) },
    { subject: 'TIU', Persentase: Math.min(100, Math.round((result.tiuScore / 175) * 100)) },
    { subject: 'TKP', Persentase: Math.min(100, Math.round((result.tkpScore / 225) * 100)) },
  ];

  const filteredQuestions = useMemo(() => {
    return questions
      .map((q, idx) => ({ q, number: idx + 1 }))
      .filter(({ q }) => {
        const selected = answers[q.id] || '';
        const priv = privateMap[q.id];
        if (filter === 'TWK' || filter === 'TIU' || filter === 'TKP') {
          return q.category === filter;
        }
        if (filter === 'UNANSWERED') return !selected;
        if (filter === 'CORRECT') {
          if (!selected || !priv) return false;
          return q.category === 'TKP'
            ? (priv[`weight${selected}` as keyof QuestionPrivateAnswer] as number) === 5
            : selected === priv.correctAnswer;
        }
        if (filter === 'WRONG') {
          if (!selected || !priv) return false;
          return q.category === 'TKP'
            ? (priv[`weight${selected}` as keyof QuestionPrivateAnswer] as number) < 5
            : selected !== priv.correctAnswer;
        }
        return true;
      });
  }, [answers, filter, privateMap, questions]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-14">
      {/* Top Bar */}
      <div className="bg-white border-b border-slate-200 sticky top-0 z-30 no-print">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm font-bold text-[#0F172A] hover:text-[#2563EB]"
          >
            <ArrowLeft className="w-4 h-4" />
            {backLabel}
          </button>

          <div className="flex items-center gap-2">
            <div className="flex p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setActiveTab('summary')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  activeTab === 'summary' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Hasil & Statistik
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('discussion')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  activeTab === 'discussion' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Pembahasan Soal
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cetak / Unduh PDF</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Header Result Banner */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div>
            <div className="text-xs font-semibold text-slate-500">
              {result.examTitle} · {formatWIB(result.completedAt || new Date())}
            </div>
            <h1 className="mt-1 text-2xl font-extrabold text-[#0F172A]">{result.userName}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span>Durasi: {formatDurationID(result.durationSeconds)}</span>
              <span>·</span>
              <span>
                Ranking:{' '}
                {rankPosition ? `#${rankPosition} dari ${totalParticipants} peserta` : 'Simulasi'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-xs font-semibold text-slate-500">Total Nilai SKD</div>
              <div className="text-4xl font-extrabold text-[#2563EB] tabular-nums">
                {result.totalScore}
                <span className="text-base text-slate-400 font-semibold"> / 550</span>
              </div>
            </div>
            <div
              className={`px-4 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                result.passedPassingGrade
                  ? 'bg-green-50 border-green-200 text-[#22C55E]'
                  : 'bg-amber-50 border-amber-200 text-[#F59E0B]'
              }`}
            >
              {result.passedPassingGrade ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Memenuhi Passing Grade Simulasi
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4" />
                  Belum Memenuhi Passing Grade Simulasi
                </>
              )}
            </div>
          </div>
        </div>

        {/* Simulation Disclaimer */}
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 flex items-center gap-2.5">
          <ShieldAlert className="w-4 h-4 text-[#F59E0B] shrink-0" />
          <span>
            Hasil ini merupakan evaluasi simulasi latihan mandiri di ERKA ACADEMY dan bukan merupakan kelulusan resmi seleksi CPNS pemerintah.
          </span>
        </div>

        {activeTab === 'summary' ? (
          <>
            {/* TWK, TIU, TKP Score Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#2563EB]">TWK</span>
                  <span
                    className={`text-xs font-bold ${
                      result.twkScore >= result.passingGradeTwk
                        ? 'text-[#22C55E]'
                        : 'text-[#EF4444]'
                    }`}
                  >
                    {result.twkScore >= result.passingGradeTwk ? 'Memenuhi PG' : 'Di Bawah PG'}
                  </span>
                </div>
                <div className="mt-2 text-3xl font-extrabold text-[#0F172A] tabular-nums">
                  {result.twkScore}
                  <span className="text-sm font-medium text-slate-400">
                    {' '}
                    / PG {result.passingGradeTwk}
                  </span>
                </div>
                <div className="mt-2 text-xs text-slate-600">
                  Benar: <strong>{result.twkCorrect}</strong> · Salah: <strong>{result.twkWrong}</strong>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#14B8A6]">TIU</span>
                  <span
                    className={`text-xs font-bold ${
                      result.tiuScore >= result.passingGradeTiu
                        ? 'text-[#22C55E]'
                        : 'text-[#EF4444]'
                    }`}
                  >
                    {result.tiuScore >= result.passingGradeTiu ? 'Memenuhi PG' : 'Di Bawah PG'}
                  </span>
                </div>
                <div className="mt-2 text-3xl font-extrabold text-[#0F172A] tabular-nums">
                  {result.tiuScore}
                  <span className="text-sm font-medium text-slate-400">
                    {' '}
                    / PG {result.passingGradeTiu}
                  </span>
                </div>
                <div className="mt-2 text-xs text-slate-600">
                  Benar: <strong>{result.tiuCorrect}</strong> · Salah: <strong>{result.tiuWrong}</strong>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#F59E0B]">TKP</span>
                  <span
                    className={`text-xs font-bold ${
                      result.tkpScore >= result.passingGradeTkp
                        ? 'text-[#22C55E]'
                        : 'text-[#EF4444]'
                    }`}
                  >
                    {result.tkpScore >= result.passingGradeTkp ? 'Memenuhi PG' : 'Di Bawah PG'}
                  </span>
                </div>
                <div className="mt-2 text-3xl font-extrabold text-[#0F172A] tabular-nums">
                  {result.tkpScore}
                  <span className="text-sm font-medium text-slate-400">
                    {' '}
                    / PG {result.passingGradeTkp}
                  </span>
                </div>
                <div className="mt-2 text-xs text-slate-600">
                  Poin 5: <strong>{result.tkpWeightBreakdown?.['5'] || 0}</strong> · Poin 4:{' '}
                  <strong>{result.tkpWeightBreakdown?.['4'] || 0}</strong> · Kosong:{' '}
                  <strong>{result.unansweredCount}</strong>
                </div>
              </div>
            </div>

            {/* Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-sm font-bold text-[#0F172A] mb-4">
                  Perbandingan Nilai vs Passing Grade
                </h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={barData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar dataKey="Nilai" fill="#2563EB" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="PassingGrade" fill="#14B8A6" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-sm font-bold text-[#0F172A] mb-4">
                  Grafik Radar Penguasaan SKD (%)
                </h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radarData}>
                      <PolarGrid stroke="#E2E8F0" />
                      <PolarAngleAxis dataKey="subject" tick={{ fontSize: 12 }} />
                      <PolarRadiusAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                      <Radar
                        name="Penguasaan"
                        dataKey="Persentase"
                        stroke="#2563EB"
                        fill="#2563EB"
                        fillOpacity={0.35}
                      />
                      <Tooltip />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* TKP Weight Distribution & Weak Topic Recommendations */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <div className="flex items-center gap-2 mb-3">
                  <Trophy className="w-4 h-4 text-[#F59E0B]" />
                  <h2 className="text-sm font-bold text-[#0F172A]">
                    Rincian Perolehan Bobot TKP
                  </h2>
                </div>
                <div className="grid grid-cols-6 gap-2 text-center">
                  {['5', '4', '3', '2', '1', '0'].map((w) => (
                    <div key={w} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-xs font-bold text-slate-500">Bobot {w}</div>
                      <div className="mt-1 text-lg font-extrabold text-[#0F172A] tabular-nums">
                        {result.tkpWeightBreakdown?.[w] || 0}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <div className="flex items-center gap-2 mb-3">
                  <Award className="w-4 h-4 text-[#2563EB]" />
                  <h2 className="text-sm font-bold text-[#0F172A]">
                    Rekomendasi Materi yang Perlu Diperkuat
                  </h2>
                </div>
                {result.weakTopics && result.weakTopics.length > 0 ? (
                  <div className="space-y-2">
                    {result.weakTopics.map((topic, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50 border border-slate-200"
                      >
                        <span className="font-semibold text-[#0F172A]">
                          {topic.category} · {topic.subcategory}
                        </span>
                        <span className="font-bold text-[#EF4444] tabular-nums">
                          Skor {topic.accuracy}%
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-600">
                    Performa Anda merata di seluruh topik. Lanjutkan latihan Drilling Soal untuk menjaga konsistensi kecepatan.
                  </p>
                )}
              </div>
            </div>
          </>
        ) : (
          /* Pembahasan Tab */
          <div className="space-y-4">
            {!hasDiscussionAccess ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
                <BookOpen className="w-8 h-8 text-slate-400 mx-auto mb-3" />
                <h2 className="text-base font-bold text-[#0F172A]">
                  Pembahasan Lengkap Khusus Paket Berbayar
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Upgrade ke Paket FR Satuan, Bundling, atau Premium untuk mengakses pembahasan lengkap, kunci jawaban, bobot TKP, dan tips cepat.
                </p>
              </div>
            ) : (
              <>
                <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: 'ALL', label: 'Semua Soal' },
                      { id: 'CORRECT', label: 'Jawaban Benar / Poin 5' },
                      { id: 'WRONG', label: 'Jawaban Salah' },
                      { id: 'UNANSWERED', label: 'Tidak Dijawab' },
                      { id: 'TWK', label: 'TWK' },
                      { id: 'TIU', label: 'TIU' },
                      { id: 'TKP', label: 'TKP' },
                    ] as { id: DiscussionFilter; label: string }[]
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                        filter === f.id
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {filteredQuestions.map(({ q, number }) => {
                  const selected = answers[q.id] || '';
                  const priv = privateMap[q.id];

                  return (
                    <div key={q.id} className="bg-white rounded-2xl border border-slate-200 p-6">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                        <span className="text-sm font-extrabold text-[#0F172A]">
                          Soal #{number} · {q.category} ({q.subcategory})
                        </span>
                        <div className="text-xs font-bold">
                          {!selected ? (
                            <span className="text-slate-500">Tidak Dijawab</span>
                          ) : priv && selected === priv.correctAnswer ? (
                            <span className="text-[#22C55E]">Jawaban Anda: {selected} (Optimal)</span>
                          ) : (
                            <span className="text-[#EF4444]">
                              Jawaban Anda: {selected} · Kunci: {priv?.correctAnswer || '-'}
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="mt-3 text-sm text-[#0F172A] leading-relaxed whitespace-pre-line">
                        {q.prompt}
                      </p>

                      {q.imageUrl && (
                        <div className="mt-3">
                          <img
                            src={q.imageUrl}
                            alt={`Ilustrasi soal ${number}`}
                            referrerPolicy="no-referrer"
                            className="max-h-72 rounded-xl border border-slate-200 object-contain bg-slate-50"
                          />
                        </div>
                      )}

                      <div className="mt-4 space-y-2">
                        {(['A', 'B', 'C', 'D', 'E'] as OptionLetter[]).map((opt) => {
                          const text = q[`option${opt}` as keyof QuestionPublic] as string;
                          const optImg = q[
                            `option${opt}ImageUrl` as keyof QuestionPublic
                          ] as string | undefined;
                          const isKey = priv?.correctAnswer === opt;
                          const isUser = selected === opt;
                          const weight =
                            q.category === 'TKP' && priv
                              ? (priv[`weight${opt}` as keyof QuestionPrivateAnswer] as number)
                              : null;

                          return (
                            <div
                              key={opt}
                              className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                                isKey
                                  ? 'bg-green-50 border-green-300 text-[#0F172A]'
                                  : isUser
                                  ? 'bg-red-50 border-red-200 text-[#0F172A]'
                                  : 'bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                            >
                              <div className="space-y-1.5 min-w-0">
                                <span>
                                  <strong>{opt}.</strong> {text}
                                </span>
                                {optImg && (
                                  <img
                                    src={optImg}
                                    alt={`Ilustrasi opsi ${opt}`}
                                    referrerPolicy="no-referrer"
                                    className="max-h-24 rounded border border-slate-200 object-contain bg-white"
                                  />
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0 font-bold">
                                {weight !== null && (
                                  <span className="text-slate-600 tabular-nums">Bobot {weight}</span>
                                )}
                                {isKey && <span className="text-[#22C55E]">Kunci</span>}
                                {isUser && <span className="text-[#2563EB]">Pilihan Anda</span>}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {priv && (
                        <div className="mt-4 p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2 text-xs text-slate-700">
                          <div>
                            <strong className="text-[#0F172A]">Pembahasan:</strong>{' '}
                            {priv.explanation}
                          </div>
                          {priv.quickTip && (
                            <div>
                              <strong className="text-[#2563EB]">Tips Cepat:</strong>{' '}
                              {priv.quickTip}
                            </div>
                          )}
                          {priv.reference && (
                            <div className="text-slate-500">
                              <strong>Referensi:</strong> {priv.reference}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
