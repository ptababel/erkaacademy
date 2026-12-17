import React, { useEffect, useMemo, useState } from 'react';
import { Bookmark, CheckCircle2, Clock, Play, RotateCcw, Star } from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useToast } from './Toast';
import { DEFAULT_CATEGORIES, SEED_QUESTIONS_110 } from '../data/seedData';
import { formatCountdown } from '../utils/formatters';
import type {
  BookmarkItem,
  CategoryCode,
  DifficultyLevel,
  OptionLetter,
  QuestionCombined,
} from '../types';

export function DrillingView() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [category, setCategory] = useState<CategoryCode | 'ALL'>('ALL');
  const [subcategory, setSubcategory] = useState<string>('ALL');
  const [difficulty, setDifficulty] = useState<DifficultyLevel | 'ALL'>('ALL');
  const [questionCount, setQuestionCount] = useState<10 | 20 | 30 | 50>(10);
  const [useTimer, setUseTimer] = useState<boolean>(true);
  const [filterMode, setFilterMode] = useState<'all' | 'favorites' | 'wrong'>('all');

  const [questionPool, setQuestionPool] = useState<QuestionCombined[]>(SEED_QUESTIONS_110);
  const [bookmarks, setBookmarks] = useState<Record<string, BookmarkItem>>({});
  const [sessionActive, setSessionActive] = useState(false);
  const [sessionQuestions, setSessionQuestions] = useState<QuestionCombined[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, OptionLetter>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadBankSoal() {
      try {
        const [qSnap, pSnap] = await Promise.all([
          getDocs(query(collection(db, 'questions'), where('status', '==', 'published'))),
          getDocs(query(collection(db, 'question_answers_private'), where('isFreeDrilling', '==', true))),
        ]);
        if (!active || qSnap.empty) return;
        const privMap = new Map<string, QuestionCombined['privateAnswer']>();
        pSnap.docs.forEach((d) => {
          privMap.set(d.id, d.data() as QuestionCombined['privateAnswer']);
        });
        const seedPrivMap = new Map<string, QuestionCombined['privateAnswer']>();
        SEED_QUESTIONS_110.forEach((s) => {
          if (s.privateAnswer) seedPrivMap.set(s.id, s.privateAnswer);
        });
        const loaded: QuestionCombined[] = qSnap.docs.map((d) => {
          const pub = d.data() as QuestionCombined;
          return {
            ...pub,
            privateAnswer: privMap.get(pub.id) || seedPrivMap.get(pub.id),
          };
        });
        if (loaded.length > 0) setQuestionPool(loaded);
      } catch {
        // Keep SEED_QUESTIONS_110 fallback
      }
    }
    loadBankSoal();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    getDocs(query(collection(db, 'bookmarks'), where('userId', '==', user.uid)))
      .then((snap) => {
        const map: Record<string, BookmarkItem> = {};
        snap.docs.forEach((d) => {
          const item = d.data() as BookmarkItem;
          map[item.questionId] = item;
        });
        setBookmarks(map);
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!sessionActive || !useTimer) return;
    const t = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(t);
          showToast('Waktu latihan drilling habis!', 'info');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [sessionActive, useTimer, showToast]);

  const subcategoriesForCat = useMemo(() => {
    if (category === 'ALL') {
      return DEFAULT_CATEGORIES.flatMap((c) => c.subcategories);
    }
    return DEFAULT_CATEGORIES.find((c) => c.code === category)?.subcategories || [];
  }, [category]);

  const startDrilling = () => {
    let pool = [...questionPool];
    if (category !== 'ALL') {
      pool = pool.filter((q) => q.category === category);
    }
    if (subcategory !== 'ALL') {
      pool = pool.filter((q) => q.subcategory === subcategory);
    }
    if (difficulty !== 'ALL') {
      pool = pool.filter((q) => q.difficulty === difficulty);
    }
    if (filterMode === 'favorites') {
      pool = pool.filter((q) => bookmarks[q.id]?.isFavorite);
    } else if (filterMode === 'wrong') {
      pool = pool.filter((q) => bookmarks[q.id]?.wasWrong);
    }

    if (pool.length === 0) {
      showToast('Tidak ada soal yang sesuai dengan filter tersebut.', 'warning');
      return;
    }

    const picked = [...pool]
      .sort(() => Math.random() - 0.5)
      .slice(0, Math.min(questionCount, pool.length));

    setSessionQuestions(picked);
    setCurrentIdx(0);
    setSelectedAnswers({});
    setSecondsLeft(picked.length * 55);
    setSessionActive(true);
  };

  const toggleBookmark = async (q: QuestionCombined, field: 'isFavorite' | 'wasWrong', forceVal?: boolean) => {
    if (!user) return;
    const bId = `${user.uid}_${q.id}`;
    const existing = bookmarks[q.id];
    const nextVal = forceVal !== undefined ? forceVal : !(existing?.[field] ?? false);

    const updated: BookmarkItem = {
      id: bId,
      userId: user.uid,
      questionId: q.id,
      category: q.category,
      subcategory: q.subcategory,
      isFavorite: field === 'isFavorite' ? nextVal : existing?.isFavorite ?? false,
      wasWrong: field === 'wasWrong' ? nextVal : existing?.wasWrong ?? false,
    };

    setBookmarks((prev) => ({ ...prev, [q.id]: updated }));

    try {
      if (!updated.isFavorite && !updated.wasWrong) {
        await deleteDoc(doc(db, 'bookmarks', bId));
      } else {
        await setDoc(doc(db, 'bookmarks', bId), {
          ...updated,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // ignore offline
    }
  };

  const handleChooseOption = (q: QuestionCombined, opt: OptionLetter) => {
    if (selectedAnswers[q.id]) return; // Lock once answered in drilling so instant feedback stays clean
    setSelectedAnswers((prev) => ({ ...prev, [q.id]: opt }));
    if (q.privateAnswer && opt !== q.privateAnswer.correctAnswer) {
      toggleBookmark(q, 'wasWrong', true);
    } else if (bookmarks[q.id]?.wasWrong) {
      toggleBookmark(q, 'wasWrong', false);
    }
  };

  if (!sessionActive) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6">
        <div>
          <h2 className="text-lg font-extrabold text-[#0F172A]">Drilling Soal Per Topik</h2>
          <p className="text-xs text-slate-600 mt-1">
            Latih soal secara terarah berdasarkan kategori, subtopik, dan tingkat kesulitan dengan pembahasan langsung setelah menjawab.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Kategori</label>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value as CategoryCode | 'ALL');
                setSubcategory('ALL');
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="ALL">Semua Kategori</option>
              <option value="TWK">TWK</option>
              <option value="TIU">TIU</option>
              <option value="TKP">TKP</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Subkategori</label>
            <select
              value={subcategory}
              onChange={(e) => setSubcategory(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="ALL">Semua Subkategori</option>
              {subcategoriesForCat.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Tingkat Kesulitan
            </label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as DifficultyLevel | 'ALL')}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="ALL">Semua Tingkat</option>
              <option value="Mudah">Mudah</option>
              <option value="Sedang">Sedang</option>
              <option value="Sulit">Sulit</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Jumlah Soal</label>
            <select
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value) as 10 | 20 | 30 | 50)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value={10}>10 Soal</option>
              <option value={20}>20 Soal</option>
              <option value={30}>30 Soal</option>
              <option value={50}>50 Soal</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'Semua Soal' },
                { id: 'favorites', label: 'Soal Favorit / Bookmark' },
                { id: 'wrong', label: 'Latih Ulang Soal Salah' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setFilterMode(m.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  filterMode === m.id
                    ? 'bg-[#0F172A] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={useTimer}
              onChange={(e) => setUseTimer(e.target.checked)}
              className="rounded border-slate-300 text-[#2563EB]"
            />
            Aktifkan Timer Latihan
          </label>
        </div>

        <button
          type="button"
          onClick={startDrilling}
          className="px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center gap-2"
        >
          <Play className="w-4 h-4" />
          Mulai Drilling Sekarang
        </button>
      </div>
    );
  }

  const activeQ = sessionQuestions[currentIdx];
  const chosen = activeQ ? selectedAnswers[activeQ.id] : undefined;
  const isFav = activeQ ? Boolean(bookmarks[activeQ.id]?.isFavorite) : false;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <span className="text-xs font-bold text-[#2563EB]">
            Soal {currentIdx + 1} dari {sessionQuestions.length} · {activeQ.category} (
            {activeQ.subcategory})
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          {useTimer && (
            <span className="px-3 py-1 rounded-lg bg-slate-100 text-xs font-mono-num font-bold text-[#0F172A] inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
              {formatCountdown(secondsLeft)}
            </span>
          )}
          <button
            type="button"
            onClick={() => toggleBookmark(activeQ, 'isFavorite')}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 ${
              isFav
                ? 'bg-amber-50 border-amber-300 text-[#F59E0B]'
                : 'bg-white border-slate-200 text-slate-600'
            }`}
          >
            {isFav ? <Star className="w-3.5 h-3.5 fill-current" /> : <Bookmark className="w-3.5 h-3.5" />}
            {isFav ? 'Difavoritkan' : 'Bookmark'}
          </button>
          <button
            type="button"
            onClick={() => setSessionActive(false)}
            className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Akhiri
          </button>
        </div>
      </div>

      <p className="text-sm sm:text-base text-[#0F172A] leading-relaxed whitespace-pre-line">
        {activeQ.prompt}
      </p>

      {activeQ.imageUrl && (
        <div>
          <img
            src={activeQ.imageUrl}
            alt="Ilustrasi soal drilling"
            referrerPolicy="no-referrer"
            className="max-h-72 rounded-xl border border-slate-200 object-contain bg-slate-50"
          />
        </div>
      )}

      <div className="space-y-2.5">
        {(['A', 'B', 'C', 'D', 'E'] as OptionLetter[]).map((opt) => {
          const text = activeQ[`option${opt}` as keyof QuestionCombined] as string;
          const optImg = activeQ[`option${opt}ImageUrl` as keyof QuestionCombined] as
            | string
            | undefined;
          const isKey = activeQ.privateAnswer?.correctAnswer === opt;
          const isChosen = chosen === opt;

          let style = 'border-slate-200 bg-slate-50/50 hover:bg-slate-100';
          if (chosen) {
            if (isKey) style = 'border-[#22C55E] bg-green-50';
            else if (isChosen) style = 'border-[#EF4444] bg-red-50';
          }

          return (
            <button
              key={opt}
              type="button"
              onClick={() => handleChooseOption(activeQ, opt)}
              className={`w-full text-left p-3.5 rounded-xl border flex items-start gap-3 transition-colors ${style}`}
            >
              <span className="w-7 h-7 rounded-full bg-white border border-slate-300 flex items-center justify-center text-xs font-bold shrink-0">
                {opt}
              </span>
              <div className="space-y-1.5 min-w-0">
                {text && <span className="block text-sm text-[#0F172A]">{text}</span>}
                {optImg && (
                  <img
                    src={optImg}
                    alt={`Ilustrasi opsi ${opt}`}
                    referrerPolicy="no-referrer"
                    className="max-h-24 rounded border border-slate-200 object-contain bg-white"
                  />
                )}
              </div>
            </button>
          );
        })}
      </div>

      {chosen && activeQ.privateAnswer && (
        <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2 text-xs text-slate-700">
          <div className="flex items-center gap-1.5 font-bold text-[#0F172A]">
            <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
            Kunci Jawaban: {activeQ.privateAnswer.correctAnswer}
          </div>
          <p>{activeQ.privateAnswer.explanation}</p>
          {activeQ.privateAnswer.quickTip && (
            <p className="text-[#2563EB]">
              <strong>Tips Cepat:</strong> {activeQ.privateAnswer.quickTip}
            </p>
          )}
        </div>
      )}

      <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
        <button
          type="button"
          disabled={currentIdx === 0}
          onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold disabled:opacity-40"
        >
          Sebelumnya
        </button>
        <button
          type="button"
          disabled={currentIdx >= sessionQuestions.length - 1}
          onClick={() => setCurrentIdx((i) => Math.min(sessionQuestions.length - 1, i + 1))}
          className="px-4 py-2 rounded-xl bg-[#0F172A] text-white text-xs font-bold disabled:opacity-40"
        >
          Soal Berikutnya
        </button>
      </div>
    </div>
  );
}
