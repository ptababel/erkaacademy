# ERKA ACADEMY — CAT CPNS & Try Out SKD

**Tagline:** *Persiapkan Dirimu, Wujudkan ASN Impianmu*

Platform SaaS latihan simulasi ujian Computer Assisted Test (CAT) CPNS & Seleksi Kompetensi Dasar (SKD) berbasis **React, TypeScript, Tailwind CSS, Express (Node.js), Firebase Authentication, Cloud Firestore, dan Firebase Storage**.

> **Disclaimer Platform Independen:** ERKA ACADEMY adalah platform latihan mandiri dan simulasi CAT CPNS independen. Aplikasi ini **bukan** aplikasi resmi Badan Kepegawaian Negara (BKN) atau instansi pemerintah manapun. Seluruh soal berbasis *Field Report (FR)* merupakan rekonstruksi edukatif berdasarkan kisi-kisi resmi dan pengalaman pembelajaran yang sah.

---

## Fitur Utama

1. **Antarmuka Ujian CAT Real-Time (110 Soal SKD)**
   - Header biru khas CAT dengan progress bar dan countdown timer `HH:MM:SS` yang disinkronkan dengan batas waktu server (`/api/exams/start-session`).
   - Grid navigasi nomor soal 6 kolom (`1–110`) dengan scrollbar independen dan 4 indikator status (Belum dijawab, Sudah dijawab, Soal aktif, Ragu-ragu).
   - Auto-save jawaban secara real-time ke Firestore + ketahanan refresh browser + modal konfirmasi ringkasan sebelum submit.
2. **Evaluasi Skor SKD & Pembahasan Lengkap**
   - Penilaian standar TWK (30 soal, benar +5), TIU (35 soal, benar +5), TKP (45 soal, bobot opsi 1–5) dan pemeriksaan ambang batas (*passing grade* simulasi).
   - Grafik perbandingan nilai vs passing grade, grafik radar penguasaan SKD, rincian bobot TKP, rekomendasi topik terlemah, filter pembahasan, dan cetak/ekspor PDF.
3. **Katalog Paket & Pembayaran**
   - Paket Gratis (Rp0), Paket FR Satuan (Rp10.000), Paket FR Bundling (Rp25.000), dan Paket FR Premium (Rp45.000) dengan model pembelian satu kali (*akses selamanya tanpa langganan*).
   - Validasi kode voucher server-side, transfer bank manual & QRIS dengan unggah bukti pembayaran, serta panel verifikasi admin yang atomik dan idempoten.
   - Endpoint webhook siap pakai (`/api/webhooks/payment-gateway`) untuk integrasi Midtrans / Xendit.
4. **Role-Based Access Control (RBAC)**
   - Tiga level akses: `USER`, `ADMIN`, dan `SUPER_ADMIN` yang dijaga di frontend, Express backend, dan `firestore.rules`.
   - Pemisahan kunci jawaban dan pembahasan pada koleksi terproteksi `question_answers_private`.
5. **Admin & Super Admin Panel**
   - Bank Soal lengkap dengan impor/ekspor massal Excel (`.xlsx` / `.csv`) serta unduh template.
   - Manajemen Try Out (dengan *versioning* paket soal), Manajemen Paket, Verifikasi Pembayaran, Voucher & Promo, Ranking Peserta, Laporan Keuangan + ekspor XLSX, Notifikasi, Pengaturan Website Dinamis, dan Audit Log.

---

## 1. Setup Firebase Project

