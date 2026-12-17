import * as XLSX from 'xlsx';
import type { CategoryCode, DifficultyLevel, OptionLetter, QuestionCombined } from '../types';

export interface ParsedQuestionRow {
  rowIndex: number;
  id: string;
  category: CategoryCode;
  subcategory: string;
  prompt: string;
  imageUrl?: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  optionE: string;
  correctAnswer: OptionLetter;
  weightA: number;
  weightB: number;
  weightC: number;
  weightD: number;
  weightE: number;
  explanation: string;
  reference: string;
  difficulty: DifficultyLevel;
  tags: string[];
  errors: string[];
}

export const EXPECTED_IMPORT_COLUMNS = [
  'ID',
  'KATEGORI',
  'SUBKATEGORI',
  'PERTANYAAN',
  'OPSI_A',
  'OPSI_B',
  'OPSI_C',
  'OPSI_D',
  'OPSI_E',
  'KUNCI',
  'BOBOT_A',
  'BOBOT_B',
  'BOBOT_C',
  'BOBOT_D',
  'BOBOT_E',
  'PEMBAHASAN',
  'REFERENSI',
  'TINGKAT_KESULITAN',
  'TAG',
  'GAMBAR_SOAL',
];

export function validateAndNormalizeRow(raw: Record<string, unknown>, rowIndex: number): ParsedQuestionRow {
  const errors: string[] = [];
  const str = (k: string) => String(raw[k] ?? '').trim();
  const num = (k: string, def = 0) => {
    const rawVal = raw[k];
    if (rawVal === undefined || rawVal === null || String(rawVal).trim() === '') {
      return def;
    }
    const val = Number(rawVal);
    return Number.isFinite(val) ? val : def;
  };

  const id = str('ID') || `q_imp_${Date.now()}_${rowIndex}`;
  const rawCat = str('KATEGORI').toUpperCase();
  const category: CategoryCode =
    rawCat === 'TWK' || rawCat === 'TIU' || rawCat === 'TKP' ? rawCat : 'TWK';
  if (rawCat !== 'TWK' && rawCat !== 'TIU' && rawCat !== 'TKP') {
    errors.push(`KATEGORI tidak valid ("${rawCat}", harus TWK/TIU/TKP)`);
  }

  const subcategory = str('SUBKATEGORI');
  if (!subcategory) errors.push('SUBKATEGORI wajib diisi');

  const prompt = str('PERTANYAAN');
  if (prompt.length < 5) errors.push('PERTANYAAN terlalu pendek (min 5 karakter)');

  const optionA = str('OPSI_A');
  const optionB = str('OPSI_B');
  const optionC = str('OPSI_C');
  const optionD = str('OPSI_D');
  const optionE = str('OPSI_E');
  if (!optionA || !optionB || !optionC || !optionD || !optionE) {
    errors.push('Semua opsi A sampai E wajib diisi');
  }

  const rawKey = str('KUNCI').toUpperCase();
  const validKeys: OptionLetter[] = ['A', 'B', 'C', 'D', 'E'];
  const correctAnswer: OptionLetter = validKeys.includes(rawKey as OptionLetter)
    ? (rawKey as OptionLetter)
    : 'A';
  if (!validKeys.includes(rawKey as OptionLetter)) {
    errors.push(`KUNCI tidak valid ("${rawKey}", harus A-E)`);
  }

  let weightA = num('BOBOT_A', correctAnswer === 'A' ? 5 : 0);
  let weightB = num('BOBOT_B', correctAnswer === 'B' ? 5 : 0);
  let weightC = num('BOBOT_C', correctAnswer === 'C' ? 5 : 0);
  let weightD = num('BOBOT_D', correctAnswer === 'D' ? 5 : 0);
  let weightE = num('BOBOT_E', correctAnswer === 'E' ? 5 : 0);

  if (category === 'TKP') {
    const weights = [weightA, weightB, weightC, weightD, weightE];
    if (weights.some((w) => w < 0 || w > 5)) {
      errors.push('Bobot TKP harus bernilai 0 sampai 5 untuk setiap opsi');
    } else {
      const allEqual = weights.every((w) => w === weights[0]);
      const maxW = Math.max(...weights);
      if (allEqual || maxW <= 1) {
        weightA = correctAnswer === 'A' ? 5 : 0;
        weightB = correctAnswer === 'B' ? 5 : 0;
        weightC = correctAnswer === 'C' ? 5 : 0;
        weightD = correctAnswer === 'D' ? 5 : 0;
        weightE = correctAnswer === 'E' ? 5 : 0;
      }
    }
  }

  const explanation = str('PEMBAHASAN');
  if (!explanation) errors.push('PEMBAHASAN wajib diisi');

  const reference = str('REFERENSI');
  const rawDiff = str('TINGKAT_KESULITAN');
  const difficulty: DifficultyLevel =
    rawDiff === 'Mudah' || rawDiff === 'Sedang' || rawDiff === 'Sulit' ? rawDiff : 'Sedang';

  const tagsRaw = str('TAG');
  const tags = tagsRaw ? tagsRaw.split(',').map((t) => t.trim()).filter(Boolean) : ['Reguler'];

  const imageUrl = str('GAMBAR_SOAL') || str('IMAGE_URL');

  return {
    rowIndex,
    id: id.replace(/[^a-zA-Z0-9_-]/g, '_'),
    category,
    subcategory,
    prompt,
    ...(imageUrl ? { imageUrl } : {}),
    optionA,
    optionB,
    optionC,
    optionD,
    optionE,
    correctAnswer,
    weightA,
    weightB,
    weightC,
    weightD,
    weightE,
    explanation,
    reference,
    difficulty,
    tags,
    errors,
  };
}

