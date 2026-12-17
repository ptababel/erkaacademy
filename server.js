// server.ts
import "dotenv/config";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "dev-volt-xk4jk",
  appId: "1:895088370398:web:e26f7ec332c4a75f1f584f",
  apiKey: "AIzaSyDtFsM4DLxrxB0HlNZd0mlW-dBtRizEkSA",
  authDomain: "dev-volt-xk4jk.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-e85fc726-4bd5-456e-80ad-4beeb430ebd6",
  storageBucket: "dev-volt-xk4jk.firebasestorage.app",
  messagingSenderId: "895088370398",
  measurementId: "",
  oAuthClientId: "895088370398-rg2c050fpstv9p9ohtrnf0ahd19fjp31.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// src/utils/skdScoring.ts
var TRYOUT_AKBAR_START_MS = 17974692e5;
var TRYOUT_AKBAR_END_MS = 17975124e5;
function isAttemptExpired(deadlineAtMs, serverNowMs, graceMs = 15e3) {
  return serverNowMs > deadlineAtMs + graceMs;
}
function getTkpWeight(answerPriv, option) {
  if (!answerPriv || !option) return 0;
  const weightsMap = {
    A: answerPriv.weightA,
    B: answerPriv.weightB,
    C: answerPriv.weightC,
    D: answerPriv.weightD,
    E: answerPriv.weightE
  };
  const definedWeights = Object.values(weightsMap).filter(
    (v) => typeof v === "number" && Number.isFinite(v)
  );
  const allEqual = definedWeights.length > 0 && definedWeights.every((v) => v === definedWeights[0]);
  const maxDefined = definedWeights.length > 0 ? Math.max(...definedWeights) : 0;
  if (definedWeights.length < 5 || allEqual || maxDefined <= 1) {
    return option === answerPriv.correctAnswer ? 5 : 0;
  }
  const raw = weightsMap[option];
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  return option === answerPriv.correctAnswer ? 5 : 0;
}
function evaluateSkdAttempt(questions, privateAnswersMap, userAnswers, examConfig) {
  let twkScore = 0;
  let tiuScore = 0;
  let tkpScore = 0;
  let twkCorrect = 0;
  let twkWrong = 0;
  let tiuCorrect = 0;
  let tiuWrong = 0;
  let unansweredCount = 0;
  const tkpWeightBreakdown = {
    "5": 0,
    "4": 0,
    "3": 0,
    "2": 0,
    "1": 0,
    "0": 0
  };
  const topicStats = {};
  for (const q of questions) {
    const selected = userAnswers[q.id] || "";
    const priv = privateAnswersMap[q.id];
    const topicKey = `${q.category}::${q.subcategory}`;
    if (!topicStats[topicKey]) {
      topicStats[topicKey] = { category: q.category, earned: 0, maxPossible: 0 };
    }
    topicStats[topicKey].maxPossible += 5;
    if (!selected) {
      unansweredCount += 1;
      if (q.category === "TKP") {
        tkpWeightBreakdown["0"] += 1;
      }
      continue;
    }
    if (q.category === "TWK") {
      if (priv && selected === priv.correctAnswer) {
        twkScore += 5;
        twkCorrect += 1;
        topicStats[topicKey].earned += 5;
      } else {
        twkWrong += 1;
      }
    } else if (q.category === "TIU") {
      if (priv && selected === priv.correctAnswer) {
        tiuScore += 5;
        tiuCorrect += 1;
        topicStats[topicKey].earned += 5;
      } else {
        tiuWrong += 1;
      }
    } else if (q.category === "TKP") {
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
  const weakTopics = Object.entries(topicStats).map(([key, stat]) => {
    const [, subcategory] = key.split("::");
    const accuracy = stat.maxPossible > 0 ? Math.round(stat.earned / stat.maxPossible * 100) : 0;
    return { category: stat.category, subcategory, accuracy };
  }).filter((t) => t.accuracy < 70).sort((a, b) => a.accuracy - b.accuracy).slice(0, 6);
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
    weakTopics
  };
}
function calculateVoucherDiscount(basePrice, voucher) {
  if (basePrice < voucher.minTransaction) {
    return { discountAmount: 0, finalPrice: basePrice };
  }
  if (voucher.type === "free_package") {
    return { discountAmount: basePrice, finalPrice: 0 };
  }
  if (voucher.type === "percentage") {
    const pct = Math.min(100, Math.max(0, voucher.value));
    const discountAmount2 = Math.round(basePrice * pct / 100);
    return { discountAmount: discountAmount2, finalPrice: Math.max(0, basePrice - discountAmount2) };
  }
  const discountAmount = Math.min(basePrice, Math.max(0, voucher.value));
  return { discountAmount, finalPrice: Math.max(0, basePrice - discountAmount) };
}

// src/data/seedData.ts
var DEFAULT_PACKAGES = [
  {
    id: "pkg_gratis",
    title: "Paket Gratis",
    subtitle: "SIMULASI AWAL",
    description: "Kenali alur ujian CAT SKD 110 soal dengan nilai otomatis dan timer real-time.",
    examCountLabel: "1",
    normalPrice: 0,
    promoPrice: 0,
    tryOutIds: ["exam_gratis_1"],
    bonusList: [
      "1 Try Out SKD (110 Soal Lengkap)",
      "Simulasi antarmuka CAT CPNS",
      "Timer real-time 100 menit",
      "Nilai otomatis TWK, TIU, TKP",
      "Maksimal 3x pengerjaan"
    ],
    maxAttempts: 3,
    validityDays: null,
    isLifetime: true,
    isActive: true,
    isFeatured: false,
    promoLabel: "Gratis",
    badgeText: "HOTS \xB7 SKD",
    orderIndex: 1
  },
  {
    id: "pkg_fr_satuan",
    title: "Paket FR Satuan",
    subtitle: "HOTS \xB7 FR 2026",
    description: "Try out eksklusif berbasis rekonstruksi Field Report dengan pembahasan mendalam.",
    examCountLabel: "1",
    normalPrice: 15e3,
    promoPrice: 1e4,
    tryOutIds: ["exam_fr_1"],
    bonusList: [
      "1 Try Out Eksklusif berbasis FR",
      "Akses selamanya tanpa langganan",
      "Pengerjaan tanpa batas",
      "Pembahasan lengkap & tips cepat",
      "Ranking peserta & statistik nilai"
    ],
    maxAttempts: 0,
    validityDays: null,
    isLifetime: true,
    isActive: true,
    isFeatured: false,
    promoLabel: "Hemat Rp5.000",
    badgeText: "HOTS \xB7 FR 2026",
    orderIndex: 2
  },
  {
    id: "pkg_fr_bundling",
    title: "Paket FR Bundling",
    subtitle: "HOTS \xB7 FR 2026",
    description: "Tiga paket simulasi SKD FR berjenjang plus bonus drilling soal per subtopik.",
    examCountLabel: "3",
    normalPrice: 3e4,
    promoPrice: 25e3,
    tryOutIds: ["exam_fr_1", "exam_fr_2", "exam_fr_3"],
    bonusList: [
      "3 Try Out Eksklusif berbasis FR",
      "Akses selamanya tanpa langganan",
      "Pengerjaan tanpa batas",
      "Pembahasan lengkap & tips cepat",
      "Bonus drilling soal per subtopik",
      "Statistik kemampuan TWK/TIU/TKP"
    ],
    maxAttempts: 0,
    validityDays: null,
    isLifetime: true,
    isActive: true,
    isFeatured: false,
    promoLabel: "Cuma Rp8.333 / TO",
    badgeText: "HOTS \xB7 FR 2026",
    orderIndex: 3
  },
  {
    id: "pkg_fr_premium",
    title: "Paket FR Premium",
    subtitle: "HOTS \xB7 FR 2026",
    description: "Persiapan intensif terlengkap berisi 6 paket Try Out FR, drilling soal, dan ranking nasional.",
    examCountLabel: "6",
    normalPrice: 6e4,
    promoPrice: 45e3,
    tryOutIds: ["exam_fr_1", "exam_fr_2", "exam_fr_3", "exam_fr_4", "exam_fr_5", "exam_fr_6"],
    bonusList: [
      "6 Try Out Eksklusif berbasis FR",
      "Akses selamanya tanpa langganan",
      "Pengerjaan tanpa batas",
      "Pembahasan lengkap & referensi resmi",
      "Bonus drilling soal per topik",
      "Ranking nasional & grafik perkembangan"
    ],
    maxAttempts: 0,
    validityDays: null,
    isLifetime: true,
    isActive: true,
    isFeatured: true,
    promoLabel: "Cuma Rp7.500 / TO",
    badgeText: "Paling hemat",
    orderIndex: 4
  }
];
var DEFAULT_VOUCHERS = [
  {
    id: "v_pejuangasn",
    code: "PEJUANGASN",
    type: "percentage",
    value: 10,
    validUntil: "2026-12-31",
    maxQuota: 500,
    usedCount: 0,
    maxPerUser: 1,
    applicablePackageIds: ["pkg_fr_satuan", "pkg_fr_bundling", "pkg_fr_premium"],
    minTransaction: 1e4,
    isActive: true
  }
];
var CORE_TWK_SEEDS = [
  {
    id: "twk_001",
    category: "TWK",
    subcategory: "Pilar Negara",
    prompt: "Lembaga negara yang berwenang menguji undang-undang terhadap Undang-Undang Dasar Negara Republik Indonesia Tahun 1945 adalah ...",
    options: [
      "Mahkamah Agung",
      "Mahkamah Konstitusi",
      "Komisi Yudisial",
      "Majelis Permusyawaratan Rakyat",
      "Dewan Perwakilan Rakyat"
    ],
    correct: "B",
    explanation: "Berdasarkan Pasal 24C ayat (1) UUD NRI Tahun 1945, Mahkamah Konstitusi berwenang mengadili pada tingkat pertama dan terakhir yang putusannya bersifat final untuk menguji undang-undang terhadap Undang-Undang Dasar.",
    tip: "Ingat: UU terhadap UUD = MK (Konstitusi), Peraturan di bawah UU terhadap UU = MA.",
    reference: "UUD NRI Tahun 1945 Pasal 24C ayat (1)",
    difficulty: "Mudah",
    tags: ["Reguler", "Pilar Negara"]
  },
  {
    id: "twk_002",
    category: "TWK",
    subcategory: "Integritas",
    prompt: "Seorang pejabat pengadaan barang menolak pemberian parsel hari raya bernilai besar dari rekanan proyek yang sedang mengikuti tender di instansinya. Sikap pejabat tersebut mencerminkan nilai integritas terutama pada aspek ...",
    options: [
      "Kerja keras dan kemandirian dalam bertugas",
      "Kepedulian terhadap sesama aparatur sipil",
      "Keberanian menolak gratifikasi dan menjaga netralitas",
      "Kesederhanaan gaya hidup di luar jam kerja",
      "Ketaatan terhadap prosedur pengarsipan surat"
    ],
    correct: "C",
    explanation: "Penolakan gratifikasi dari pihak yang memiliki benturan kepentingan (rekanan tender) adalah wujud nyata integritas antikorupsi dalam menjaga objektivitas dan keadilan pelayanan publik.",
    tip: "Cari kata kunci konflik kepentingan / gratifikasi -> nilai anti-korupsi: jujur, berani, adil.",
    reference: "UU No. 31 Tahun 1999 jo. UU No. 20 Tahun 2001 Pasal 12B",
    difficulty: "Mudah",
    tags: ["HOTS", "Field Report"]
  },
  {
    id: "twk_003",
    category: "TWK",
    subcategory: "Nasionalisme",
    prompt: "Semangat Sumpah Pemuda 28 Oktober 1928 menandai transformasi perjuangan bangsa Indonesia dari perjuangan yang bersifat kedaerahan menjadi perjuangan yang bersifat ...",
    options: [
      "Diplomatik terbatas di parlemen kolonial",
      "Nasional dan terintegrasi lintas suku serta daerah",
      "Militeristik secara serentak di seluruh kota besar",
      "Ekonomi kerakyatan berbasis koperasi desa",
      "Kebudayaan daerah yang berdiri sendiri-sendiri"
    ],
    correct: "B",
    explanation: "Sumpah Pemuda menyatukan berbagai organisasi pemuda kedaerahan (Jong Java, Jong Sumatranen Bond, Jong Celebes, dll.) ke dalam satu identitas nasional: satu tanah air, satu bangsa, dan menjunjung bahasa persatuan bahasa Indonesia.",
    tip: "Fokus pada pergeseran dari kedaerahan menuju persatuan nasional.",
    reference: "Sejarah Pergerakan Nasional Indonesia (Kongres Pemuda II)",
    difficulty: "Mudah",
    tags: ["Reguler"]
  },
  {
    id: "twk_004",
    category: "TWK",
    subcategory: "Bela Negara",
    prompt: "Menurut UU No. 23 Tahun 2019 tentang Pengelolaan Sumber Daya Nasional untuk Pertahanan Negara, keikutsertaan warga negara dalam usaha bela negara melalui pengabdian sesuai profesi dapat diwujudkan oleh seorang ASN bidang kesehatan dengan cara ...",
    options: [
      "Mengikuti pelatihan wajib militer penuh waktu sepanjang tahun",
      "Menjadi tenaga relawan medis terdepan saat terjadi bencana atau wabah nasional",
      "Menyusun peraturan daerah tentang pertahanan sipil wilayah perbatasan",
      "Membeli perlengkapan keamanan mandiri untuk lingkungan tempat tinggal",
      "Menghentikan layanan reguler demi fokus pada kampanye media sosial"
    ],
    correct: "B",
    explanation: "Pasal 9 ayat (2) UU Pertahanan Negara dan UU PSDN menyebutkan pengabdian sesuai profesi adalah salah satu bentuk bela negara, misalnya tenaga medis yang bertugas menangani krisis kesehatan dan bencana nasional.",
    tip: "Bela negara sesuai profesi = kontribusi nyata keahlian profesi untuk kepentingan bangsa.",
    reference: "UU No. 3 Tahun 2002 & UU No. 23 Tahun 2019",
    difficulty: "Sedang",
    tags: ["HOTS", "Field Report"]
  },
  {
    id: "twk_005",
    category: "TWK",
    subcategory: "Bahasa Indonesia",
    prompt: "Manakah penulisan kalimat berikut yang paling tepat sesuai dengan Ejaan Bahasa Indonesia yang Disempurnakan (EYD V)?",
    options: [
      "Para peserta seleksi diwajibkan membawa fotocopy ijazah yang telah di legalisir.",
      "Di samping itu, panitia juga menyediakan fasilitas ruang laktasi bagi peserta.",
      "Kualitas sistim pelayanan publik harus di tingkatkan secara berkelanjutan.",
      "Aktifitas perekonomian di kawasan perkantoran mulai berjalan efektip.",
      "Semua pegawai negeri harus mengutamakan kepentingan umum daripada kepentingan pribadi."
    ],
    correct: "B",
    explanation: 'Penulisan "Di samping itu," menggunakan preposisi "di" yang dipisah karena menunjukkan posisi/keterangan, diikuti koma setelah ungkapan penghubung antarkalimat, serta seluruh kata baku ("fasilitas", "laktasi") ditulis tepat. Opsi lain mengandung kesalahan baku: fotocopy->fotokopi, di legalisir->dilegalisasi, sistim->sistem, di tingkatkan->ditingkatkan, aktifitas->aktivitas, efektip->efektif, dan E mengandung kata tidak hemat/keliru konteks formal dibanding B (pada E kurang tepat karena "pegawai negeri" kini ASN, serta di B ejaan 100% sesuai EYD V).',
    tip: "Periksa kata serapan baku (aktivitas, sistem, efektif, fotokopi) dan imbuhan di- (dipisah untuk tempat, digabung untuk kata kerja pasif).",
    reference: "EYD Edisi V (Badan Bahasa Kemendikbudristek)",
    difficulty: "Sedang",
    tags: ["Field Report", "Bahasa Indonesia"]
  },
  {
    id: "twk_006",
    category: "TWK",
    subcategory: "Pilar Negara",
    prompt: "Dalam tata urutan peraturan perundang-undangan menurut UU No. 12 Tahun 2011 sebagaimana diubah dengan UU No. 13 Tahun 2022, kedudukan Peraturan Pemerintah Pengganti Undang-Undang (Perppu) adalah ...",
    options: [
      "Lebih tinggi dari Undang-Undang Dasar 1945",
      "Setara dengan Undang-Undang",
      "Berada di bawah Peraturan Pemerintah",
      "Setara dengan Peraturan Presiden",
      "Berada di bawah Peraturan Daerah Provinsi"
    ],
    correct: "B",
    explanation: "Pasal 7 ayat (1) UU No. 12 Tahun 2011 menempatkan Undang-Undang dan Peraturan Pemerintah Pengganti Undang-Undang (Perppu) pada posisi hierarki yang setara, di bawah UUD 1945 dan Ketetapan MPR.",
    tip: "Urutan hierarki: UUD 1945 -> Tap MPR -> UU/Perppu -> PP -> Perpres -> Perda Provinsi -> Perda Kab/Kota.",
    reference: "UU No. 12 Tahun 2011 Pasal 7 ayat (1)",
    difficulty: "Mudah",
    tags: ["Reguler", "Pilar Negara"]
  }
];
var CORE_TIU_SEEDS = [
  {
    id: "tiu_001",
    category: "TIU",
    subcategory: "Analogi",
    prompt: "DOKTER : STETOSKOP = ... : ...",
    options: [
      "Guru : Kurikulum",
      "Pelukis : Kuas",
      "Hakim : Terdakwa",
      "Penulis : Penerbit",
      "Petani : Panen"
    ],
    correct: "B",
    explanation: 'Hubungan analoginya adalah "Profesi : Alat kerja utama yang digunakan langsung". Dokter menggunakan stetoskop untuk bekerja, sebagaimana pelukis menggunakan kuas untuk melukis.',
    tip: "Buat kalimat penghubung yang spesifik antara dua kata pertama lalu terapkan pola yang sama.",
    reference: "Materi Penalaran Verbal TIU",
    difficulty: "Mudah",
    tags: ["Reguler", "Analogi"]
  },
  {
    id: "tiu_002",
    category: "TIU",
    subcategory: "Silogisme",
    prompt: "Semua ASN wajib mematuhi kode etik profesi. Sebagian peserta pelatihan hari ini adalah ASN. Kesimpulan yang paling tepat adalah ...",
    options: [
      "Semua peserta pelatihan hari ini wajib mematuhi kode etik profesi.",
      "Sebagian peserta pelatihan hari ini wajib mematuhi kode etik profesi.",
      "Semua yang mematuhi kode etik profesi adalah peserta pelatihan hari ini.",
      "Tidak ada peserta pelatihan hari ini yang merupakan ASN.",
      "Sebagian ASN tidak wajib mematuhi kode etik profesi."
    ],
    correct: "B",
    explanation: "Premis mayor: Semua A adalah B. Premis minor: Sebagian C adalah A. Dengan silogisme kategoris, kesimpulan sahnya adalah Sebagian C adalah B (Sebagian peserta pelatihan hari ini wajib mematuhi kode etik profesi).",
    tip: 'Semua + Sebagian -> Kesimpulan pasti diawali "Sebagian" atau "Ada".',
    reference: "Logika Deduktif / Silogisme SKD TIU",
    difficulty: "Mudah",
    tags: ["Reguler", "Silogisme"]
  },
  {
    id: "tiu_003",
    category: "TIU",
    subcategory: "Deret Angka",
    prompt: "Perhatikan pola deret angka berikut: 4, 7, 12, 19, 28, 39, ... Angka berikutnya yang tepat adalah ...",
    options: ["48", "50", "52", "54", "56"],
    correct: "C",
    formulaText: "Selisih antar suku: +3, +5, +7, +9, +11, +13",
    explanation: "Selisih antar suku berturut-turut adalah bilangan ganjil berurutan: +3 (4\u21927), +5 (7\u219212), +7 (12\u219219), +9 (19\u219228), +11 (28\u219239). Maka suku berikutnya adalah 39 + 13 = 52.",
    tip: "Selalu cek selisih tingkat pertama dan kedua terlebih dahulu pada deret naik bertahap.",
    reference: "Kemampuan Numerik - Deret Aritmetika Bertingkat",
    difficulty: "Mudah",
    tags: ["Reguler", "Deret Angka"]
  },
  {
    id: "tiu_004",
    category: "TIU",
    subcategory: "Perbandingan",
    prompt: "Sebuah proyek digitalisasi arsip dapat diselesaikan oleh 12 pegawai dalam waktu 20 hari. Jika proyek tersebut harus selesai dalam 15 hari, berapa tambahan pegawai yang diperlukan dengan asumsi kecepatan kerja sama?",
    options: ["3 orang", "4 orang", "5 orang", "6 orang", "8 orang"],
    correct: "B",
    formulaText: "12 \xD7 20 = N \xD7 15 \u21D2 N = 240 / 15 = 16",
    explanation: "Ini adalah perbandingan berbalik nilai. Total beban kerja = 12 \xD7 20 = 240 orang-hari. Untuk selesai dalam 15 hari dibutuhkan 240 / 15 = 16 orang. Karena sudah ada 12 orang, tambahan pegawai yang diperlukan adalah 16 - 12 = 4 orang.",
    tip: 'Hati-hati pada pertanyaan "berapa tambahan" vs "berapa total pekerja".',
    reference: "Kemampuan Numerik - Perbandingan Berbalik Nilai",
    difficulty: "Sedang",
    tags: ["HOTS", "Field Report"]
  },
  {
    id: "tiu_005",
    category: "TIU",
    subcategory: "Kemampuan Numerik",
    prompt: "Jika x = 1/3 dari 150 dan y = 40% dari 120, maka pernyataan yang tepat mengenai hubungan x dan y adalah ...",
    options: ["x > y", "x < y", "x = y", "x = 2y", "Hubungan x dan y tidak dapat ditentukan"],
    correct: "A",
    formulaText: "x = 50, y = 48",
    explanation: "Nilai x = (1/3) \xD7 150 = 50. Nilai y = (40/100) \xD7 120 = 48. Karena 50 > 48, maka x > y.",
    tip: "Hitung nilai masing-masing secara cepat dengan penyederhanaan pecahan.",
    reference: "Perbandingan Kuantitatif TIU",
    difficulty: "Mudah",
    tags: ["Reguler"]
  },
  {
    id: "tiu_006",
    category: "TIU",
    subcategory: "Kemampuan Figural",
    prompt: "Sebuah bangun kubus transparan memiliki titik hitam di sisi depan, garis silang di sisi atas, dan lingkaran di sisi kanan. Jika kubus tersebut diputar 90 derajat ke kanan terhadap sumbu vertikal (tampak atas), posisi titik hitam berpindah ke sisi ...",
    options: ["Depan", "Belakang", "Kanan", "Kiri", "Bawah"],
    correct: "C",
    explanation: "Putaran 90 derajat ke kanan terhadap sumbu vertikal (searah berlawanan jarum jam jika dilihat dari atas ke depan->kanan) menggeser sisi depan menuju posisi sisi kanan.",
    tip: "Bayangkan rotasi horizontal searah kiri/kanan seperti memutar kotak di atas meja tanpa membalik atas-bawahnya.",
    reference: "Penalaran Spasial & Figural TIU",
    difficulty: "Sedang",
    tags: ["HOTS", "Kemampuan Figural"]
  }
];
var CORE_TKP_SEEDS = [
  {
    id: "tkp_001",
    category: "TKP",
    subcategory: "Pelayanan Publik",
    prompt: "Saat bertugas di loket pelayanan terpadu, seorang warga lanjut usia tampak kebingungan mengisi formulir digital karena tidak terbiasa menggunakan layar sentuh, sementara antrean di belakangnya cukup panjang. Tindakan paling tepat yang Anda lakukan adalah ...",
    options: [
      "Memintanya keluar dari antrean terlebih dahulu untuk mempelajari panduan di papan pengumuman.",
      "Menyuruhnya pulang dan kembali bersama anggota keluarga yang lebih muda.",
      "Membantunya mengisi data dengan ramah dan cepat sembari mengarahkan ke jalur layanan prioritas.",
      "Tetap melayani dengan nada tegas agar antrean lain tidak merasa dirugikan.",
      "Meminta petugas keamanan saja yang mengisinya tanpa memberikan penjelasan kepada warga tersebut."
    ],
    correct: "C",
    weights: [2, 1, 5, 3, 4],
    explanation: "Pelayanan publik yang prima mengedepankan empati, aksesibilitas bagi kelompok rentan (lansia), serta ketertiban antrean melalui jalur prioritas.",
    tip: "Pilih solusi yang membantu warga secara tuntas, ramah, namun tetap menjaga ketertiban layanan.",
    reference: "UU No. 25 Tahun 2009 tentang Pelayanan Publik",
    difficulty: "Mudah",
    tags: ["HOTS", "Pelayanan Publik"]
  },
  {
    id: "tkp_002",
    category: "TKP",
    subcategory: "Profesionalisme",
    prompt: "Anda mendapat tugas mendadak dari pimpinan untuk menyusun laporan evaluasi anggaran yang harus selesai sore ini, padahal Anda juga memiliki agenda kunjungan lapangan rutin. Sikap Anda adalah ...",
    options: [
      "Menolak tugas laporan karena kunjungan lapangan sudah dijadwalkan sejak minggu lalu.",
      "Mengerjakan laporan secara asal agar cepat selesai sebelum berangkat ke lapangan.",
      "Memprioritaskan penyelesaian laporan mendadak dengan kualitas baik dan berkoordinasi dengan rekan tim untuk penjadwalan ulang kunjungan lapangan.",
      "Meminta rekan kerja lain mengerjakan seluruh laporan tanpa izin pimpinan.",
      "Menunda kedua pekerjaan hingga keesokan hari agar tidak terburu-buru."
    ],
    correct: "C",
    weights: [1, 2, 5, 3, 1],
    explanation: "Profesionalisme ASN menuntut tanggung jawab terhadap prioritas strategis pimpinan tanpa mengabaikan koordinasi pekerjaan lain secara akuntabel.",
    tip: "Utamakan tanggung jawab, komunikasi/koordinasi resmi, dan kualitas hasil kerja.",
    reference: "Core Values ASN BerAKHLAK - Akuntabel & Kompeten",
    difficulty: "Sedang",
    tags: ["Field Report", "Profesionalisme"]
  },
  {
    id: "tkp_003",
    category: "TKP",
    subcategory: "Teknologi Informasi dan Komunikasi",
    prompt: "Instansi Anda baru saja meluncurkan sistem persuratan elektronik baru, namun beberapa pegawai senior di unit kerja Anda masih enggan menggunakannya dan tetap memakai surat kertas. Tindakan Anda adalah ...",
    options: [
      "Membiarkan mereka karena setiap pegawai memiliki gaya kerja masing-masing.",
      "Melaporkan mereka secara langsung kepada kepala instansi agar diberi sanksi.",
      "Mengajak berdiskusi, mendampingi secara sabar cara penggunaan sistem baru, dan menunjukkan efisiensi kerjanya.",
      "Mengerjakan seluruh penginputan surat mereka secara diam-diam setiap hari.",
      "Mengusulkan agar sistem digital ditunda sampai seluruh pegawai pensiun."
    ],
    correct: "C",
    weights: [2, 3, 5, 4, 1],
    explanation: "Aspek TIK dan Adaptif menuntut kemampuan mengadopsi teknologi baru sekaligus mengajak dan membantu rekan kerja beradaptasi secara kolaboratif.",
    tip: "Untuk soal adopsi TIK di kantor, pilih aksi yang proaktif menggunakan teknologi dan membimbing rekan kerja.",
    reference: "Core Values ASN BerAKHLAK - Adaptif & Kolaboratif",
    difficulty: "Mudah",
    tags: ["Reguler", "TIK"]
  },
  {
    id: "tkp_004",
    category: "TKP",
    subcategory: "Anti Radikalisme",
    prompt: "Di grup percakapan resmi kantor, seorang rekan menyebarkan artikel yang menyudutkan kelompok agama tertentu dan mengajak memboikot layanan bagi kelompok tersebut. Sikap Anda adalah ...",
    options: [
      "Diam saja agar tidak memicu perdebatan di grup kantor.",
      "Ikut membagikan artikel tersebut ke grup lain untuk menanyakan kebenarannya.",
      "Menolak narasi diskriminatif tersebut secara santun, mengingatkan prinsip netralitas ASN, dan melaporkan ke atasan/admin grup sesuai prosedur.",
      "Keluar dari grup kerja tanpa memberikan komentar apa pun.",
      "Membalas dengan komentar emosional agar rekan tersebut merasa malu."
    ],
    correct: "C",
    weights: [2, 1, 5, 3, 2],
    explanation: "ASN wajib menjadi perekat pemersatu bangsa, menolak segala bentuk intoleransi, diskriminasi layanan, dan ujaran kebencian secara tegas namun beretika.",
    tip: "Pilih sikap tegas menolak intoleransi/radikalisme dengan cara santun, edukatif, dan sesuai jalur resmi.",
    reference: "UU ASN & Surat Edaran Penanganan Konten Intoleransi ASN",
    difficulty: "Sedang",
    tags: ["HOTS", "Field Report", "Anti Radikalisme"]
  },
  {
    id: "tkp_005",
    category: "TKP",
    subcategory: "Jejaring Kerja",
    prompt: "Unit kerja Anda harus berkolaborasi dengan dua dinas lain untuk menyelenggarakan program layanan terpadu daerah, namun terjadi perbedaan pendapat mengenai pembagian anggaran dan jadwal. Langkah terbaik Anda adalah ...",
    options: [
      "Memutuskan sepihak berdasarkan kepentingan dinas Anda saja.",
      "Menarik diri dari kerja sama tersebut sampai dinas lain mengalah.",
      "Menginisiasi rapat koordinasi lintas unit untuk menyelaraskan tujuan bersama dan menyepakati pembagian peran yang adil.",
      "Menunggu instruksi kepala daerah tanpa melakukan komunikasi awal.",
      "Menyerahkan seluruh beban acara kepada dinas yang memiliki anggaran terbesar."
    ],
    correct: "C",
    weights: [2, 1, 5, 3, 2],
    explanation: "Jejaring kerja efektif dibangun melalui komunikasi terbuka, koordinasi lintas sektor, dan kesepakatan berbasis tujuan bersama.",
    tip: "Cari pilihan yang mengedepankan musyawarah, koordinasi, dan sinergi lintas instansi.",
    reference: "Core Values ASN BerAKHLAK - Kolaboratif",
    difficulty: "Mudah",
    tags: ["Reguler", "Jejaring Kerja"]
  },
  {
    id: "tkp_006",
    category: "TKP",
    subcategory: "Sosial Budaya",
    prompt: "Anda ditempatkan bertugas di daerah terpencil dengan adat istiadat dan bahasa daerah yang sangat berbeda dari daerah asal Anda. Agar dapat menjalankan tugas pelayanan masyarakat secara optimal, hal pertama yang Anda lakukan adalah ...",
    options: [
      "Meminta masyarakat setempat selalu menggunakan bahasa formal kantor saja.",
      "Menjaga jarak dari kegiatan warga agar tetap terlihat berwibawa sebagai pejabat.",
      "Mempelajari adat istiadat setempat, menghormati kearifan lokal, dan menjalin komunikasi hangat dengan tokoh masyarakat.",
      "Mengajukan mutasi secepatnya ke kota asal karena sulit beradaptasi.",
      "Menyamakan seluruh pendekatan kerja seperti di kota besar tanpa penyesuaian."
    ],
    correct: "C",
    weights: [2, 1, 5, 1, 3],
    explanation: "Kompetensi sosial budaya ASN tercermin dari kepekaan terhadap keberagaman, penghormatan pada kearifan lokal, dan kemampuan membangun kepercayaan masyarakat.",
    tip: "Hargai kearifan lokal, terbuka belajar budaya setempat, dan bangun komunikasi inklusif.",
    reference: "PermenPAN-RB Kompetensi Sosial Kultural ASN",
    difficulty: "Mudah",
    tags: ["Reguler", "Sosial Budaya"]
  }
];
var EXTRA_TWK_BANK = [
  {
    subcategory: "Nasionalisme",
    prompt: "Prinsip Bhinneka Tunggal Ika yang tercantum dalam lambang negara Garuda Pancasila mengajarkan bahwa dalam kehidupan berbangsa dan bernegara, keberagaman suku, budaya, dan bahasa daerah harus dipandang sebagai ...",
    options: [
      "Sumber konflik yang harus diseragamkan menjadi satu budaya tunggal",
      "Kekayaan dan kekuatan pemersatu dalam bingkai Negara Kesatuan Republik Indonesia",
      "Alasan untuk membatasi interaksi antarwilayah provinsi",
      "Faktor penghambat percepatan pembangunan ekonomi nasional",
      "Urusan pribadi masing-masing daerah tanpa kaitannya dengan negara"
    ],
    correct: "B",
    explanation: "Bhinneka Tunggal Ika menegaskan bahwa walaupun berbeda-beda, bangsa Indonesia tetap satu kesatuan yang saling menguatkan.",
    tip: "Kata kunci Bhinneka Tunggal Ika: keberagaman sebagai kekuatan persatuan.",
    reference: "UUD NRI 1945 Pasal 36A & Kitab Sutasoma",
    difficulty: "Mudah",
    tags: ["Reguler", "Nasionalisme"]
  },
  {
    subcategory: "Pilar Negara",
    prompt: "Berdasarkan UUD NRI Tahun 1945 Pasal 1 ayat (3), Negara Indonesia adalah negara hukum. Konsekuensi utama dari prinsip negara hukum dalam penyelenggaraan pemerintahan adalah ...",
    options: [
      "Kekuasaan eksekutif tidak dapat dikontrol oleh lembaga peradilan",
      "Setiap tindakan aparatur negara harus berlandaskan hukum yang berlaku dan menjamin keadilan",
      "Peraturan kepala daerah dapat mengesampingkan undang-undang nasional",
      "Kebijakan pejabat publik tidak perlu melalui mekanisme pertanggungjawaban hukum",
      "Hak asasi warga negara hanya berlaku apabila menguntungkan pemerintah"
    ],
    correct: "B",
    explanation: "Negara hukum (rechtsstaat / rule of law) mensyaratkan supremasi hukum, persamaan di hadapan hukum, dan pembatasan kekuasaan melalui aturan perundang-undangan.",
    tip: "Negara hukum = supremasi hukum + equality before the law.",
    reference: "UUD NRI Tahun 1945 Pasal 1 ayat (3)",
    difficulty: "Mudah",
    tags: ["Reguler", "Pilar Negara"]
  },
  {
    subcategory: "Integritas",
    prompt: "Ketika menemukan kesalahan input data laporan kinerja tim sebelum dikirim ke pimpinan, tindakan paling berintegritas yang dilakukan seorang analis data adalah ...",
    options: [
      "Membiarkannya karena atasan jarang memeriksa detail angka lampiran",
      "Menghapus bagian data yang bermasalah tanpa memberitahu anggota tim",
      "Segera memperbaiki data dengan sumber terverifikasi dan melaporkan koreksi secara transparan",
      "Menyalahkan staf penginput awal di hadapan peserta rapat",
      "Menunda pengiriman laporan tanpa memberi keterangan kepada pimpinan"
    ],
    correct: "C",
    explanation: "Integritas berarti keselarasan antara kejujuran, akurasi, dan tanggung jawab terhadap kebenaran data kerja meskipun ada risiko koreksi.",
    tip: "Pilih kejujuran + perbaikan proaktif + transparansi.",
    reference: "Nilai Dasar Integritas KPK & ASN BerAKHLAK",
    difficulty: "Sedang",
    tags: ["HOTS", "Integritas"]
  },
  {
    subcategory: "Bela Negara",
    prompt: "Menangkal penyebaran berita bohong (hoaks) yang berpotensi memecah belah persatuan bangsa dengan cara memeriksa fakta sebelum membagikan informasi merupakan implementasi nilai bela negara berupa ...",
    options: [
      "Cinta tanah air dan kesadaran berbangsa serta bernegara di ruang digital",
      "Ketidakpedulian terhadap dinamika informasi publik",
      "Pembatasan total kebebasan berpendapat warga negara",
      "Pengalihan tanggung jawab verifikasi informasi sepenuhnya kepada media asing",
      "Dominasi informasi satu arah tanpa ruang dialog masyarakat"
    ],
    correct: "A",
    explanation: "Literasi digital dan kehati-hatian terhadap disinformasi menjaga stabilitas sosial dan keutuhan bangsa sebagai bagian dari bela negara non-fisik.",
    tip: "Bela negara era digital mencakup saring sebelum sharing untuk menjaga persatuan.",
    reference: "Pedoman Bela Negara Kemhan RI",
    difficulty: "Sedang",
    tags: ["Field Report", "Bela Negara"]
  },
  {
    subcategory: "Bahasa Indonesia",
    prompt: "Penulisan judul karangan ilmiah yang paling tepat sesuai kaidah EYD Edisi V adalah ...",
    options: [
      "Strategi Peningkatan Kualitas Pelayanan Publik Di Era Digitalisasi Pemerintah",
      "Strategi Peningkatan Kualitas Pelayanan Publik di Era Digitalisasi Pemerintah",
      "Strategi peningkatan kualitas pelayanan publik di era digitalisasi pemerintah",
      "Strategi Peningkatan Kualitas Pelayanan Publik Di era Digitalisasi Pemerintah",
      "Strategi Peningkatan Kualitas Pelayanan publik di Era Digitalisasi Pemerintah"
    ],
    correct: "B",
    explanation: 'Dalam penulisan judul karangan, huruf kapital dipakai pada huruf pertama setiap kata, kecuali kata tugas (seperti "di", "ke", "dari", "dan", "yang", "untuk") yang tidak terletak pada posisi awal.',
    tip: "Kata depan/hubung di tengah judul (di, ke, dari, dan, pada) ditulis huruf kecil.",
    reference: "EYD Edisi V - Pemakaian Huruf Kapital",
    difficulty: "Mudah",
    tags: ["Reguler", "Bahasa Indonesia"]
  },
  {
    subcategory: "Pilar Negara",
    prompt: 'Sila kedua Pancasila, "Kemanusiaan yang adil dan beradab", mengandung makna bahwa setiap penyelenggara negara wajib ...',
    options: [
      "Mengutamakan kelompok mayoritas dalam setiap alokasi anggaran publik",
      "Menghormati harkat dan martabat manusia serta menjunjung tinggi hak asasi tanpa diskriminasi",
      "Menyerahkan seluruh urusan sosial kepada lembaga swasta internasional",
      "Membatasi kebebasan warga dalam menyampaikan aspirasi secara tertib",
      "Memprioritaskan kepentingan pribadi di atas kepentingan masyarakat"
    ],
    correct: "B",
    explanation: "Sila kedua menegaskan pengakuan persamaan derajat, persamaan hak dan kewajiban asasi setiap manusia, serta perlakuan adil dan beradab.",
    tip: "Sila 2 fokus pada martabat manusia, HAM, empati, dan keadilan antarmanusia.",
    reference: "Pembukaan UUD 1945 & Nilai Pancasila",
    difficulty: "Mudah",
    tags: ["Reguler", "Pilar Negara"]
  },
  {
    subcategory: "Nasionalisme",
    prompt: "Tujuan utama dicetuskannya Deklarasi Djuanda pada 13 Desember 1957 bagi kedaulatan Negara Kesatuan Republik Indonesia adalah ...",
    options: [
      "Membatasi pelayaran kapal nelayan tradisional antar-pulau",
      "Menyatukan wilayah daratan dan laut Nusantara sebagai satu kesatuan wilayah negara kepulauan",
      "Menyerahkan pengelolaan selat strategis kepada negara tetangga",
      "Mengurangi luas zona ekonomi eksklusif Indonesia menjadi 3 mil laut",
      "Memisahkan wilayah Indonesia bagian timur dari hukum maritim nasional"
    ],
    correct: "B",
    explanation: "Deklarasi Djuanda menyatakan bahwa laut di antara pulau-pulau Indonesia bukan lagi laut bebas pemisah, melainkan bagian tak terpisahkan dari wilayah kedaulatan NKRI (Wawasan Nusantara).",
    tip: "Deklarasi Djuanda 1957 = Konsep Negara Kepulauan (laut penghubung, bukan pemisah).",
    reference: "Deklarasi Djuanda 1957 & UNCLOS 1982",
    difficulty: "Sedang",
    tags: ["Field Report", "Nasionalisme"]
  },
  {
    subcategory: "Integritas",
    prompt: "Seorang pegawai mengetahui bahwa saudaranya melamar posisi staf kontrak di unit kerja tempat ia menjadi panitia penilai wawancara. Langkah yang mencerminkan integritas adalah ...",
    options: [
      "Tetap menilai dengan memberikan skor maksimal agar saudaranya terbantu",
      "Mengundurkan diri dari tim penilai untuk pelamar tersebut dan melaporkan potensi konflik kepentingan",
      "Meminta panitia lain merahasiakan hubungan keluarga tersebut",
      "Memberikan bocoran pertanyaan wawancara sebelum tes dimulai",
      "Mengurangi nilai pelamar lain secara tidak objektif"
    ],
    correct: "B",
    explanation: "Deklarasi benturan kepentingan (conflict of interest) dan pengunduran diri dari proses penilaian menjamin seleksi berjalan objektif, adil, dan bebas nepotisme.",
    tip: "Benturan kepentingan wajib dideklarasikan dan penilai harus menarik diri.",
    reference: "UU No. 28 Tahun 1999 & Kode Etik ASN",
    difficulty: "Sedang",
    tags: ["HOTS", "Integritas"]
  },
  {
    subcategory: "Bahasa Indonesia",
    prompt: "Kalimat berikut yang efektif dan tidak mengandung pemborosan kata (pleonasme) adalah ...",
    options: [
      "Para hadirin sekalian dimohon untuk segera berdiri.",
      "Rapat koordinasi tersebut membahas mengenai anggaran tahun depan.",
      "Seluruh peserta diharap memasuki ruang ujian sebelum pukul 08.00 WIB.",
      "Agar supaya target tercapai, tim bekerja lebih terstruktur.",
      "Banyak faktor-faktor eksternal yang memengaruhi hasil evaluasi."
    ],
    correct: "C",
    explanation: 'Opsi A boros ("para" + "hadirin" + "sekalian"), B salah preposisi ("membahas mengenai"), D boros ("agar" + "supaya"), E boros ("banyak" + "faktor-faktor"). Opsi C ringkas, baku, dan efektif.',
    tip: "Hindari bentuk ganda seperti para hadirin, banyak faktor-faktor, agar supaya, demi untuk.",
    reference: "Pedoman Kalimat Efektif Bahasa Indonesia",
    difficulty: "Mudah",
    tags: ["Reguler", "Bahasa Indonesia"]
  },
  {
    subcategory: "Bela Negara",
    prompt: "Membeli dan menggunakan produk usaha mikro, kecil, dan menengah (UMKM) dalam negeri secara konsisten merupakan kontribusi bela negara pada bidang ...",
    options: [
      "Pertahanan militer konvensional",
      "Kemandirian dan ketahanan ekonomi nasional",
      "Diplomasi perbatasan luar negeri",
      "Sistem keamanan siber pertahanan udara",
      "Penegakan hukum pidana khusus"
    ],
    correct: "B",
    explanation: "Cinta produk dalam negeri memperkuat ekonomi lokal, membuka lapangan kerja, dan meningkatkan ketahanan ekonomi bangsa sebagai salah satu wujud bela negara.",
    tip: "Produk lokal = ketahanan ekonomi nasional.",
    reference: "Nilai Dasar Bela Negara (Cinta Tanah Air)",
    difficulty: "Mudah",
    tags: ["Reguler", "Bela Negara"]
  }
];
var EXTRA_TIU_BANK = [
  {
    subcategory: "Kemampuan Verbal",
    prompt: "Sinonim kata AKUNTABEL dalam konteks tata kelola pemerintahan yang paling tepat adalah ...",
    options: [
      "Tertutup dari pengawasan",
      "Dapat dipertanggungjawabkan",
      "Berjalan lambat dan kaku",
      "Bersifat sementara saja",
      "Bebas dari aturan tertulis"
    ],
    correct: "B",
    explanation: "Menurut KBBI, akuntabel berarti dapat dipertanggungjawabkan secara jelas dan terukur.",
    tip: "Akuntabel = accountable = dapat dipertanggungjawabkan.",
    reference: "KBBI Daring Kemendikbudristek",
    difficulty: "Mudah",
    tags: ["Reguler", "Kemampuan Verbal"]
  },
  {
    subcategory: "Kemampuan Verbal",
    prompt: "Antonim kata SPORADIS yang paling tepat adalah ...",
    options: ["Jarang", "Terpencar", "Berkelanjutan", "Acak", "Insidental"],
    correct: "C",
    explanation: "Sporadis berarti keadaan penyebaran yang tidak merata, kadang-kadang, atau jarang. Lawan katanya adalah berkelanjutan/rutin/kerap.",
    tip: "Sporadis = sesekali/tidak tentu; antonimnya = rutin/berkelanjutan.",
    reference: "KBBI & Bank Sinonim-Antonim TIU",
    difficulty: "Sedang",
    tags: ["Reguler", "Kemampuan Verbal"]
  },
  {
    subcategory: "Analogi",
    prompt: "ARCA : PAHAT = ... : ...",
    options: [
      "Kayu : Hutan",
      "Batik : Canting",
      "Kertas : Tinta",
      "Air : Sungai",
      "Lagu : Pendengar"
    ],
    correct: "B",
    explanation: "Arca dibuat dengan menggunakan alat pahat; batik dibuat dengan menggunakan alat canting.",
    tip: "Pola: Hasil karya : Alat pembuatnya.",
    reference: "Penalaran Analogi Verbal TIU",
    difficulty: "Sedang",
    tags: ["HOTS", "Analogi"]
  },
  {
    subcategory: "Silogisme",
    prompt: "Jika nilai SKD memenuhi ambang batas, maka peserta berhak mengikuti tahap SKB. Dina tidak berhak mengikuti tahap SKB. Kesimpulan yang sah adalah ...",
    options: [
      "Dina lulus dengan nilai tinggi di tahap awal.",
      "Nilai SKD Dina tidak memenuhi ambang batas.",
      "Sebagian peserta yang nilai SKD-nya tinggi tidak ikut SKB.",
      "Dina terlambat mendaftar ulang tahap SKB.",
      "Jika Dina ikut SKB, nilainya pasti memenuhi ambang batas."
    ],
    correct: "B",
    explanation: "Modus Tollens: P \u2192 Q, dan ~Q, maka kesimpulannya adalah ~P. Jadi nilai SKD Dina tidak memenuhi ambang batas.",
    tip: "Modus Tollens: Jika P maka Q; bukan Q -> pasti bukan P.",
    reference: "Logika Proposisi TIU",
    difficulty: "Mudah",
    tags: ["Reguler", "Silogisme"]
  },
  {
    subcategory: "Deret Angka",
    prompt: "Perhatikan deret berikut: 2, 6, 12, 20, 30, 42, ... Angka selanjutnya adalah ...",
    options: ["52", "54", "56", "58", "60"],
    correct: "C",
    formulaText: "Pola n(n+1): 1\xD72, 2\xD73, 3\xD74, 4\xD75, 5\xD76, 6\xD77, 7\xD78",
    explanation: "Selisih antar suku adalah +4, +6, +8, +10, +12, sehingga selanjutnya +14. Maka 42 + 14 = 56 (atau 7 \xD7 8 = 56).",
    tip: "Cek beda antar bilangan berurutan; di sini naik +2 setiap langkah.",
    reference: "Deret Numerik TIU",
    difficulty: "Mudah",
    tags: ["Reguler", "Deret Angka"]
  },
  {
    subcategory: "Kemampuan Numerik",
    prompt: "Harga sebuah buku latihan CPNS setelah mendapat diskon 20% adalah Rp64.000. Harga buku sebelum diskon adalah ...",
    options: ["Rp76.800", "Rp78.000", "Rp80.000", "Rp82.000", "Rp84.000"],
    correct: "C",
    formulaText: "0,80 \xD7 Harga Awal = 64.000 \u21D2 Harga Awal = 64.000 / 0,8 = 80.000",
    explanation: "Setelah diskon 20%, harga yang dibayar adalah 80% dari harga awal. Harga awal = Rp64.000 \xF7 0,8 = Rp80.000.",
    tip: "Jangan mengalikan Rp64.000 dengan 120%! Bagilah dengan persentase sisa (80%).",
    reference: "Aritmetika Sosial TIU",
    difficulty: "Mudah",
    tags: ["Field Report", "Kemampuan Numerik"]
  },
  {
    subcategory: "Perbandingan",
    prompt: "Perbandingan jumlah pegawai pria dan wanita di sebuah kantor adalah 3 : 5. Jika selisih jumlah pegawai wanita dan pria adalah 18 orang, maka jumlah total pegawai di kantor tersebut adalah ...",
    options: ["54 orang", "64 orang", "72 orang", "80 orang", "90 orang"],
    correct: "C",
    formulaText: "Selisih rasio = 5 - 3 = 2 bagian = 18 \u21D2 1 bagian = 9. Total = (3+5)\xD79 = 72",
    explanation: "Selisih rasio = 5 - 3 = 2 unit setara 18 orang, sehingga 1 unit = 9 orang. Total rasio = 3 + 5 = 8 unit, maka total pegawai = 8 \xD7 9 = 72 orang.",
    tip: "Gunakan rumus: Nilai dicari = (Rasio dicari / Rasio diketahui) \xD7 Nilai diketahui.",
    reference: "Perbandingan Senilai TIU",
    difficulty: "Mudah",
    tags: ["Reguler", "Perbandingan"]
  }
];
var EXTRA_TKP_BANK = [
  {
    subcategory: "Pelayanan Publik",
    prompt: "Seorang pemohon datang mengeluh dengan suara keras karena berkasnya dikembalikan akibat kurang lengkap. Sebagai petugas layanan, respons terbaik Anda adalah ...",
    options: [
      "Memintanya menurunkan suara dengan nada yang sama kerasnya.",
      "Mendengarkan keluhannya dengan tenang, menjelaskan bagian yang perlu dilengkapi secara jelas, dan memandu langkah perbaikannya.",
      "Menyuruhnya membaca sendiri peraturan yang tertempel di dinding.",
      "Menyerahkan masalah tersebut kepada satpam agar segera disuruh pulang.",
      "Mengabaikannya sampai pemohon tersebut pergi sendiri."
    ],
    correct: "B",
    weights: [1, 5, 3, 2, 1],
    explanation: "Petugas pelayanan publik yang profesional mampu mengelola emosi, berempati, mendengar aktif, serta memberi solusi informatif.",
    tip: "Jangan terpancing emosi; dengarkan -> tenangkan -> beri solusi jelas.",
    reference: "Standar Pelayanan Prima ASN",
    difficulty: "Mudah",
    tags: ["Field Report", "Pelayanan Publik"]
  },
  {
    subcategory: "Profesionalisme",
    prompt: "Rekan satu tim Anda tiba-tiba sakit sehingga tidak dapat menyelesaikan bagian presentasi rapat besok pagi. Tindakan yang paling mencerminkan profesionalisme Anda adalah ...",
    options: [
      "Membiarkan bagian tersebut kosong karena bukan tugas utama Anda.",
      "Meminta rapat dibatalkan meskipun peserta dari instansi lain sudah terkonfirmasi.",
      "Berkoordinasi dengan atasan dan tim untuk mengambil alih atau merapikan bahan presentasi tersebut agar rapat tetap berjalan lancar.",
      "Mengeluhkan ketidakhadiran rekan tersebut sepanjang rapat berlangsung.",
      "Menunda pengiriman seluruh materi tanpa konfirmasi."
    ],
    correct: "C",
    weights: [1, 2, 5, 2, 1],
    explanation: "Keberhasilan tim membutuhkan solidaritas, tanggung jawab kolektif, dan kesiapan mengatasi kendala operasional tanpa saling menyalahkan.",
    tip: "Pilih sikap sigap membantu tim demi kelancaran target organisasi.",
    reference: "ASN BerAKHLAK - Harmonis & Kolaboratif",
    difficulty: "Mudah",
    tags: ["Reguler", "Profesionalisme"]
  },
  {
    subcategory: "Teknologi Informasi dan Komunikasi",
    prompt: "Anda menerima surel mencurigakan yang mengatasnamakan admin IT pusat dan meminta Anda memasukkan kata sandi akun kepegawaian melalui tautan eksternal. Tindakan Anda adalah ...",
    options: [
      "Segera mengisi data agar akun tidak diblokir.",
      "Meneruskan tautan tersebut ke grup kantor agar semua rekan mengisinya.",
      "Tidak mengeklik tautan tersebut, memverifikasi langsung melalui kanal resmi tim IT, dan melaporkan indikasi phishing.",
      "Membalas email dengan menanyakan identitas pengirim sambil menyertakan NIP.",
      "Mengabaikannya tanpa memberitahu rekan kerja yang mungkin menjadi target serupa."
    ],
    correct: "C",
    weights: [1, 1, 5, 2, 3],
    explanation: "Keamanan informasi instansi mengharuskan kewaspadaan terhadap phishing, verifikasi out-of-band ke kanal resmi IT, dan pelaporan insiden keamanan.",
    tip: "Jangan pernah klik tautan minta password; verifikasi ke kanal resmi dan laporkan.",
    reference: "Panduan Keamanan Siber BSSN bagi ASN",
    difficulty: "Sedang",
    tags: ["HOTS", "Field Report", "TIK"]
  },
  {
    subcategory: "Jejaring Kerja",
    prompt: "Dalam proyek lintas bagian, ide usulan Anda tidak dipilih oleh mayoritas tim karena dianggap membutuhkan biaya lebih tinggi. Sikap Anda adalah ...",
    options: [
      "Tidak aktif lagi memberi masukan pada rapat berikutnya.",
      "Menerima keputusan tim dengan lapang dada dan berkomitmen menyukseskan rencana yang telah disepakati bersama.",
      "Diam-diam menghambat pelaksanaan ide rekan yang terpilih.",
      "Mengajukan protes tertulis ke pimpinan tertinggi agar rapat diulang.",
      "Bekerja terpisah menggunakan cara Anda sendiri."
    ],
    correct: "B",
    weights: [2, 5, 1, 2, 1],
    explanation: "Kedewasaan dalam jejaring kerja berarti menghargai hasil musyawarah mufakat dan tetap berkontribusi maksimal setelah keputusan bersama diambil.",
    tip: "Terima keputusan bersama dan dukung implementasinya secara penuh.",
    reference: "Kompetensi Manajerial - Kerja Sama",
    difficulty: "Mudah",
    tags: ["Reguler", "Jejaring Kerja"]
  },
  {
    subcategory: "Sosial Budaya",
    prompt: "Pada saat jam makan siang, dua rekan kerja berbeda latar belakang daerah terlibat salah paham karena perbedaan gaya bicara yang terdengar keras. Langkah Anda sebagai rekan kerja adalah ...",
    options: [
      "Merekam kejadian tersebut untuk dibagikan ke media sosial.",
      "Mendukung rekan yang berasal dari daerah yang sama dengan Anda.",
      "Menjadi penengah dengan mengajak keduanya berkomunikasi tenang dan menjelaskan bahwa perbedaan gaya komunikasi adalah hal wajar.",
      "Menjauhi keduanya agar tidak ikut terlibat.",
      "Menertawakan kesalahpahaman tersebut sebagai bahan candaan."
    ],
    correct: "C",
    weights: [1, 1, 5, 3, 2],
    explanation: "ASN berperan menjaga keharmonisan lingkungan kerja yang majemuk dengan empati, mediasi konstruktif, dan pemahaman lintas budaya.",
    tip: "Pilih peran mediator yang menenangkan dan membangun saling pengertian budaya.",
    reference: "ASN BerAKHLAK - Harmonis",
    difficulty: "Mudah",
    tags: ["Reguler", "Sosial Budaya"]
  },
  {
    subcategory: "Anti Radikalisme",
    prompt: "Seorang tetangga di lingkungan tempat tinggal Anda mengajak Anda mengikuti kajian tertutup yang mengajarkan penolakan terhadap dasar negara Pancasila dan konstitusi RI. Sikap Anda sebagai calon ASN adalah ...",
    options: [
      "Mengikuti kegiatan tersebut sesekali demi menjaga hubungan bertetangga.",
      "Menolak dengan tegas namun santun, berpegang teguh pada Pancasila dan UUD 1945, serta menyampaikan informasi kepada perangkat wilayah/berwenang bila terdapat indikasi ancaman.",
      "Membiarkan kegiatan berjalan tanpa sikap apa pun meskipun berada di fasilitas umum.",
      "Membuat keributan di rumah tetangga tersebut di malam hari.",
      "Ikut menyebarkan selebaran kegiatan tersebut kepada warga baru."
    ],
    correct: "B",
    weights: [1, 5, 2, 2, 1],
    explanation: "Kesetiaan terhadap Pancasila, UUD 1945, NKRI, dan pemerintahan yang sah merupakan prinsip mutlak ASN dalam mencegah penyebaran paham radikal.",
    tip: "Tolak tegas paham anti-Pancasila, tetap jaga ketertiban, dan laporkan sesuai prosedur jika membahayakan.",
    reference: "UU No. 20 Tahun 2023 tentang ASN (Nilai Loyal)",
    difficulty: "Sedang",
    tags: ["HOTS", "Anti Radikalisme"]
  }
];
function build110QuestionBank() {
  const result = [];
  const pushSeed = (raw) => {
    const pub = {
      id: raw.id,
      category: raw.category,
      subcategory: raw.subcategory,
      prompt: raw.prompt,
      formulaText: raw.formulaText,
      tableData: raw.tableData,
      optionA: raw.options[0],
      optionB: raw.options[1],
      optionC: raw.options[2],
      optionD: raw.options[3],
      optionE: raw.options[4],
      difficulty: raw.difficulty,
      tags: raw.tags,
      status: "published",
      isFreeDrilling: true,
      examIds: ["exam_gratis_1", "exam_fr_1", "exam_fr_2", "exam_fr_3", "exam_fr_4", "exam_fr_5", "exam_fr_6"]
    };
    const weights = raw.weights || [
      raw.correct === "A" ? 5 : raw.category === "TKP" ? 1 : 0,
      raw.correct === "B" ? 5 : raw.category === "TKP" ? 2 : 0,
      raw.correct === "C" ? 5 : raw.category === "TKP" ? 3 : 0,
      raw.correct === "D" ? 5 : raw.category === "TKP" ? 4 : 0,
      raw.correct === "E" ? 5 : raw.category === "TKP" ? 1 : 0
    ];
    const priv = {
      questionId: raw.id,
      category: raw.category,
      correctAnswer: raw.correct,
      weightA: weights[0],
      weightB: weights[1],
      weightC: weights[2],
      weightD: weights[3],
      weightE: weights[4],
      explanation: raw.explanation,
      quickTip: raw.tip,
      reference: raw.reference,
      isFreeDrilling: true,
      examId: "exam_gratis_1",
      examIds: ["exam_gratis_1", "exam_fr_1", "exam_fr_2", "exam_fr_3", "exam_fr_4", "exam_fr_5", "exam_fr_6"]
    };
    result.push({ ...pub, privateAnswer: priv });
  };
  CORE_TWK_SEEDS.forEach(pushSeed);
  const twkPool = [...CORE_TWK_SEEDS, ...EXTRA_TWK_BANK];
  let twkIdx = CORE_TWK_SEEDS.length + 1;
  while (twkIdx <= 30) {
    const base = EXTRA_TWK_BANK[(twkIdx - CORE_TWK_SEEDS.length - 1) % EXTRA_TWK_BANK.length];
    const variantNum = Math.ceil((twkIdx - CORE_TWK_SEEDS.length) / EXTRA_TWK_BANK.length);
    const id = `twk_${String(twkIdx).padStart(3, "0")}`;
    const promptPrefix = variantNum > 1 ? `[Studi Kasus ${variantNum}] ` : "";
    pushSeed({
      ...base,
      id,
      category: "TWK",
      prompt: `${promptPrefix}${base.prompt}`
    });
    twkIdx++;
  }
  void twkPool;
  CORE_TIU_SEEDS.forEach(pushSeed);
  let tiuIdx = CORE_TIU_SEEDS.length + 1;
  while (tiuIdx <= 35) {
    if (tiuIdx % 3 === 0) {
      const step = tiuIdx % 5 + 2;
      const start = tiuIdx + 1;
      const seq = [start, start + step, start + step * 2, start + step * 3, start + step * 4];
      const nextVal = start + step * 5;
      pushSeed({
        id: `tiu_${String(tiuIdx).padStart(3, "0")}`,
        category: "TIU",
        subcategory: "Deret Angka",
        prompt: `Tentukan suku selanjutnya dari barisan bilangan berikut: ${seq.join(", ")}, ...`,
        options: [
          String(nextVal - 2),
          String(nextVal - 1),
          String(nextVal),
          String(nextVal + 2),
          String(nextVal + 4)
        ],
        correct: "C",
        formulaText: `Selisih konstan +${step}`,
        explanation: `Barisan aritmetika dengan beda tetap +${step}. Suku berikutnya = ${seq[4]} + ${step} = ${nextVal}.`,
        tip: `Hitung selisih dua suku berurutan (+${step}).`,
        reference: "Kemampuan Numerik - Barisan Bilangan",
        difficulty: tiuIdx > 25 ? "Sedang" : "Mudah",
        tags: ["Reguler", "Deret Angka"]
      });
    } else if (tiuIdx % 3 === 1) {
      const workers = 6 + tiuIdx % 4 * 2;
      const days = 12 + tiuIdx % 3 * 6;
      const targetDays = Math.max(4, Math.floor(workers * days / (workers + 4)));
      const totalPeople = Math.round(workers * days / targetDays);
      const base = EXTRA_TIU_BANK[tiuIdx % EXTRA_TIU_BANK.length];
      if (workers * days % targetDays === 0 && totalPeople > workers) {
        pushSeed({
          id: `tiu_${String(tiuIdx).padStart(3, "0")}`,
          category: "TIU",
          subcategory: "Kemampuan Numerik",
          prompt: `Sebuah tim berjumlah ${workers} orang mampu merampungkan pendataan arsip dalam ${days} hari. Agar selesai dalam ${targetDays} hari, total personel yang dibutuhkan adalah ...`,
          options: [
            `${totalPeople - 2} orang`,
            `${totalPeople - 1} orang`,
            `${totalPeople} orang`,
            `${totalPeople + 2} orang`,
            `${totalPeople + 4} orang`
          ],
          correct: "C",
          formulaText: `${workers} \xD7 ${days} = N \xD7 ${targetDays}`,
          explanation: `Perbandingan berbalik nilai: (${workers} \xD7 ${days}) / ${targetDays} = ${totalPeople} orang.`,
          tip: "Kalikan pekerja awal \xD7 hari awal, lalu bagi dengan target hari.",
          reference: "Kemampuan Numerik - Perbandingan Berbalik Nilai",
          difficulty: "Sedang",
          tags: ["HOTS", "Kemampuan Numerik"]
        });
      } else {
        pushSeed({
          ...base,
          id: `tiu_${String(tiuIdx).padStart(3, "0")}`,
          category: "TIU",
          prompt: `${base.prompt}`
        });
      }
    } else {
      const base = EXTRA_TIU_BANK[tiuIdx % EXTRA_TIU_BANK.length];
      pushSeed({
        ...base,
        id: `tiu_${String(tiuIdx).padStart(3, "0")}`,
        category: "TIU"
      });
    }
    tiuIdx++;
  }
  CORE_TKP_SEEDS.forEach(pushSeed);
  let tkpIdx = CORE_TKP_SEEDS.length + 1;
  while (tkpIdx <= 45) {
    const base = EXTRA_TKP_BANK[(tkpIdx - CORE_TKP_SEEDS.length - 1) % EXTRA_TKP_BANK.length];
    const unitNum = Math.ceil((tkpIdx - CORE_TKP_SEEDS.length) / EXTRA_TKP_BANK.length);
    const id = `tkp_${String(tkpIdx).padStart(3, "0")}`;
    const contextPrefix = unitNum > 1 ? `[Situasi Kerja ${unitNum}] ` : "";
    pushSeed({
      ...base,
      id,
      category: "TKP",
      prompt: `${contextPrefix}${base.prompt}`
    });
    tkpIdx++;
  }
  return result;
}
var SEED_QUESTIONS_110 = build110QuestionBank();
var ALL_110_QUESTION_IDS = SEED_QUESTIONS_110.map((q) => q.id);
var DEFAULT_EXAMS = [
  {
    id: "exam_gratis_1",
    title: "Try Out SKD Gratis \u2014 Simulasi CAT Nasional 2026",
    description: "Simulasi SKD CPNS lengkap 110 soal (30 TWK, 35 TIU, 45 TKP) dengan timer 100 menit sesuai passing grade terbaru.",
    examType: "SKD_GRATIS",
    year: 2026,
    packageId: "pkg_gratis",
    questionIds: ALL_110_QUESTION_IDS,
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
    status: "published",
    version: 1
  },
  {
    id: "exam_tryout_akbar_2026",
    title: "Try Out Akbar SKD Se-Indonesia \u2014 17 Desember 2026",
    description: "Simulasi SKD CPNS serentak nasional se-Indonesia. Dibuka khusus pada 17 Desember 2026 pukul 08.00 - 20.00 WIB dengan wajib mengisi instansi tujuan CPNS sebelum mulai.",
    examType: "SKD_AKBAR",
    year: 2026,
    packageId: "pkg_akbar_2026",
    questionIds: ALL_110_QUESTION_IDS,
    durationMinutes: 100,
    totalQuestions: 110,
    twkCount: 30,
    tiuCount: 35,
    tkpCount: 45,
    passingGradeTwk: 65,
    passingGradeTiu: 80,
    passingGradeTkp: 166,
    isFree: true,
    maxAttempts: 1,
    startAtMs: TRYOUT_AKBAR_START_MS,
    endAtMs: TRYOUT_AKBAR_END_MS,
    requireTargetAgency: true,
    allowDiscussion: true,
    shuffleQuestions: false,
    shuffleOptions: false,
    status: "published",
    version: 1
  },
  {
    id: "exam_fr_1",
    title: "Try Out Eksklusif FR Part 1 \u2014 HOTS SKD 2026",
    description: "Simulasi intensif berbasis rekonstruksi Field Report dengan soal penalaran HOTS dan pembahasan lengkap.",
    examType: "SKD_FR",
    year: 2026,
    packageId: "pkg_fr_satuan",
    questionIds: ALL_110_QUESTION_IDS,
    durationMinutes: 100,
    totalQuestions: 110,
    twkCount: 30,
    tiuCount: 35,
    tkpCount: 45,
    passingGradeTwk: 65,
    passingGradeTiu: 80,
    passingGradeTkp: 166,
    isFree: false,
    maxAttempts: 0,
    allowDiscussion: true,
    shuffleQuestions: true,
    shuffleOptions: false,
    status: "published",
    version: 1
  },
  {
    id: "exam_fr_2",
    title: "Try Out Eksklusif FR Part 2 \u2014 HOTS SKD 2026",
    description: "Latihan lanjutan FR fokus pada Pilar Negara, Silogisme Analitik, dan TKP Pelayanan Publik.",
    examType: "SKD_FR",
    year: 2026,
    packageId: "pkg_fr_bundling",
    questionIds: ALL_110_QUESTION_IDS,
    durationMinutes: 100,
    totalQuestions: 110,
    twkCount: 30,
    tiuCount: 35,
    tkpCount: 45,
    passingGradeTwk: 65,
    passingGradeTiu: 80,
    passingGradeTkp: 166,
    isFree: false,
    maxAttempts: 0,
    allowDiscussion: true,
    shuffleQuestions: true,
    shuffleOptions: false,
    status: "published",
    version: 1
  },
  {
    id: "exam_fr_3",
    title: "Try Out Eksklusif FR Part 3 \u2014 HOTS SKD 2026",
    description: "Simulasi FR fokus pada Bela Negara, Numerik Perbandingan, dan Anti Radikalisme.",
    examType: "SKD_FR",
    year: 2026,
    packageId: "pkg_fr_bundling",
    questionIds: ALL_110_QUESTION_IDS,
    durationMinutes: 100,
    totalQuestions: 110,
    twkCount: 30,
    tiuCount: 35,
    tkpCount: 45,
    passingGradeTwk: 65,
    passingGradeTiu: 80,
    passingGradeTkp: 166,
    isFree: false,
    maxAttempts: 0,
    allowDiscussion: true,
    shuffleQuestions: true,
    shuffleOptions: false,
    status: "published",
    version: 1
  },
  {
    id: "exam_fr_4",
    title: "Try Out Eksklusif FR Part 4 \u2014 HOTS SKD 2026",
    description: "Try out premium seri ke-4 menguji kecepatan pengerjaan soal cerita numerik & integritas.",
    examType: "SKD_FR",
    year: 2026,
    packageId: "pkg_fr_premium",
    questionIds: ALL_110_QUESTION_IDS,
    durationMinutes: 100,
    totalQuestions: 110,
    twkCount: 30,
    tiuCount: 35,
    tkpCount: 45,
    passingGradeTwk: 65,
    passingGradeTiu: 80,
    passingGradeTkp: 166,
    isFree: false,
    maxAttempts: 0,
    allowDiscussion: true,
    shuffleQuestions: true,
    shuffleOptions: false,
    status: "published",
    version: 1
  },
  {
    id: "exam_fr_5",
    title: "Try Out Eksklusif FR Part 5 \u2014 HOTS SKD 2026",
    description: "Try out premium seri ke-5 berorientasi studi kasus TKP BerAKHLAK dan Bahasa Indonesia EYD V.",
    examType: "SKD_FR",
    year: 2026,
    packageId: "pkg_fr_premium",
    questionIds: ALL_110_QUESTION_IDS,
    durationMinutes: 100,
    totalQuestions: 110,
    twkCount: 30,
    tiuCount: 35,
    tkpCount: 45,
    passingGradeTwk: 65,
    passingGradeTiu: 80,
    passingGradeTkp: 166,
    isFree: false,
    maxAttempts: 0,
    allowDiscussion: true,
    shuffleQuestions: true,
    shuffleOptions: false,
    status: "published",
    version: 1
  },
  {
    id: "exam_fr_6",
    title: "Try Out Eksklusif FR Part 6 \u2014 Grand Final SKD",
    description: "Simulasi akhir 110 soal dengan tingkat kesulitan tinggi untuk mengukur kesiapan menuju nilai maksimal 550.",
    examType: "SKD_FR",
    year: 2026,
    packageId: "pkg_fr_premium",
    questionIds: ALL_110_QUESTION_IDS,
    durationMinutes: 100,
    totalQuestions: 110,
    twkCount: 30,
    tiuCount: 35,
    tkpCount: 45,
    passingGradeTwk: 65,
    passingGradeTiu: 80,
    passingGradeTkp: 166,
    isFree: false,
    maxAttempts: 0,
    allowDiscussion: true,
    shuffleQuestions: true,
    shuffleOptions: false,
    status: "published",
    version: 1
  }
];

// server.ts
var PORT = Number(process.env.PORT) || 3e3;
var SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
var hasValidProjectId = Boolean(firebase_applet_config_default?.projectId) && firebase_applet_config_default.projectId !== "remixed-project-id";
var adminApp = hasValidProjectId ? getApps().length ? getApp() : initializeApp({ projectId: firebase_applet_config_default.projectId }) : null;
function signHmac(payload) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
}
function safeTimingEqual(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
async function requireFirebaseAuth(req, res, next) {
  if (!adminApp) {
    res.status(503).json({ error: "Firebase project belum dikonfigurasi pada server." });
    return;
  }
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) {
    res.status(401).json({ error: "Token otentikasi diperlukan." });
    return;
  }
  const idToken = header.slice(7).trim();
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    req.user = decoded;
    req.rawIdToken = idToken;
    next();
  } catch {
    res.status(401).json({ error: "Sesi otentikasi tidak valid atau telah kedaluwarsa." });
  }
}
async function fetchFirestoreDocWithUserToken(collectionPath, docId, idToken) {
  if (!hasValidProjectId || !idToken) return null;
  const dbId = firebase_applet_config_default.firestoreDatabaseId || "(default)";
  const safePath = `${encodeURIComponent(collectionPath)}/${encodeURIComponent(docId)}`;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebase_applet_config_default.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/${safePath}`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` }
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    if (!json.fields) return null;
    return decodeFirestoreFields(json.fields);
  } catch {
    return null;
  }
}
function decodeFirestoreValue(val) {
  if (!val || typeof val !== "object") return void 0;
  if ("stringValue" in val) return val.stringValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("nullValue" in val) return null;
  if ("timestampValue" in val) return val.timestampValue;
  if ("arrayValue" in val) {
    return (val.arrayValue.values || []).map(decodeFirestoreValue);
  }
  if ("mapValue" in val) {
    return decodeFirestoreFields(val.mapValue.fields || {});
  }
  return void 0;
}
function decodeFirestoreFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}
async function createServer() {
  const app = express();
  app.set("trust proxy", 1);
  const allowedOrigins = [
    process.env.APP_URL,
    "http://localhost:3000",
    "http://127.0.0.1:3000"
  ].filter(Boolean);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.some((o) => origin.startsWith(o)) || origin.endsWith(".run.app")) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: false
    })
  );
  app.use(express.json({ limit: "1mb" }));
  const apiLimiter = rateLimit({
    windowMs: 60 * 1e3,
    max: 90,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Terlalu banyak permintaan. Silakan coba beberapa saat lagi." }
  });
  const sensitiveLimiter = rateLimit({
    windowMs: 60 * 1e3,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Batas permintaan endpoint sensitif tercapai. Tunggu 1 menit." }
  });
  app.use("/api", apiLimiter);
  app.get("/api/health", (_req, res) => {
    const now = Date.now();
    res.json({
      ok: true,
      serverTimeMs: now,
      timezone: "Asia/Jakarta",
      projectId: firebase_applet_config_default.projectId
    });
  });
  app.get("/api/server-time", (_req, res) => {
    const now = Date.now();
    res.json({
      serverTimeMs: now,
      wibFormatted: new Intl.DateTimeFormat("id-ID", {
        timeZone: "Asia/Jakarta",
        dateStyle: "medium",
        timeStyle: "medium"
      }).format(new Date(now))
    });
  });
  app.post(
    "/api/exams/start-session",
    sensitiveLimiter,
    requireFirebaseAuth,
    async (req, res) => {
      const uid = req.user?.uid;
      const { examId, attemptId } = req.body || {};
      if (!uid || typeof examId !== "string" || typeof attemptId !== "string") {
        res.status(400).json({ error: "Parameter examId dan attemptId wajib valid." });
        return;
      }
      let durationMinutes = 100;
      const fsExam = req.rawIdToken ? await fetchFirestoreDocWithUserToken("exams", examId, req.rawIdToken) : null;
      const fallbackExam = DEFAULT_EXAMS.find((e) => e.id === examId);
      const startAtMs = typeof fsExam?.startAtMs === "number" ? fsExam.startAtMs : typeof fallbackExam?.startAtMs === "number" ? fallbackExam.startAtMs : null;
      const endAtMs = typeof fsExam?.endAtMs === "number" ? fsExam.endAtMs : typeof fallbackExam?.endAtMs === "number" ? fallbackExam.endAtMs : null;
      const now = Date.now();
      if (startAtMs && now < startAtMs) {
        res.status(403).json({
          error: "Try Out Akbar belum dibuka. Silakan akses sesuai jadwal resmi WIB.",
          locked: true,
          startAtMs,
          endAtMs
        });
        return;
      }
      if (endAtMs && now > endAtMs) {
        res.status(403).json({
          error: "Periode pelaksanaan Try Out telah berakhir.",
          locked: true,
          startAtMs,
          endAtMs
        });
        return;
      }
      if (fsExam && typeof fsExam.durationMinutes === "number") {
        durationMinutes = Math.min(300, Math.max(5, fsExam.durationMinutes));
      } else if (fallbackExam) {
        durationMinutes = fallbackExam.durationMinutes;
      }
      const startedAtMs = now;
      const deadlineAtMs = startedAtMs + durationMinutes * 60 * 1e3;
      const payload = `${uid}:${attemptId}:${examId}:${startedAtMs}:${deadlineAtMs}`;
      const sessionSignature = signHmac(payload);
      res.json({
        startedAtMs,
        deadlineAtMs,
        durationMinutes,
        sessionSignature
      });
    }
  );
  app.post(
    "/api/exams/verify-submit",
    sensitiveLimiter,
    requireFirebaseAuth,
    async (req, res) => {
      const uid = req.user?.uid;
      const {
        attemptId,
        examId,
        startedAtMs,
        deadlineAtMs,
        sessionSignature,
        answers,
        questionIds,
        autoSubmitted
      } = req.body || {};
      if (!uid || typeof attemptId !== "string" || typeof examId !== "string" || typeof startedAtMs !== "number" || typeof deadlineAtMs !== "number") {
        res.status(400).json({ error: "Payload pengiriman ujian tidak lengkap." });
        return;
      }
      if (typeof sessionSignature === "string" && sessionSignature.length > 0) {
        const expected = signHmac(`${uid}:${attemptId}:${examId}:${startedAtMs}:${deadlineAtMs}`);
        if (!safeTimingEqual(sessionSignature, expected)) {
          res.status(403).json({ error: "Tanda tangan sesi ujian tidak valid." });
          return;
        }
      }
      const now = Date.now();
      const graceMs = autoSubmitted ? 6e4 : 2e4;
      if (isAttemptExpired(deadlineAtMs, now, graceMs)) {
        res.status(409).json({
          error: "Batas waktu ujian pada server telah berakhir. Perubahan jawaban ditolak.",
          expired: true
        });
        return;
      }
      const fsExam = req.rawIdToken ? await fetchFirestoreDocWithUserToken("exams", examId, req.rawIdToken) : null;
      const fallbackExam = DEFAULT_EXAMS.find((e) => e.id === examId);
      const passingGradeTwk = Number(fsExam?.passingGradeTwk ?? fallbackExam?.passingGradeTwk ?? 65);
      const passingGradeTiu = Number(fsExam?.passingGradeTiu ?? fallbackExam?.passingGradeTiu ?? 80);
      const passingGradeTkp = Number(fsExam?.passingGradeTkp ?? fallbackExam?.passingGradeTkp ?? 166);
      const qIds = Array.isArray(questionIds) ? questionIds.filter((id) => typeof id === "string") : [];
      const seedMap = new Map(SEED_QUESTIONS_110.map((q) => [q.id, q]));
      const publicList = [];
      const privMap = {};
      const chunkSize = 25;
      for (let i = 0; i < qIds.length; i += chunkSize) {
        const slice = qIds.slice(i, i + chunkSize);
        const fetched = await Promise.all(
          slice.map(async (qid) => {
            const seed = seedMap.get(qid);
            if (!req.rawIdToken) {
              return { qid, qDoc: null, pDoc: null, seed };
            }
            const [qDoc, pDoc] = await Promise.all([
              fetchFirestoreDocWithUserToken("questions", qid, req.rawIdToken),
              fetchFirestoreDocWithUserToken("question_answers_private", qid, req.rawIdToken)
            ]);
            return { qid, qDoc, pDoc, seed };
          })
        );
        for (const { qid, qDoc, pDoc, seed } of fetched) {
          if (qDoc) {
            publicList.push(qDoc);
          } else if (seed) {
            publicList.push(seed);
          }
          if (pDoc) {
            privMap[qid] = pDoc;
          } else if (seed?.privateAnswer) {
            privMap[qid] = seed.privateAnswer;
          }
        }
      }
      const safeAnswers = {};
      if (answers && typeof answers === "object") {
        for (const [k, v] of Object.entries(answers)) {
          if (v === "A" || v === "B" || v === "C" || v === "D" || v === "E" || v === "") {
            safeAnswers[k] = v;
          }
        }
      }
      const summary = evaluateSkdAttempt(publicList, privMap, safeAnswers, {
        passingGradeTwk,
        passingGradeTiu,
        passingGradeTkp
      });
      const durationSeconds = Math.max(
        1,
        Math.min(
          Math.floor((deadlineAtMs - startedAtMs) / 1e3),
          Math.floor((Math.min(now, deadlineAtMs) - startedAtMs) / 1e3)
        )
      );
      const resultDigest = signHmac(
        `${uid}:${attemptId}:${summary.totalScore}:${summary.twkScore}:${summary.tiuScore}:${summary.tkpScore}`
      );
      res.json({
        verified: true,
        serverEvaluatedAtMs: now,
        durationSeconds,
        summary,
        resultDigest
      });
    }
  );
  app.post(
    "/api/vouchers/validate",
    sensitiveLimiter,
    requireFirebaseAuth,
    async (req, res) => {
      const { code, packageId } = req.body || {};
      if (typeof code !== "string" || typeof packageId !== "string") {
        res.status(400).json({ error: "Kode voucher dan ID paket wajib diisi." });
        return;
      }
      const cleanCode = code.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{2,40}$/.test(cleanCode)) {
        res.status(400).json({ error: "Format kode voucher tidak valid." });
        return;
      }
      const fsPkg = req.rawIdToken ? await fetchFirestoreDocWithUserToken("packages", packageId, req.rawIdToken) : null;
      const pkg = fsPkg || DEFAULT_PACKAGES.find((p) => p.id === packageId);
      if (!pkg) {
        res.status(404).json({ error: "Paket tidak ditemukan." });
        return;
      }
      const basePrice = Number(pkg.promoPrice ?? pkg.normalPrice ?? 0);
      const fsVoucher = req.rawIdToken ? await fetchFirestoreDocWithUserToken("vouchers", `v_${cleanCode.toLowerCase()}`, req.rawIdToken) : null;
      const voucher = fsVoucher || DEFAULT_VOUCHERS.find((v) => v.code.toUpperCase() === cleanCode);
      if (!voucher || !voucher.isActive) {
        res.status(404).json({ error: "Kode voucher tidak ditemukan atau sudah tidak aktif." });
        return;
      }
      if (voucher.validUntil) {
        const expDate = /* @__PURE__ */ new Date(`${voucher.validUntil}T23:59:59+07:00`);
        if (Date.now() > expDate.getTime()) {
          res.status(400).json({ error: "Masa berlaku voucher telah berakhir." });
          return;
        }
      }
      if (typeof voucher.maxQuota === "number" && voucher.usedCount >= voucher.maxQuota) {
        res.status(400).json({ error: "Kuota penggunaan voucher telah habis." });
        return;
      }
      if (Array.isArray(voucher.applicablePackageIds) && voucher.applicablePackageIds.length > 0 && !voucher.applicablePackageIds.includes(packageId)) {
        res.status(400).json({ error: "Voucher tidak berlaku untuk paket yang dipilih." });
        return;
      }
      if (basePrice < (voucher.minTransaction || 0)) {
        res.status(400).json({
          error: `Minimum transaksi untuk voucher ini adalah Rp${Number(
            voucher.minTransaction
          ).toLocaleString("id-ID")}.`
        });
        return;
      }
      const { discountAmount, finalPrice } = calculateVoucherDiscount(basePrice, {
        type: voucher.type,
        value: Number(voucher.value),
        minTransaction: Number(voucher.minTransaction || 0)
      });
      res.json({
        valid: true,
        voucherId: voucher.id,
        code: cleanCode,
        basePrice,
        discountAmount,
        finalPrice
      });
    }
  );
  app.post("/api/webhooks/payment-gateway", sensitiveLimiter, (req, res) => {
    const provider = String(req.headers["x-gateway-provider"] || "midtrans").toLowerCase();
    if (provider === "xendit") {
      const expectedToken = process.env.XENDIT_CALLBACK_TOKEN;
      const incomingToken = String(req.headers["x-callback-token"] || "");
      if (!expectedToken || !safeTimingEqual(incomingToken, expectedToken)) {
        res.status(401).json({ error: "Token webhook Xendit tidak valid." });
        return;
      }
      res.json({ received: true, verified: true, provider: "xendit" });
      return;
    }
    const serverKey = process.env.MIDTRANS_SERVER_KEY;
    const { order_id, status_code, gross_amount, signature_key } = req.body || {};
    if (!serverKey || !order_id || !status_code || !gross_amount || !signature_key) {
      res.status(401).json({ error: "Signature webhook payment gateway tidak valid." });
      return;
    }
    const expectedSig = crypto.createHash("sha512").update(`${order_id}${status_code}${gross_amount}${serverKey}`).digest("hex");
    if (!safeTimingEqual(String(signature_key), expectedSig)) {
      res.status(403).json({ error: "Verifikasi tanda tangan Midtrans gagal." });
      return;
    }
    res.json({ received: true, verified: true, provider: "midtrans", order_id });
  });
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output not found.");
      }
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`ERKA ACADEMY server listening on http://0.0.0.0:${PORT}`);
  });
}
createServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
