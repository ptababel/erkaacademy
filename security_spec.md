# Security Specification & Payload-First TDD — ERKA ACADEMY

## 1. Data Invariants
1. **Role Isolation**: `users/{uid}` never grants admin privilege; `user_roles/{uid}` is the sole source of truth and can only be modified by a verified `SUPER_ADMIN`.
2. **Self-Activation Ban**: A user cannot create or modify `user_entitlements` directly; entitlements are created strictly by verified Admins during atomic payment approval (or for free `Rp0` package registration where `finalPrice == 0` and `package.promoPrice == 0`).
3. **Answer Key Confidentiality**: `question_answers_private/{questionId}` is never readable by non-admin users until either `isFreeDrilling == true` or the user has a locked `user_completed_exams/{uid}_{examId}` record.
4. **Attempt & Score Integrity**: Once `exam_attempts/{attemptId}.status` becomes `'completed'`, the attempt and its `answers` are terminally locked against user updates. `exam_results/{resultId}` is immutable after creation.
5. **PII Isolation**: `users/{uid}` and `transactions/{id}` are strictly readable only by `owner` or `admin`. `leaderboards/{id}` contains zero PII (no email, no WhatsApp).
6. **Price & Status Tampering Prevention**: Users creating a `transaction` can only set `status: 'Pending Payment'` and cannot mark it `'Paid'`.

## 2. Dirty Dozen Attack Payloads (Must Return PERMISSION_DENIED)
1. User creates `user_roles/{uid}` with `{ uid, role: "SUPER_ADMIN" }` -> DENIED.
2. User updates `users/{uid}` injecting `{ isAdmin: true, ghostField: 1 }` -> DENIED.
3. Unverified email user tries to create `exam_attempts` -> DENIED (`email_verified == true` required).
4. User reads `users/{otherUid}` (PII leak) -> DENIED.
5. User creates `transactions/{id}` with `{ status: "Paid", finalPrice: 0 }` -> DENIED.
6. User updates `transactions/{id}` from `"Waiting Verification"` to `"Paid"` -> DENIED.
7. User creates `user_entitlements/{uid}_pkg_premium` directly -> DENIED.
8. User reads `question_answers_private/{qid}` during active `'in_progress'` exam -> DENIED.
9. User updates `exam_attempts/{attemptId}` after `status == 'completed'` -> DENIED.
10. User updates `exam_results/{resultId}` to inflate `totalScore: 550` -> DENIED.
11. User lists all `transactions` without `userId == request.auth.uid` filter -> DENIED.
12. User writes `audit_logs/{id}` or deletes `audit_logs/{id}` -> DENIED.