export async function parseQuestionSpreadsheet(file: File): Promise<ParsedQuestionRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  return rows.map((row, idx) => validateAndNormalizeRow(row, idx + 2));
}

export function downloadQuestionTemplateXlsx(): void {
  const sampleRows = [
    {
      ID: 'twk_sample_01',
      KATEGORI: 'TWK',
      SUBKATEGORI: 'Pilar Negara',
      PERTANYAAN: 'Lembaga negara yang berwenang menguji undang-undang terhadap UUD 1945 adalah ...',
      OPSI_A: 'Mahkamah Agung',
      OPSI_B: 'Mahkamah Konstitusi',
      OPSI_C: 'Komisi Yudisial',
      OPSI_D: 'Majelis Permusyawaratan Rakyat',
      OPSI_E: 'Dewan Perwakilan Rakyat',
      KUNCI: 'B',
      BOBOT_A: 0,
      BOBOT_B: 5,
      BOBOT_C: 0,
      BOBOT_D: 0,
      BOBOT_E: 0,
      PEMBAHASAN: 'Sesuai Pasal 24C ayat (1) UUD 1945, Mahkamah Konstitusi berwenang mengadili pada tingkat pertama dan terakhir yang putusannya bersifat final untuk menguji undang-undang terhadap UUD.',
      REFERENSI: 'UUD NRI Tahun 1945 Pasal 24C ayat (1)',
      TINGKAT_KESULITAN: 'Mudah',
      TAG: 'Reguler,Pilar Negara',
    },
    {
      ID: 'tkp_sample_01',
      KATEGORI: 'TKP',
      SUBKATEGORI: 'Pelayanan Publik',
      PERTANYAAN: 'Ketika antrean loket pelayanan sedang padat dan seorang lansia meminta bantuan pengisian formulir, sikap Anda adalah ...',
      OPSI_A: 'Memintanya menunggu sampai antrean selesai',
      OPSI_B: 'Meminta petugas keamanan membantu tanpa menunda loket',
      OPSI_C: 'Mengarahkan ke loket prioritas dan membantu pengisian formulir dengan ramah',
      OPSI_D: 'Menjelaskan bahwa pengisian formulir adalah tanggung jawab pemohon',
      OPSI_E: 'Menutup loket sementara untuk membantunya',
      KUNCI: 'C',
      BOBOT_A: 2,
      BOBOT_B: 4,
      BOBOT_C: 5,
      BOBOT_D: 1,
      BOBOT_E: 3,
      PEMBAHASAN: 'Pelayanan publik yang responsif dan ramah memprioritaskan kelompok rentan (lansia) melalui jalur prioritas tanpa mengorbankan keteraturan antrean.',
      REFERENSI: 'UU No. 25 Tahun 2009 tentang Pelayanan Publik',
      TINGKAT_KESULITAN: 'Sedang',
      TAG: 'HOTS,Pelayanan Publik',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows, { header: EXPECTED_IMPORT_COLUMNS });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Soal_SKD');
  XLSX.writeFile(wb, 'Template_Import_Soal_ERKA_ACADEMY.xlsx');
}

export function exportQuestionsToXlsx(questions: QuestionCombined[]): void {
  const rows = questions.map((q) => ({
    ID: q.id,
    KATEGORI: q.category,
    SUBKATEGORI: q.subcategory,
    PERTANYAAN: q.prompt,
    OPSI_A: q.optionA,
    OPSI_B: q.optionB,
    OPSI_C: q.optionC,
    OPSI_D: q.optionD,
    OPSI_E: q.optionE,
    KUNCI: q.privateAnswer?.correctAnswer || '',
    BOBOT_A: q.privateAnswer?.weightA ?? '',
    BOBOT_B: q.privateAnswer?.weightB ?? '',
    BOBOT_C: q.privateAnswer?.weightC ?? '',
    BOBOT_D: q.privateAnswer?.weightD ?? '',
    BOBOT_E: q.privateAnswer?.weightE ?? '',
    PEMBAHASAN: q.privateAnswer?.explanation || '',
    REFERENSI: q.privateAnswer?.reference || '',
    TINGKAT_KESULITAN: q.difficulty,
    TAG: (q.tags || []).join(','),
    GAMBAR_SOAL: q.imageUrl || '',
  }));
  const ws = XLSX.utils.json_to_sheet(rows, { header: EXPECTED_IMPORT_COLUMNS });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Bank_Soal_SKD');
  XLSX.writeFile(wb, `Bank_Soal_ERKA_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
