import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  browserLocalPersistence,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage, ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export const isFirebaseConfigured = Boolean(
  firebaseConfig?.projectId &&
    firebaseConfig.projectId !== 'remixed-project-id' &&
    firebaseConfig.apiKey
);

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
storage.maxUploadRetryTime = 6000;
storage.maxOperationRetryTime = 6000;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

setPersistence(auth, browserLocalPersistence).catch(() => {
  // Fallback handled by Firebase SDK
});

export { firebaseConfig };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionChecked = false;
export async function testConnection(): Promise<{ ok: boolean; offline: boolean; message?: string }> {
  if (connectionChecked) return { ok: true, offline: false };
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    connectionChecked = true;
    return { ok: true, offline: false };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { ok: false, offline: true, message: 'Koneksi ke Firestore gagal (client offline).' };
    }
    connectionChecked = true;
    return { ok: true, offline: false };
  }
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export function validateUploadFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return 'Format file harus berupa JPG, PNG, atau WEBP.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'Ukuran file maksimal 5 MB.';
  }
  return null;
}

async function compressImageToDataUrl(
  file: File,
  maxDim = 960,
  maxChars = 380000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const renderAtScale = (dimLimit: number, quality: number) => {
          const canvas = document.createElement('canvas');
          let { width, height } = img;
          if (width > dimLimit || height > dimLimit) {
            if (width > height) {
              height = Math.round((height * dimLimit) / width);
              width = dimLimit;
            } else {
              width = Math.round((width * dimLimit) / height);
              height = dimLimit;
            }
          }
          canvas.width = Math.max(1, width);
          canvas.height = Math.max(1, height);
          const ctx = canvas.getContext('2d');
          if (!ctx) return String(reader.result);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const webpUrl = canvas.toDataURL('image/webp', quality);
          if (webpUrl.startsWith('data:image/webp')) {
            return webpUrl;
          }
          return canvas.toDataURL('image/jpeg', quality);
        };

        let currentDim = maxDim;
        let currentQuality = 0.88;
        let dataUrl = renderAtScale(currentDim, currentQuality);

        // Iteratively step down if fallback data URL exceeds Firestore field ceiling
        while (dataUrl.length > maxChars && (currentQuality > 0.5 || currentDim > 360)) {
          if (currentQuality > 0.55) {
            currentQuality = Math.max(0.5, currentQuality - 0.14);
          } else {
            currentDim = Math.max(360, Math.round(currentDim * 0.75));
          }
          dataUrl = renderAtScale(currentDim, currentQuality);
        }

        if (dataUrl.length > maxChars) {
          reject(new Error('Ukuran gambar terlalu besar setelah dikompresi. Gunakan gambar lebih kecil atau URL gambar.'));
          return;
        }
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('Gagal memproses gambar.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadImageAsset(
  file: File,
  folder: 'payment_proofs' | 'question_images' | 'branding',
  options?: { maxDim?: number; maxChars?: number }
): Promise<{ url: string; storageMode: 'firebase_storage' | 'compressed_fallback' }> {
  const validationErr = validateUploadFile(file);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const maxDim = options?.maxDim ?? 960;
  const maxChars = options?.maxChars ?? 380000;

  try {
    const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const storageRef = ref(storage, `${folder}/${safeName}`);
    const uploadTask = (async () => {
      await uploadBytes(storageRef, file, { contentType: file.type });
      return await getDownloadURL(storageRef);
    })();
    const timeoutTask = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('Firebase Storage timeout')), 6000);
    });
    const url = await Promise.race([uploadTask, timeoutTask]);
    return { url, storageMode: 'firebase_storage' };
  } catch {
    // Graceful fallback if Firebase Storage bucket or CORS is not yet configured
    const compressedUrl = await compressImageToDataUrl(file, maxDim, maxChars);
    return { url: compressedUrl, storageMode: 'compressed_fallback' };
  }
}
