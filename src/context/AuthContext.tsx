import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../lib/firebase';
import {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  DEFAULT_APP_SETTINGS,
  DEFAULT_CATEGORIES,
  DEFAULT_EXAMS,
  DEFAULT_PACKAGES,
  DEFAULT_VOUCHERS,
  SEED_QUESTIONS_110,
} from '../data/seedData';
import type {
  AppSettings,
  ExamConfig,
  PackageItem,
  TestimonialItem,
  UserEntitlement,
  UserProfile,
  UserRoleType,
} from '../types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  role: UserRoleType;
  authReady: boolean;
  dbOffline: boolean;
  entitlements: UserEntitlement[];
  appSettings: AppSettings;
  packages: PackageItem[];
  exams: ExamConfig[];
  testimonials: TestimonialItem[];
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (
    fullName: string,
    email: string,
    password: string,
    whatsapp?: string
  ) => Promise<void>;
  sendResetPassword: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<void>;
  logout: () => Promise<void>;
  updateProfileData: (data: {
    fullName: string;
    whatsapp?: string;
    targetAgency?: string;
  }) => Promise<void>;
  getIdToken: () => Promise<string | null>;
  hasExamAccess: (exam: ExamConfig) => boolean;
  hasPackageAccess: (packageId: string) => boolean;
  seedInitialPlatformData: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserRoleType>('USER');
  const [authReady, setAuthReady] = useState(false);
  const [dbOffline, setDbOffline] = useState(false);

  const [entitlements, setEntitlements] = useState<UserEntitlement[]>([]);
  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [packages, setPackages] = useState<PackageItem[]>(DEFAULT_PACKAGES);
  const [exams, setExams] = useState<ExamConfig[]>(DEFAULT_EXAMS);
  const [testimonials, setTestimonials] = useState<TestimonialItem[]>([]);

  useEffect(() => {
    testConnection().then((res) => {
      if (res.offline) setDbOffline(true);
    });
  }, []);

  // Public catalog listeners (packages, exams, app_settings, published testimonials)
  useEffect(() => {
    const unsubSettings = onSnapshot(
      doc(db, 'app_settings', 'global'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<AppSettings>;
          const resolvedQris =
            !data.qrisImageUrl ||
            data.qrisImageUrl === '/src/assets/images/qris_erka_sample_1795767321666.jpg'
              ? DEFAULT_APP_SETTINGS.qrisImageUrl
              : data.qrisImageUrl;
          setAppSettings({
            ...DEFAULT_APP_SETTINGS,
            ...data,
            qrisImageUrl: resolvedQris,
          });
        }
      },
      () => {
        // Fallback to default settings if not yet initialized
      }
    );

    const unsubPackages = onSnapshot(
      query(collection(db, 'packages'), where('isActive', '==', true)),
      (snap) => {
        if (!snap.empty) {
          const list = snap.docs
            .map((d) => {
              const pkg = d.data() as PackageItem;
              if (pkg.id === 'pkg_gratis' && pkg.maxAttempts === 1) {
                return {
                  ...pkg,
                  maxAttempts: 3,
                  bonusList: (pkg.bonusList || []).map((b) =>
                    b === 'Maksimal 1x pengerjaan' ? 'Maksimal 3x pengerjaan' : b
                  ),
                };
              }
              return pkg;
            })
            .sort((a, b) => (a.orderIndex ?? 99) - (b.orderIndex ?? 99));
          setPackages(list);
        }
      },
      () => {
        // Keep defaults until seeded
      }
    );

    const unsubExams = onSnapshot(
      query(collection(db, 'exams'), where('status', '==', 'published')),
      async (snap) => {
        if (!snap.empty) {
          const list = snap.docs.map((d) => {
            const ex = d.data() as ExamConfig;
            if (ex.id === 'exam_gratis_1' && ex.maxAttempts === 1) {
              return { ...ex, maxAttempts: 3 };
            }
            return ex;
          });
          const hasAkbar = list.some((e) => e.id === 'exam_tryout_akbar_2026');
          if (!hasAkbar) {
            const defaultAkbar = DEFAULT_EXAMS.find((e) => e.id === 'exam_tryout_akbar_2026');
            if (defaultAkbar) {
              const akbarSnap = await getDoc(doc(db, 'exams', 'exam_tryout_akbar_2026')).catch(
                () => null
              );
              if (!akbarSnap || !akbarSnap.exists()) {
                list.unshift(defaultAkbar);
              }
            }
          }
          setExams(list);
        }
      },
      () => {
        // Keep defaults until seeded
      }
    );

    const unsubTestimonials = onSnapshot(
      query(collection(db, 'testimonials'), where('isPublished', '==', true)),
      (snap) => {
        setTestimonials(snap.docs.map((d) => d.data() as TestimonialItem));
      },
      () => {}
    );

    return () => {
      unsubSettings();
      unsubPackages();
      unsubExams();
      unsubTestimonials();
    };
  }, []);

  const seedInitialPlatformData = useCallback(async () => {
    try {
      const existingPkg = await getDocs(collection(db, 'packages'));
      if (existingPkg.empty) {
        const batch = writeBatch(db);
        for (const cat of DEFAULT_CATEGORIES) {
          batch.set(doc(db, 'categories', cat.id), cat);
        }
        for (const pkg of DEFAULT_PACKAGES) {
          batch.set(doc(db, 'packages', pkg.id), {
            ...pkg,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const ex of DEFAULT_EXAMS) {
          batch.set(doc(db, 'exams', ex.id), {
            ...ex,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const v of DEFAULT_VOUCHERS) {
          batch.set(doc(db, 'vouchers', v.id), {
            ...v,
            createdAt: serverTimestamp(),
          });
        }
        batch.set(doc(db, 'app_settings', 'global'), {
          ...DEFAULT_APP_SETTINGS,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } else {
        const akbarDefault = DEFAULT_EXAMS.find((e) => e.id === 'exam_tryout_akbar_2026');
        if (akbarDefault) {
          const akbarDoc = await getDoc(doc(db, 'exams', akbarDefault.id));
          if (!akbarDoc.exists()) {
            await setDoc(doc(db, 'exams', akbarDefault.id), {
              ...akbarDefault,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      const existingQ = await getDocs(collection(db, 'questions'));
      if (existingQ.empty) {
        // Commit 110 public + private question docs in safe batches of 100 writes
        const chunkSize = 50;
        for (let i = 0; i < SEED_QUESTIONS_110.length; i += chunkSize) {
          const slice = SEED_QUESTIONS_110.slice(i, i + chunkSize);
          const qBatch = writeBatch(db);
          for (const item of slice) {
            const { privateAnswer, ...pubData } = item;
            qBatch.set(doc(db, 'questions', pubData.id), {
              ...pubData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            if (privateAnswer) {
              qBatch.set(doc(db, 'question_answers_private', pubData.id), {
                ...privateAnswer,
                updatedAt: serverTimestamp(),
              });
            }
          }
          await qBatch.commit();
        }
      }
    } catch (err) {
      console.warn('Seed data skipped or pending permissions:', err);
    }
  }, []);

  // Auth listener & profile/role sync
  useEffect(() => {
    let unsubEntitlements: (() => void) | null = null;
    let unsubProfile: (() => void) | null = null;
    let unsubRole: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubEntitlements) {
        unsubEntitlements();
        unsubEntitlements = null;
      }
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }
      if (unsubRole) {
        unsubRole();
        unsubRole = null;
      }

      setUser(firebaseUser);
      if (!firebaseUser) {
        setProfile(null);
        setRole('USER');
        setEntitlements([]);
        setAuthReady(true);
        return;
      }

      const uid = firebaseUser.uid;
      const isBootstrapAdmin =
        firebaseUser.email?.toLowerCase() === BOOTSTRAP_SUPER_ADMIN_EMAIL.toLowerCase() &&
        firebaseUser.emailVerified;

      try {
        const userRef = doc(db, 'users', uid);
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
          const newProfile: UserProfile = {
            uid,
            fullName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Peserta SKD',
            email: firebaseUser.email || '',
            photoURL: firebaseUser.photoURL || '',
            whatsapp: '',
            status: 'active',
          };
          await setDoc(userRef, {
            ...newProfile,
            createdAt: serverTimestamp(),
            lastLoginAt: serverTimestamp(),
          });
        } else {
          await updateDoc(userRef, {
            lastLoginAt: serverTimestamp(),
            photoURL: firebaseUser.photoURL || userSnap.data().photoURL || '',
          });
        }

        const roleRef = doc(db, 'user_roles', uid);
        const roleSnap = await getDoc(roleRef);
        const targetDefaultRole: UserRoleType = isBootstrapAdmin ? 'SUPER_ADMIN' : 'USER';
        if (!roleSnap.exists()) {
          await setDoc(roleRef, {
            uid,
            role: targetDefaultRole,
            updatedAt: serverTimestamp(),
            updatedBy: 'system_init',
          });
          setRole(targetDefaultRole);
        } else {
          const currentRole = (roleSnap.data().role as UserRoleType) || 'USER';
          if (isBootstrapAdmin && currentRole !== 'SUPER_ADMIN') {
            await updateDoc(roleRef, {
              role: 'SUPER_ADMIN',
              updatedAt: serverTimestamp(),
              updatedBy: 'bootstrap_super_admin',
            });
            setRole('SUPER_ADMIN');
          } else {
            setRole(currentRole);
          }
        }

        if (isBootstrapAdmin || (roleSnap.exists() && roleSnap.data().role === 'SUPER_ADMIN')) {
          seedInitialPlatformData();
        }
      } catch (err) {
        console.warn('Error initializing user profile/role:', err);
      }

      unsubProfile = onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) setProfile(snap.data() as UserProfile);
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
      );

      unsubRole = onSnapshot(
        doc(db, 'user_roles', uid),
        (snap) => {
          if (snap.exists()) {
            const dbRole = (snap.data().role as UserRoleType) || 'USER';
            setRole(isBootstrapAdmin ? 'SUPER_ADMIN' : dbRole);
          } else if (isBootstrapAdmin) {
            setRole('SUPER_ADMIN');
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `user_roles/${uid}`)
      );

      unsubEntitlements = onSnapshot(
        query(collection(db, 'user_entitlements'), where('userId', '==', uid)),
        (snap) => {
          setEntitlements(snap.docs.map((d) => d.data() as UserEntitlement));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'user_entitlements')
      );

      setAuthReady(true);
    });

    return () => {
      unsubAuth();
      if (unsubEntitlements) unsubEntitlements();
      if (unsubProfile) unsubProfile();
      if (unsubRole) unsubRole();
    };
  }, [seedInitialPlatformData]);

  const loginWithGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const loginWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const registerWithEmail = async (
    fullName: string,
    email: string,
    password: string,
    whatsapp?: string
  ) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await updateProfile(cred.user, { displayName: fullName.trim() });
    await sendEmailVerification(cred.user);
    await setDoc(doc(db, 'users', cred.user.uid), {
      uid: cred.user.uid,
      fullName: fullName.trim(),
      email: email.trim(),
      photoURL: '',
      whatsapp: (whatsapp || '').trim(),
      status: 'active',
      createdAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'user_roles', cred.user.uid), {
      uid: cred.user.uid,
      role: 'USER',
      updatedAt: serverTimestamp(),
      updatedBy: 'self_registration',
    });
  };

  const sendResetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const resendVerificationEmail = async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const refreshAuthUser = async () => {
    if (auth.currentUser) {
      await reload(auth.currentUser);
      setUser({ ...auth.currentUser });
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  const updateProfileData = async (data: {
    fullName: string;
    whatsapp?: string;
    targetAgency?: string;
  }) => {
    if (!user) return;
    try {
      const payload: Record<string, unknown> = {
        fullName: data.fullName.trim(),
        whatsapp: (data.whatsapp || '').trim(),
        lastLoginAt: serverTimestamp(),
      };
      if (data.targetAgency !== undefined) {
        payload.targetAgency = data.targetAgency.trim().slice(0, 120);
      }
      await updateDoc(doc(db, 'users', user.uid), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  const getIdToken = async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  };

  const hasPackageAccess = (packageId: string): boolean => {
    if (role === 'ADMIN' || role === 'SUPER_ADMIN') return true;
    return entitlements.some((e) => e.packageId === packageId);
  };

  const hasExamAccess = (exam: ExamConfig): boolean => {
    if (exam.isFree || role === 'ADMIN' || role === 'SUPER_ADMIN') return true;
    return entitlements.some(
      (e) =>
        e.packageId === exam.packageId ||
        (Array.isArray(e.examIds) && e.examIds.includes(exam.id))
    );
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role,
        authReady,
        dbOffline,
        entitlements,
        appSettings,
        packages,
        exams,
        testimonials,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        sendResetPassword,
        resendVerificationEmail,
        refreshAuthUser,
        logout,
        updateProfileData,
        getIdToken,
        hasExamAccess,
        hasPackageAccess,
        seedInitialPlatformData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