1. Buka [Firebase Console](https://console.firebase.google.com/) dan pilih atau buat project Firebase (`dev-volt-xk4jk`).
2. Pastikan konfigurasi project pada `firebase-applet-config.json` sudah sesuai:
   - `projectId`
   - `appId`
   - `apiKey`
   - `authDomain`
   - `storageBucket`
   - `firestoreDatabaseId` (atau `(default)` jika menggunakan database default).

---

## 2. Mengaktifkan Google Sign-In & Email/Password Authentication

1. Di **Firebase Console** -> **Authentication** -> **Sign-in method**:
   - Aktifkan **Google** provider dan tentukan *Project support email*.
   - Aktifkan **Email/Password** provider agar pengguna dapat mendaftar, masuk, verifikasi email, dan reset kata sandi menggunakan email.
2. Buka **Authentication** -> **Settings** -> **Authorized domains**, lalu tambahkan:
   - `localhost` (untuk pengembangan lokal)
   - Domain Cloud Run / Vercel produksi Anda (misalnya `erka-academy.run.app` atau `erkaacademy.com`).

---

## 3. Setup Cloud Firestore & Deploy Rules + Indexes

1. Di **Firebase Console** -> **Firestore Database**, pastikan database aktif sesuai `firestoreDatabaseId` pada `firebase-applet-config.json`.
2. Validasi keamanan rules secara lokal sebelum deploy:
   ```bash
   npx eslint firestore.rules
   ```
3. Deploy `firestore.rules` dan `firestore.indexes.json` via Firebase CLI:
   ```bash
   firebase login
   firebase use <PROJECT_ID>
   firebase deploy --only firestore:rules,firestore:indexes
   ```

---

## 4. Setup Firebase Storage & Storage Rules

1. Di **Firebase Console** -> **Storage**, aktifkan Firebase Storage pada bucket `dev-volt-xk4jk.firebasestorage.app`.
2. Terapkan **Storage Security Rules** agar hanya gambar valid (`image/jpeg`, `image/png`, `image/webp`) maksimal 5 MB yang dapat diunggah oleh pengguna terautentikasi:
   ```text
   rules_version = '2';
   service firebase.storage {
     match /b/{bucket}/o {
       match /payment_proofs/{allPaths=**} {
         allow read: if request.auth != null;
         allow write: if request.auth != null
           && request.resource.size < 5 * 1024 * 1024
           && request.resource.contentType.matches('image/(jpeg|png|webp)');
       }
       match /question_images/{allPaths=**} {
         allow read: if true;
         allow write: if request.auth != null
           && request.resource.size < 5 * 1024 * 1024
           && request.resource.contentType.matches('image/(jpeg|png|webp)');
       }
     }
   }
   ```

---

## 5. Membuat Super Admin Pertama (`ptababel@gmail.com`)

Platform telah dikonfigurasi untuk melakukan *bootstrap* otomatis **Super Admin**:
1. Masuk menggunakan **Google Sign-In** dengan email **`ptababel@gmail.com`** (terverifikasi).
2. Saat login pertama kali, sistem otomatis:
   - Membuat dokumen profil pada koleksi `users/{uid}` dan menetapkan role `SUPER_ADMIN` pada `user_roles/{uid}`.
   - Melakukan inisialisasi awal bank soal 110 butir SKD (`questions` & `question_answers_private`), 4 paket penjualan (`packages`), 7 konfigurasi Try Out (`exams`), kategori (`categories`), voucher awal (`PEJUANGASN`), dan pengaturan website global (`app_settings/global`).
3. Role `ADMIN` untuk staf lain dapat diberikan langsung oleh `SUPER_ADMIN` melalui menu **Manajemen Administrator** di Panel Admin (tidak pernah dari form registrasi publik).

---

## 6. Environment Variables (`.env`)

Salin `.env.example` menjadi `.env` saat menjalankan secara mandiri:

```env
GEMINI_API_KEY="opsional_jika_menggunakan_fitur_ai"
APP_URL="https://domain-anda.com"
PORT=3000
EXAM_SESSION_SECRET="isi_dengan_string_acak_minimal_32_karakter_di_produksi"
MIDTRANS_SERVER_KEY=""
XENDIT_CALLBACK_TOKEN=""
```

> **Catatan Keamanan:** Jangan pernah menyimpan secret key (`EXAM_SESSION_SECRET`, `MIDTRANS_SERVER_KEY`, `XENDIT_CALLBACK_TOKEN`, atau service account key) di kode frontend (`VITE_*`). Seluruh secret hanya dibaca oleh server Express (`server.ts`).

---

## 7. Menjalankan Secara Lokal

```bash
npm install
npm run test    # atau: npx tsx --test src/utils/skdScoring.test.ts
npm run dev     # Menjalankan Express + Vite di http://localhost:3000
```

Build produksi:

```bash
npm run build
npm run start
```

---

## 8. Deployment ke Google Cloud Run

Aplikasi ini menggunakan arsitektur Express + Vite (`server.ts` -> `server.js`) yang mendengarkan `process.env.PORT || 3000`.

1. Pastikan `package.json` memiliki script `"build"` dan `"start": "NODE_ENV=production node server.js"`.
2. Deploy dari source menggunakan Google Cloud CLI:
   ```bash
   gcloud run deploy erka-academy \
     --source . \
     --platform managed \
     --region asia-southeast2 \
     --allow-unauthenticated \
     --set-env-vars NODE_ENV=production,EXAM_SESSION_SECRET="<SECRET_PRODUKSI>"
   ```
3. Tambahkan domain hasil deploy Cloud Run ke **Firebase Console -> Authentication -> Authorized domains**.

---

## 9. Kompatibilitas Deployment Vercel

Untuk deployment di **Vercel**:
- Output build frontend berada di `dist/` (`vite build`).
- Route API Express (`server.ts`: `/api/health`, `/api/server-time`, `/api/exams/start-session`, `/api/exams/verify-submit`, `/api/vouchers/validate`, `/api/webhooks/payment-gateway`) dapat diekspor sebagai Vercel Serverless Function pada `api/index.ts` atau dijalankan via adapter `@vercel/node` dengan rewrite `/api/(.*)` -> `/api/index.ts` pada `vercel.json`.
- Pastikan seluruh environment variable (`EXAM_SESSION_SECRET`, `MIDTRANS_SERVER_KEY`, `XENDIT_CALLBACK_TOKEN`) diatur di **Vercel Project Settings -> Environment Variables**.

---

## 10. Strategi Backup & Pemulihan Data

1. **Backup Berkala Firestore:** Aktifkan *Scheduled Backups* di Google Cloud Firestore ke bucket Cloud Storage (`gs://<project>-firestore-backups`) secara harian/mingguan:
   ```bash
   gcloud firestore export gs://<BACKUP_BUCKET>/$(date +%F) \
     --database="ai-studio-e85fc726-4bd5-456e-80ad-4beeb430ebd6"
   ```
2. **Ekspor Data Manual Admin:** Admin dan Super Admin juga dapat mengekspor Bank Soal ke `.xlsx` serta Laporan Transaksi ke `.xlsx` langsung dari dashboard untuk arsip offline.
3. **Pemulihan Data:** Gunakan `gcloud firestore import gs://<BACKUP_BUCKET>/<TANGGAL>` apabila diperlukan pemulihan database. Pembaruan kode aplikasi atau deploy ulang tidak akan menghapus data pengguna maupun riwayat transaksi di Firestore.
