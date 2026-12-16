import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json';
import {
  calculateVoucherDiscount,
  evaluateSkdAttempt,
  isAttemptExpired,
} from './src/utils/skdScoring';
import { DEFAULT_EXAMS, DEFAULT_PACKAGES, DEFAULT_VOUCHERS, SEED_QUESTIONS_110 } from './src/data/seedData';
import type { OptionLetter, QuestionPrivateAnswer, QuestionPublic } from './src/types';

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const hasValidProjectId =
  Boolean(firebaseConfig?.projectId) &&
  firebaseConfig.projectId !== 'remixed-project-id';

const adminApp = hasValidProjectId
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseConfig.projectId })
  : null;

interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
  rawIdToken?: string;
}

function signHmac(payload: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!adminApp) {
    res.status(503).json({ error: 'Firebase project belum dikonfigurasi pada server.' });
    return;
  }
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token otentikasi diperlukan.' });
    return;
  }
  const idToken = header.slice(7).trim();
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    req.user = decoded;
    req.rawIdToken = idToken;
    next();
  } catch {
    res.status(401).json({ error: 'Sesi otentikasi tidak valid atau telah kedaluwarsa.' });
  }
}

async function fetchFirestoreDocWithUserToken(
  collectionPath: string,
  docId: string,
  idToken: string
): Promise<Record<string, any> | null> {
  if (!hasValidProjectId || !idToken) return null;
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const safePath = `${encodeURIComponent(collectionPath)}/${encodeURIComponent(docId)}`;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/${safePath}`;

  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { fields?: Record<string, any> };
    if (!json.fields) return null;
    return decodeFirestoreFields(json.fields);
  } catch {
    return null;
  }
}

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(decodeFirestoreValue);
  }
  if ('mapValue' in val) {
    return decodeFirestoreFields(val.mapValue.fields || {});
  }
  return undefined;
}

function decodeFirestoreFields(fields: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = [
    process.env.APP_URL,
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ].filter(Boolean) as string[];

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.some((o) => origin.startsWith(o)) || origin.endsWith('.run.app')) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: false,
    })
  );

  app.use(express.json({ limit: '1mb' }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 90,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Terlalu banyak permintaan. Silakan coba beberapa saat lagi.' },
  });

  const sensitiveLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Batas permintaan endpoint sensitif tercapai. Tunggu 1 menit.' },
  });

  app.use('/api', apiLimiter);

  // Health & authoritative server time
  app.get('/api/health', (_req: Request, res: Response) => {
    const now = Date.now();
    res.json({
      ok: true,
      serverTimeMs: now,
      timezone: 'Asia/Jakarta',
      projectId: firebaseConfig.projectId,
    });
  });

  app.get('/api/server-time', (_req: Request, res: Response) => {
    const now = Date.now();
    res.json({
      serverTimeMs: now,
      wibFormatted: new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        dateStyle: 'medium',
        timeStyle: 'medium',
      }).format(new Date(now)),
    });
  });

  // Start authoritative CAT exam session with HMAC-signed deadline
  app.post(
    '/api/exams/start-session',
    sensitiveLimiter,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user?.uid;
      const { examId, attemptId } = req.body || {};
      if (!uid || typeof examId !== 'string' || typeof attemptId !== 'string') {
        res.status(400).json({ error: 'Parameter examId dan attemptId wajib valid.' });
        return;
      }

      let durationMinutes = 100;
      const fsExam = req.rawIdToken
        ? await fetchFirestoreDocWithUserToken('exams', examId, req.rawIdToken)
        : null;
      const fallbackExam = DEFAULT_EXAMS.find((e) => e.id === examId);

      const startAtMs =
        typeof fsExam?.startAtMs === 'number'
          ? fsExam.startAtMs
          : typeof fallbackExam?.startAtMs === 'number'
            ? fallbackExam.startAtMs
            : null;
      const endAtMs =
        typeof fsExam?.endAtMs === 'number'
          ? fsExam.endAtMs
          : typeof fallbackExam?.endAtMs === 'number'
            ? fallbackExam.endAtMs
            : null;

      const now = Date.now();
      if (startAtMs && now < startAtMs) {
        res.status(403).json({
          error: 'Try Out Akbar belum dibuka. Silakan akses sesuai jadwal resmi WIB.',
          locked: true,
          startAtMs,
          endAtMs,
        });
        return;
      }
      if (endAtMs && now > endAtMs) {
        res.status(403).json({
          error: 'Periode pelaksanaan Try Out telah berakhir.',
          locked: true,
          startAtMs,
          endAtMs,
        });
        return;
      }

      if (fsExam && typeof fsExam.durationMinutes === 'number') {
        durationMinutes = Math.min(300, Math.max(5, fsExam.durationMinutes));
      } else if (fallbackExam) {
        durationMinutes = fallbackExam.durationMinutes;
      }

      const startedAtMs = now;
      const deadlineAtMs = startedAtMs + durationMinutes * 60 * 1000;
      const payload = `${uid}:${attemptId}:${examId}:${startedAtMs}:${deadlineAtMs}`;
      const sessionSignature = signHmac(payload);

      res.json({
        startedAtMs,
        deadlineAtMs,
        durationMinutes,
        sessionSignature,
      });
    }
  );

  // Server-side exam scoring & deadline enforcement
  app.post(
    '/api/exams/verify-submit',
    sensitiveLimiter,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.user?.uid;
      const {
        attemptId,
        examId,
        startedAtMs,
        deadlineAtMs,
        sessionSignature,
        answers,
        questionIds,
        autoSubmitted,
      } = req.body || {};

      if (
        !uid ||
        typeof attemptId !== 'string' ||
        typeof examId !== 'string' ||
        typeof startedAtMs !== 'number' ||
        typeof deadlineAtMs !== 'number'
      ) {
        res.status(400).json({ error: 'Payload pengiriman ujian tidak lengkap.' });
        return;
      }

      if (typeof sessionSignature === 'string' && sessionSignature.length > 0) {
        const expected = signHmac(`${uid}:${attemptId}:${examId}:${startedAtMs}:${deadlineAtMs}`);
        if (!safeTimingEqual(sessionSignature, expected)) {
          res.status(403).json({ error: 'Tanda tangan sesi ujian tidak valid.' });
          return;
        }
      }

      const now = Date.now();
      const graceMs = autoSubmitted ? 60_000 : 20_000;
      if (isAttemptExpired(deadlineAtMs, now, graceMs)) {
        res.status(409).json({
          error: 'Batas waktu ujian pada server telah berakhir. Perubahan jawaban ditolak.',
          expired: true,
        });
        return;
      }

      const fsExam = req.rawIdToken
        ? await fetchFirestoreDocWithUserToken('exams', examId, req.rawIdToken)
        : null;
      const fallbackExam = DEFAULT_EXAMS.find((e) => e.id === examId);
      const passingGradeTwk = Number(fsExam?.passingGradeTwk ?? fallbackExam?.passingGradeTwk ?? 65);
      const passingGradeTiu = Number(fsExam?.passingGradeTiu ?? fallbackExam?.passingGradeTiu ?? 80);
      const passingGradeTkp = Number(fsExam?.passingGradeTkp ?? fallbackExam?.passingGradeTkp ?? 166);

      const qIds: string[] = Array.isArray(questionIds)
        ? questionIds.filter((id): id is string => typeof id === 'string')
        : [];

      const seedMap = new Map(SEED_QUESTIONS_110.map((q) => [q.id, q]));
      const publicList: QuestionPublic[] = [];
      const privMap: Record<string, QuestionPrivateAnswer> = {};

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
              fetchFirestoreDocWithUserToken('questions', qid, req.rawIdToken),
              fetchFirestoreDocWithUserToken('question_answers_private', qid, req.rawIdToken),
            ]);
            return { qid, qDoc, pDoc, seed };
          })
        );

        for (const { qid, qDoc, pDoc, seed } of fetched) {
          if (qDoc) {
            publicList.push(qDoc as unknown as QuestionPublic);
          } else if (seed) {
            publicList.push(seed);
          }

          if (pDoc) {
            privMap[qid] = pDoc as unknown as QuestionPrivateAnswer;
          } else if (seed?.privateAnswer) {
            privMap[qid] = seed.privateAnswer;
          }
        }
      }

      const safeAnswers: Record<string, OptionLetter | ''> = {};
      if (answers && typeof answers === 'object') {
        for (const [k, v] of Object.entries(answers)) {
          if (v === 'A' || v === 'B' || v === 'C' || v === 'D' || v === 'E' || v === '') {
            safeAnswers[k] = v;
          }
        }
      }

      const summary = evaluateSkdAttempt(publicList, privMap, safeAnswers, {
        passingGradeTwk,
        passingGradeTiu,
        passingGradeTkp,
      });

      const durationSeconds = Math.max(
        1,
        Math.min(
          Math.floor((deadlineAtMs - startedAtMs) / 1000),
          Math.floor((Math.min(now, deadlineAtMs) - startedAtMs) / 1000)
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
        resultDigest,
      });
    }
  );

  // Server-side voucher validation & final price calculation
  app.post(
    '/api/vouchers/validate',
    sensitiveLimiter,
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const { code, packageId } = req.body || {};
      if (typeof code !== 'string' || typeof packageId !== 'string') {
        res.status(400).json({ error: 'Kode voucher dan ID paket wajib diisi.' });
        return;
      }

      const cleanCode = code.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{2,40}$/.test(cleanCode)) {
        res.status(400).json({ error: 'Format kode voucher tidak valid.' });
        return;
      }

      const fsPkg = req.rawIdToken
        ? await fetchFirestoreDocWithUserToken('packages', packageId, req.rawIdToken)
        : null;
      const pkg = (fsPkg as any) || DEFAULT_PACKAGES.find((p) => p.id === packageId);
      if (!pkg) {
        res.status(404).json({ error: 'Paket tidak ditemukan.' });
        return;
      }

      const basePrice = Number(pkg.promoPrice ?? pkg.normalPrice ?? 0);

      // Lookup voucher by deterministic ID or code in Firestore
      const fsVoucher = req.rawIdToken
        ? await fetchFirestoreDocWithUserToken('vouchers', `v_${cleanCode.toLowerCase()}`, req.rawIdToken)
        : null;
      const voucher =
        (fsVoucher as any) || DEFAULT_VOUCHERS.find((v) => v.code.toUpperCase() === cleanCode);

      if (!voucher || !voucher.isActive) {
        res.status(404).json({ error: 'Kode voucher tidak ditemukan atau sudah tidak aktif.' });
        return;
      }

      if (voucher.validUntil) {
        const expDate = new Date(`${voucher.validUntil}T23:59:59+07:00`);
        if (Date.now() > expDate.getTime()) {
          res.status(400).json({ error: 'Masa berlaku voucher telah berakhir.' });
          return;
        }
      }

      if (typeof voucher.maxQuota === 'number' && voucher.usedCount >= voucher.maxQuota) {
        res.status(400).json({ error: 'Kuota penggunaan voucher telah habis.' });
        return;
      }

      if (
        Array.isArray(voucher.applicablePackageIds) &&
        voucher.applicablePackageIds.length > 0 &&
        !voucher.applicablePackageIds.includes(packageId)
      ) {
        res.status(400).json({ error: 'Voucher tidak berlaku untuk paket yang dipilih.' });
        return;
      }

      if (basePrice < (voucher.minTransaction || 0)) {
        res.status(400).json({
          error: `Minimum transaksi untuk voucher ini adalah Rp${Number(
            voucher.minTransaction
          ).toLocaleString('id-ID')}.`,
        });
        return;
      }

      const { discountAmount, finalPrice } = calculateVoucherDiscount(basePrice, {
        type: voucher.type,
        value: Number(voucher.value),
        minTransaction: Number(voucher.minTransaction || 0),
      });

      res.json({
        valid: true,
        voucherId: voucher.id,
        code: cleanCode,
        basePrice,
        discountAmount,
        finalPrice,
      });
    }
  );

  // Payment gateway webhook architecture (Midtrans / Xendit signature verification)
  app.post('/api/webhooks/payment-gateway', sensitiveLimiter, (req: Request, res: Response) => {
    const provider = String(req.headers['x-gateway-provider'] || 'midtrans').toLowerCase();
    if (provider === 'xendit') {
      const expectedToken = process.env.XENDIT_CALLBACK_TOKEN;
      const incomingToken = String(req.headers['x-callback-token'] || '');
      if (!expectedToken || !safeTimingEqual(incomingToken, expectedToken)) {
        res.status(401).json({ error: 'Token webhook Xendit tidak valid.' });
        return;
      }
      res.json({ received: true, verified: true, provider: 'xendit' });
      return;
    }

    // Midtrans SHA-512 signature verification
    const serverKey = process.env.MIDTRANS_SERVER_KEY;
    const { order_id, status_code, gross_amount, signature_key } = req.body || {};
    if (!serverKey || !order_id || !status_code || !gross_amount || !signature_key) {
      res.status(401).json({ error: 'Signature webhook payment gateway tidak valid.' });
      return;
    }
    const expectedSig = crypto
      .createHash('sha512')
      .update(`${order_id}${status_code}${gross_amount}${serverKey}`)
      .digest('hex');
    if (!safeTimingEqual(String(signature_key), expectedSig)) {
      res.status(403).json({ error: 'Verifikasi tanda tangan Midtrans gagal.' });
      return;
    }

    res.json({ received: true, verified: true, provider: 'midtrans', order_id });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ERKA ACADEMY server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
