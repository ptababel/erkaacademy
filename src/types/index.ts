export type UserRoleType = 'USER' | 'ADMIN' | 'SUPER_ADMIN';

export type CategoryCode = 'TWK' | 'TIU' | 'TKP';
export type OptionLetter = 'A' | 'B' | 'C' | 'D' | 'E';
export type DifficultyLevel = 'Mudah' | 'Sedang' | 'Sulit';
export type TransactionStatus =
  | 'Pending Payment'
  | 'Waiting Verification'
  | 'Paid'
  | 'Rejected'
  | 'Expired'
  | 'Refunded';

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  photoURL?: string;
  whatsapp?: string;
  targetAgency?: string;
  status: 'active' | 'suspended';
  createdAt?: any;
  lastLoginAt?: any;
}

export interface UserRoleDoc {
  uid: string;
  role: UserRoleType;
  updatedAt?: any;
  updatedBy?: string;
}

export interface PackageItem {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  examCountLabel: string;
  normalPrice: number;
  promoPrice: number;
  tryOutIds: string[];
  bonusList: string[];
  maxAttempts: number; // 0 = unlimited
  validityDays: number | null; // null = selamanya
  isLifetime: boolean;
  isActive: boolean;
  isFeatured: boolean;
  promoLabel?: string;
  badgeText?: string;
  orderIndex: number;
  thumbnailUrl?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface ExamConfig {
  id: string;
  title: string;
  description: string;
  thumbnailUrl?: string;
  examType: 'SKD_GRATIS' | 'SKD_FR' | 'SKD_REGULER' | 'SKD_AKBAR';
  year: number;
  packageId: string;
  questionIds: string[];
  durationMinutes: number;
  totalQuestions: number;
  twkCount: number;
  tiuCount: number;
  tkpCount: number;
  passingGradeTwk: number;
  passingGradeTiu: number;
  passingGradeTkp: number;
  isFree: boolean;
  maxAttempts: number; // 0 = unlimited
  startAtMs?: number | null;
  endAtMs?: number | null;
  requireTargetAgency?: boolean;
  allowDiscussion: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  status: 'draft' | 'published';
  version: number;
  createdAt?: any;
  updatedAt?: any;
}

export interface QuestionPublic {
  id: string;
  category: CategoryCode;
  subcategory: string;
  prompt: string;
  imageUrl?: string;
  tableData?: string;
  formulaText?: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  optionE: string;
  optionAImageUrl?: string;
  optionBImageUrl?: string;
  optionCImageUrl?: string;
  optionDImageUrl?: string;
  optionEImageUrl?: string;
  difficulty: DifficultyLevel;
  tags: string[];
  status: 'draft' | 'published' | 'archived';
  isFreeDrilling?: boolean;
  examIds?: string[];
  createdAt?: any;
  updatedAt?: any;
  createdBy?: string;
}

export interface QuestionPrivateAnswer {
  questionId: string;
  category: CategoryCode;
  correctAnswer: OptionLetter;
  weightA?: number;
  weightB?: number;
  weightC?: number;
  weightD?: number;
  weightE?: number;
  explanation: string;
  quickTip?: string;
  reference?: string;
  isFreeDrilling?: boolean;
  examId?: string;
  examIds?: string[];
  updatedAt?: any;
}

export interface QuestionCombined extends QuestionPublic {
  privateAnswer?: QuestionPrivateAnswer;
}

export interface CategoryItem {
  id: string;
  code: CategoryCode;
  name: string;
  subcategories: string[];
  defaultQuestionCount: number;
  defaultPassingGrade: number;
}

export interface UserEntitlement {
  id: string;
  userId: string;
  packageId: string;
  packageTitle: string;
  examIds: string[];
  isLifetime: boolean;
  maxAttempts: number;
  transactionId?: string;
  grantedAt?: any;
  grantedBy?: string;
}

export interface TransactionItem {
  id: string;
  invoiceCode: string;
  userId: string;
  userName: string;
  userEmail: string;
  packageId: string;
  packageTitle: string;
  basePrice: number;
  discountAmount: number;
  voucherCode?: string;
  finalPrice: number;
  paymentMethod: 'TRANSFER_BANK' | 'QRIS' | 'GATEWAY' | 'FREE_VOUCHER';
  status: TransactionStatus;
  paymentProofId?: string;
  verifiedBy?: string;
  verifiedAt?: any;
  rejectionReason?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface PaymentProof {
  id: string;
  transactionId: string;
  userId: string;
  imageUrl: string;
  senderName: string;
  bankName: string;
  transferAmount: number;
  notes?: string;
  uploadedAt?: any;
}

export interface ExamAttempt {
  id: string;
  userId: string;
  userName: string;
  targetAgency?: string;
  examId: string;
  examTitle: string;
  examVersion: number;
  packageId: string;
  attemptNumber: number;
  status: 'in_progress' | 'completed' | 'expired';
  startedAtMs: number;
  deadlineAtMs: number;
  submittedAtMs?: number;
  currentIndex: number;
  answeredCount: number;
  answers: Record<string, OptionLetter | ''>;
  flaggedIds: string[];
  questionOrder: string[];
  createdAt?: any;
  updatedAt?: any;
}

export interface ExamResult {
  id: string;
  attemptId: string;
  userId: string;
  userName: string;
  targetAgency?: string;
  examId: string;
  examTitle: string;
  packageId: string;
  attemptNumber: number;
  isFirstValidAttempt: boolean;
  twkScore: number;
  tiuScore: number;
  tkpScore: number;
  totalScore: number;
  passingGradeTwk: number;
  passingGradeTiu: number;
  passingGradeTkp: number;
  passedPassingGrade: boolean;
  twkCorrect: number;
  twkWrong: number;
  tiuCorrect: number;
  tiuWrong: number;
  unansweredCount: number;
  tkpWeightBreakdown: Record<string, number>;
  weakTopics: { category: CategoryCode; subcategory: string; accuracy: number }[];
  durationSeconds: number;
  completedAt?: any;
  createdAt?: any;
}

export interface LeaderboardEntry {
  id: string;
  examId: string;
  examTitle: string;
  packageId: string;
  userId: string;
  displayName: string;
  targetAgency?: string;
  twkScore: number;
  tiuScore: number;
  tkpScore: number;
  totalScore: number;
  durationSeconds: number;
  completedAt?: any;
  createdAt?: any;
}

export interface VoucherItem {
  id: string;
  code: string;
  type: 'nominal' | 'percentage' | 'free_package';
  value: number;
  validUntil: string;
  maxQuota: number;
  usedCount: number;
  maxPerUser: number;
  applicablePackageIds: string[];
  minTransaction: number;
  isActive: boolean;
  createdAt?: any;
}

export interface BookmarkItem {
  id: string;
  userId: string;
  questionId: string;
  category: CategoryCode;
  subcategory: string;
  note?: string;
  isFavorite: boolean;
  wasWrong: boolean;
  updatedAt?: any;
}

export interface NotificationItem {
  id: string;
  targetRole: 'USER' | 'ADMIN';
  targetUserId?: string;
  title: string;
  message: string;
  type: string;
  relatedId?: string;
  isRead: boolean;
  createdAt?: any;
}

export interface TestimonialItem {
  id: string;
  authorName: string;
  roleLabel: string;
  quote: string;
  isPublished: boolean;
  createdAt?: any;
}

export interface AppSettings {
  appName: string;
  tagline: string;
  logoUrl?: string;
  faviconUrl?: string;
  primaryColor: string;
  promoBannerText: string;
  promoBannerActive: boolean;
  whatsappNumber: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountHolder: string;
  qrisImageUrl: string;
  footerText: string;
  instagramUrl?: string;
  youtubeUrl?: string;
  privacyPolicy: string;
  termsAndConditions: string;
  maintenanceMode: boolean;
  paymentGatewayEnabled: boolean;
  paymentGatewayProvider: 'none' | 'midtrans' | 'xendit';
  updatedAt?: any;
}

export interface AuditLogItem {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt?: any;
}
