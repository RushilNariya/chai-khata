# Chai Khata – Development Progress

## Current Status
- **Active Epic:** Epic 6 – Chai Khata Functionality Optimization (**COMPLETED**)
- **Overall Progress:** Epics 1–6 Complete & Verified

---

## Epic 1: Foundation, Database & Authentication

### Task Checklist
- [x] Task 1: Analyze the existing repository and `README.md`
- [x] Task 2: Establish the frontend, backend, database, and Android-ready structure
- [x] Task 3: Verify and configure the SQLite and PostgreSQL database layers (`backend/src/db/index.js`)
- [x] Task 4: Verify the database schema and relationships (`backend/src/db/schema.js`)
- [x] Task 5: Configure all six member accounts (`backend/src/db/seed.js`)
- [x] Task 6: Implement secure PIN-based login (`bcryptjs` hashing + validation)
- [x] Task 7: Implement JWT authentication (`jsonwebtoken` + `authenticateJWT` middleware)
- [x] Task 8: Implement Admin and Member role-based authorization (`requireRole`)
- [x] Task 9: Implement persistent login (`localStorage` token + `/api/auth/me` session restore)
- [x] Task 10: Build the initial Admin dashboard (`frontend/src/pages/AdminDashboard.jsx`)
- [x] Task 11: Build the initial Member dashboard (`frontend/src/pages/MemberDashboard.jsx`)
- [x] Task 12: Implement profile information and PIN change functionality (`frontend/src/pages/ProfilePage.jsx`)
- [x] Task 13: Establish common UI components and responsive navigation (`CommonUI.jsx`, `AppLayout.jsx`)
- [x] Task 14: Verify API authentication and database connectivity (`backend/tests/epic1.test.js`)

### Modified / Created Files
- `README.md`
- `DEVELOPMENT_PROGRESS.md`
- `backend/package.json`, `backend/.env.example`, `backend/.env`
- `backend/src/config/env.js`
- `backend/src/db/index.js`, `backend/src/db/schema.js`, `backend/src/db/seed.js`
- `backend/src/middleware/auth.js`
- `backend/src/routes/auth.js`, `backend/src/routes/admin.js`, `backend/src/routes/member.js`
- `backend/src/app.js`, `backend/src/server.js`
- `backend/tests/epic1.test.js`
- `frontend/package.json`, `frontend/vite.config.js`, `frontend/index.html`, `frontend/.env.example`, `frontend/.env`
- `frontend/src/index.css`, `frontend/src/main.jsx`, `frontend/src/App.jsx`
- `frontend/src/api/client.js`, `frontend/src/context/AuthContext.jsx`
- `frontend/src/components/ui/CommonUI.jsx`, `frontend/src/components/layout/AppLayout.jsx`
- `frontend/src/pages/LoginPage.jsx`, `frontend/src/pages/AdminDashboard.jsx`, `frontend/src/pages/MemberDashboard.jsx`, `frontend/src/pages/ProfilePage.jsx`

### Database Changes
- Created `members` table (`id`, `username`, `name`, `role`, `pin_hash`, `is_active`, `created_at`, `updated_at`) with dual SQLite & PostgreSQL DDL support.
- Seeded 6 accounts (`member1` as `admin`, `member2`–`member6` as `member`, default PIN `1234` hashed with bcrypt).

### API Changes
- `GET /api/health` – DB connectivity & health status
- `GET /api/auth/members` – Public member list for login selector
- `POST /api/auth/login` – PIN-based login returning JWT
- `GET /api/auth/me` – Authenticated session restoration
- `PUT /api/auth/profile` – Update display name
- `PUT /api/auth/change-pin` – Change own PIN
- `GET /api/admin/overview` – Admin-only system & member overview
- `PUT /api/admin/members/:id/reset-pin` – Admin-only PIN reset
- `GET /api/member/dashboard` – Authenticated member dashboard summary

### Verification Results
- `cd backend && npm test`: **7/7 tests passed** (0 failed, 0 skipped).
- `cd frontend && npm run build`: **Succeeded** (`vite build` produced `dist/` cleanly).

### Known Bugs / Remaining Issues
- PostgreSQL live instance was not tested in this local Windows environment (only SQLite was executed locally; PostgreSQL adapter is implemented and will be verified against a live PostgreSQL instance in Epic 4).
- Capacitor Android integration is scheduled for Epic 4.

---

## Epic 2: Daily Ordering & Request Management

### Task Checklist
- [x] Task 1–5: Daily order submission UI with Tea (₹0/₹10/₹15/₹20), Gathiya (0–3), Wafers (0–3), and automatic price calculation
- [x] Task 6–8: One request per day per member, edit Pending requests, cancel Pending requests
- [x] Task 9–15: Admin dashboard request queue, individual Accept/Reject, Accept All, permanent lock on accepted/rejected orders, duplicate acceptance & duplicate expense prevention, review timestamps
- [x] Task 16–19: Consolidated daily shopkeeper order summary (tea-wise quantities, snack totals, individual & grand totals) and automatic 15s dashboard polling

### Modified / Created Files
- `backend/src/db/schema.js` (added `daily_orders` and `expenses` tables)
- `backend/src/utils/orders.js` (created pricing, validation, and shopkeeper summary helpers)
- `backend/src/routes/orders.js` (created `/api/orders` member endpoints)
- `backend/src/routes/admin.js` (added `/api/admin/orders`, `accept`, `reject`, `accept-all`)
- `backend/src/routes/member.js` (integrated today's order status & expense summary)
- `backend/src/app.js` (mounted `/api/orders`)
- `backend/tests/epic2.test.js` (created Epic 2 test suite)
- `frontend/src/pages/MemberDashboard.jsx` (added daily ordering, edit/cancel, locked status, auto-refresh)
- `frontend/src/pages/AdminDashboard.jsx` (added consolidated shopkeeper summary, request queue, Accept/Reject/Accept All, auto-refresh)

### Database Changes
- Added `daily_orders` (`UNIQUE(member_id, order_date)`, status check `pending|accepted|rejected`, `reviewed_by`, `reviewed_at`).
- Added `expenses` (`UNIQUE(order_id)` foreign key to `daily_orders(id)` to guarantee zero duplicate expense entries).

### API Changes
- `GET /api/orders/today`
- `POST /api/orders`
- `PUT /api/orders/:id`
- `DELETE /api/orders/:id`
- `GET /api/admin/orders?date=YYYY-MM-DD`
- `POST /api/admin/orders/:id/accept`
- `POST /api/admin/orders/:id/reject`
- `POST /api/admin/orders/accept-all`

### Verification Results
- `cd backend && npm test`: **10/10 tests passed** (7 Epic 1 + 3 Epic 2; 0 failed, 0 skipped).
- `cd frontend && npm run build`: **Succeeded** (`vite build` produced `dist/` cleanly).

---

## Epic 3: Khata, Expenses & Payment Management

### Task Checklist
- [x] Task 1–9: Automatic individual expense recording, member-wise Khata dashboards, daily/monthly/all-time/group-wide expenses, date-wise history, member-wise filtering, and accepted request integration
- [x] Task 10–15: Shopkeeper payment recording, payment history, total bill / total paid / remaining pending calculation, and monthly expense reports
- [x] Task 16–18: Excel `.xlsx` export, Excel backup restoration, and financial validation/transaction handling

### Modified / Created Files
- `backend/package.json` (added `exceljs`, `multer`)
- `backend/src/db/schema.js` (added `shopkeeper_payments` table)
- `backend/src/routes/khata.js` (created `/api/khata/my`, `/api/khata/admin/overview`, `/api/khata/admin/payments`)
- `backend/src/routes/backup.js` (created `/api/backup/export` and `/api/backup/restore`)
- `backend/src/app.js` (mounted `/api/khata` and `/api/backup`)
- `backend/tests/epic3.test.js` (created Epic 3 test suite)
- `frontend/src/api/client.js` (added `apiDownload` and `apiUpload` helpers)
- `frontend/src/pages/MemberKhataPage.jsx` (created Member Khata view)
- `frontend/src/pages/AdminFinancePage.jsx` (created Admin Khata, Shopkeeper Payments, Monthly Reports, & Excel Backup view)
- `frontend/src/components/layout/AppLayout.jsx` & `frontend/src/App.jsx` (added `My Khata` & `Khata & Payments` navigation tabs)

### Database Changes
- Added `shopkeeper_payments` (`id`, `payment_date`, `amount`, `payment_mode`, `note`, `recorded_by`, `created_at`).

### API Changes
- `GET /api/khata/my`
- `GET /api/khata/admin/overview`
- `GET /api/khata/admin/payments`
- `POST /api/khata/admin/payments`
- `GET /api/backup/export`
- `POST /api/backup/restore`

### Verification Results
- `cd backend && npm test`: **13/13 tests passed** (7 Epic 1 + 3 Epic 2 + 3 Epic 3; 0 failed, 0 skipped).
- `cd frontend && npm run build`: **Succeeded** (`vite build` produced `dist/` cleanly).

---

## Epic 4: UI Polish, Security, Deployment & Android APK

### Task Checklist
- [x] Task 1–6: White & Navy Blue UI consistency, mobile responsiveness, loading/empty/success/error states, and reliable auto-refresh
- [x] Task 7: Google Sheets live synchronization service (`backend/src/services/googleSheets.js`) + Admin UI controls
- [x] Task 8–12: Security, RBAC, SQL injection, lifecycle, expense, and SQLite/PostgreSQL compatibility tests (`backend/tests/epic4.test.js`)
- [x] Task 13–14: Cloud deployment (`render.yaml`, `backend/Dockerfile`) and production API URL config (`frontend/.env.production.example`)
- [x] Task 15–18: Capacitor Android integration (`com.chaikhata.app`, `Chai Khata`), hardware back-button handler (`@capacitor/app`), persistent login, `npx cap sync android`
- [x] Task 19–21: Release keystore generated (`chai-khata-release.keystore`) and `build.gradle` signing configured; Gradle APK assembly requires Android SDK (`ANDROID_HOME` not installed on this host)
- [x] Task 22: Updated `README.md` with final setup, deployment, and APK build instructions

### Modified / Created Files
- `backend/.env.example` (added optional Google Sheets env vars)
- `backend/src/services/googleSheets.js` (created Google Sheets live sync service)
- `backend/src/routes/admin.js` & `backend/src/routes/khata.js` (triggered background Sheets sync on accept/payment + added `/api/admin/sheets/status` and `/api/admin/sheets/sync`)
- `backend/Dockerfile` & `render.yaml` (created cloud deployment configs)
- `backend/tests/epic4.test.js` (created Epic 4 security & sync test suite)
- `frontend/capacitor.config.json` & `frontend/.env.production.example`
- `frontend/src/App.jsx` (added `@capacitor/app` Android hardware back-button listener)
- `frontend/src/pages/AdminFinancePage.jsx` (added Google Sheets Live Sync card)
- `frontend/android/` (Capacitor Android project, `chai-khata-release.keystore`, `keystore.properties`, `app/build.gradle` release signing config)
- `README.md` (updated with final architecture, deployment, and APK instructions)

### Verification Results
- `cd backend && npm test`: **17/17 tests passed** (Epic 1: 7, Epic 2: 3, Epic 3: 3, Epic 4: 4; 0 failed, 0 skipped).
- `cd frontend && npm run build`: **Succeeded**.
- `cd frontend && npx cap sync android`: **Succeeded**.

### Remaining Environment Items
- **Android SDK (`ANDROID_HOME`)** is not installed on this Windows host, so `./gradlew assembleDebug`, `./gradlew assembleRelease`, and physical Android device installation must be executed on a machine/CI runner with Android SDK installed.
- **PostgreSQL & Google Sheets live credentials** were not connected to external cloud services locally; configuration files and adapters are in place for production deployment.

---

## Epic 5: Midnight Platinum Luxury UI Transformation

### Task Checklist
- [x] Defined Midnight Platinum design tokens & glass/metallic utilities (`frontend/index.html`, `frontend/src/index.css`)
- [x] Redesigned shared UI primitives (`Card`, `Button`, `Badge`, `Alert`, `Spinner` in `frontend/src/components/ui/CommonUI.jsx`)
- [x] Redesigned navigation & layout (`frontend/src/components/layout/AppLayout.jsx`) with Midnight Navy glass header, platinum pill nav, and mobile bottom dock
- [x] Redesigned authentication (`frontend/src/pages/LoginPage.jsx`) and session loader (`frontend/src/App.jsx`)
- [x] Redesigned Member screens (`MemberDashboard.jsx`, `MemberKhataPage.jsx`, `ProfilePage.jsx`)
- [x] Redesigned Admin screens (`AdminDashboard.jsx`, `AdminFinancePage.jsx`) including member share bars, shopkeeper summary tiles, and payment/sync cards
- [x] Rebuilt production bundle (`npm run build`) and synced Capacitor Android (`npx cap sync android`)
- [x] Verified full backend regression suite (`npm test` – 17/17 passed)
- [ ] Live browser screenshot capture blocked: Chrome remote debugging (`DevToolsActivePort`) not enabled on host

### Verification Results
- `cd frontend && npm run build`: **Succeeded** (`vite build` produced `dist/` cleanly).
- `cd frontend && npx cap sync android`: **Succeeded** (Midnight Platinum assets synced to `frontend/android`).
- `cd backend && npm test`: **17/17 tests passed** (0 failed, 0 skipped).

---

## Section 11: Final Android APK Build & Delivery Status

### Build Attempt & Delivery Status
- Installed Android SDK Command-Line Tools, `platform-tools`, `platforms;android-37.0`, and `build-tools;36.0.0` locally (`C:\Users\Rushil\AppData\Local\Android\Sdk`).
- Built production frontend with `VITE_API_BASE_URL=https://chai-khata-api.onrender.com/api` (plus in-app Server Endpoint override on Login screen) and synced to Capacitor Android (`npx cap sync android`).
- Built signed release APK via `.\gradlew.bat assembleRelease` (`BUILD SUCCESSFUL`).
- Saved final APK to `output/Chai-Khata-Midnight-Platinum-v1.0.0.apk` (1,214,928 bytes).
- Verified with `apksigner.bat verify`: APK Signature Scheme v2 verified (`CN=Chai Khata, OU=Mobile, O=ChaiKhata, L=Ahmedabad, ST=GJ, C=IN`, RSA 2048-bit).
- **Device Testing:** Physical Android device/emulator testing was not performed on this host (no connected device/emulator). Backend API endpoints (17/17 tests) and frontend production bundle were verified.

### Ready Configuration
- Package ID: `com.chaikhata.app`
- App Name: `Chai Khata`
- Version: `1.0.0` (`versionCode 1`)
- Release Keystore: `frontend/android/app/chai-khata-release.keystore` + `frontend/android/keystore.properties` wired in `frontend/android/app/build.gradle`
- Midnight Platinum `dist/` assets synced into `frontend/android/app/src/main/assets/public`

---

## Epic 6: Chai Khata Functionality Optimization

### Summary of Changes
1. **Removed Unnecessary Complexity:**
   - Merged Member Khata into the single **My Orders** view (`My Current Outstanding`, `Give Order`, `My Pending Orders`, `My Order History`).
   - Simplified Admin navigation to **Admin Orders** (Pending Requests, Today's Cumulative Accepted Summary, Close Today's Account, Previous Daily Summaries) and **Balances & Pay** (Shopkeeper Remaining Amount + `I Paid This Amount` + Individual Member Balances).
   - Removed confusing manual summary clearing; replaced with date-based daily accounting and `CLOSE TODAY'S ACCOUNT` / `Reopen Day`.
2. **Multiple Orders Per Member Per Day & Cumulative Daily Summary:**
   - Removed `UNIQUE(member_id, order_date)` from `daily_orders` (with automatic SQLite & PostgreSQL migration).
   - `GET /api/admin/orders` calculates the cumulative summary from ALL accepted orders for the selected date.
3. **Database Performance & Opening Balances:**
   - Added `opening_balance` to `members` and `shopkeeper_settings`, plus `daily_accounts` (`open` / `closed`).
   - Added indexes on `daily_orders(order_date, status)`, `daily_orders(member_id, order_date)`, `expenses(member_id, expense_date)`, `expenses(expense_date)`, and `shopkeeper_payments(payment_date)`.
   - Consolidated queries with `Promise.all` and SQL `GROUP BY` aggregations.
   - Backed up local DB to `backend/data/backups/chai_khata_pre_epic6.db` and ran `resetOperationalDatabase()`.
4. **Optimistic UI & IST Alignment:**
   - Added optimistic UI updates on Accept, Reject, Accept All, and Cancel.
   - Aligned all frontend & backend dates to `Asia/Kolkata` (IST).

### Verification Results
- `cd backend && npm test`: **23/23 tests passed** (Epics 1–4: 17 tests + Epic 6 Scenarios A–H: 6 tests).

---

## Production Architecture Optimization & Cloud Migration (v2.0.0)

### Summary of Changes
- **Production PostgreSQL Enforcement:** `backend/src/config/env.js` now fails fast if `DATABASE_URL` or a strong `JWT_SECRET` is missing in production/serverless (disabled silent `/tmp` SQLite fallback).
- **Migrations & SQLite→PostgreSQL Utility:** Added `schema_migrations` (`backend/src/db/migrations.js`), `backend/src/db/migrateSqliteToPostgres.js`, `MIGRATION.md`, and `CHANGELOG.md`.
- **Family-Level Isolation:** Added `families` & `family_members` tables and `family_id` scoping across all queries and mutations.
- **Security & Idempotency:** Added login rate limiting (`429` after 15 failed attempts/15 min), `Idempotency-Key` deduplication on orders & payments, and AES-256-GCM encrypted JSON backup export/restore.
- **Incremental Cloud Sync & React Optimization:** Added `GET /api/sync/version`, switched polling to check `/api/sync/version` first, added `React.lazy` route code-splitting, `useMemo`, and history pagination.

### Verification Results
- `cd backend && npm test`: **33/33 test suites passed** (0 failed, 0 skipped).

---

## Epic 7 — Data Analytics, PDF/Excel Export, Custom Icon & Mobile Responsive Optimization
- **Custom Chai Glass App Icon:** Applied across Android launcher mipmaps (`mdpi`–`xxxhdpi`), web favicon (`frontend/public/chai-icon.png`), header, and login screen.
- **Data Analytics System (`/api/analytics/dashboard` + `AnalyticsPage.jsx`):**
  - Date filters in `Asia/Kolkata`: Today, Yesterday, Last 7 Days, Last 30 Days, This Month, Previous Month, and Custom Date Range.
  - Individual Member Analytics (accepted orders only, item-wise breakdown, daily spending trend chart, order history, average/day, current outstanding).
  - Combined Group Analytics across all 6 members (tea-wise cups, gathiya/wafers packets, grand total, member-wise contribution chart).
- **PDF & Excel Reports (`/api/analytics/export/my.{pdf,xlsx}`, `/api/analytics/export/group.{pdf,xlsx}`):**
  - Individual Member PDF (`pdfkit`) & Excel (`exceljs`), plus Combined Group PDF & 5-sheet Excel workbook (`Overall Summary`, `Item-wise Analysis`, `Member-wise Summary`, `Daily Summary`, `Complete Order History`).
- **Mobile Responsive & Safe-Area Optimization:**
  - `viewport-fit=cover`, `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` padding on header, main scroll container, and bottom navigation dock.
  - Mobile-first stacked card layouts (`md:hidden`) alongside desktop tables (`hidden md:block`) across `MemberDashboard`, `AdminDashboard`, `AdminFinancePage`, and `AnalyticsPage`.
- **Verification:** 36/36 backend tests passing (`epic7_analytics.test.js` added), frontend production build passing, signed Android release APK rebuilt.

---

## FCM Push Notifications & Terminated-State Fix (2026-12-27)

### Root Cause Diagnosis
- Live Render runtime logs (`chai-khata-api`) revealed:
  `[FCM] Failed to initialize firebase-admin: Cannot read properties of undefined (reading 'length')`
- **Cause 1 (Backend):** `firebase-admin` v13 does not expose `admin.apps` on the default `require('firebase-admin')` export (`admin.apps === undefined`), causing `initializeApp()` to fail silently on Render. As a result, only foreground/recent-background `LocalNotifications` polling fired while the WebView was alive; when the app was fully closed, no FCM push was ever sent.
- **Cause 2 (Frontend Android):** `AppLayout.jsx` requested `LocalNotifications.requestPermissions()` and `PushNotifications.requestPermissions()` concurrently on Android 13+, and included `onTabChange` in the `useEffect` dependency array causing listener re-registration on re-renders.

### Fixes Implemented
- Switched `backend/src/services/pushNotifications.js` to modular `firebase-admin/app` (`getApps`, `initializeApp`, `cert`) and `firebase-admin/messaging` (`getMessaging`), added high-priority Android `notification` + `data` payload (`channelId: 'chai_khata_alerts'`, `ttl: 86400000`), and added `[FCM]` diagnostic logging for initialization, token registration, message IDs, and delivery/token errors.
- Added `GET /api/sync/push-status` in `backend/src/routes/sync.js` for live verification of `fcmConfigured` and registered device count.
- Updated `frontend/src/components/layout/AppLayout.jsx` to request `PushNotifications` permission cleanly, create the `chai_khata_alerts` channel via `PushNotifications.createChannel`, log `registrationError`, and avoid duplicate `LocalNotifications` when `document.hidden` is true.
- Expanded `backend/tests/pushNotifications.test.js` to test multi-device registration per account and `/api/sync/push-status`.

### Verification
- Backend unit tests: 40/40 passing (`npm test`).
- Frontend production build & Capacitor sync: `vite build` + `npx cap sync android` passed.
- Signed release APK rebuilt and verified with `apksigner`.
- Note: No physical Android device was attached via USB (`adb devices` empty) in this build environment; terminated-state delivery must be confirmed on the user's phone after installing the new APK.

---

## EPIC 8 — FCM Notification Tap Navigation Fix (2026-12-28)

### Root Cause
- `AppLayout.jsx` mapped notification taps to `'dashboard'` and `'khata'`, whereas `App.jsx` only renders `'admin'`, `'finance'`, `'member'`, `'analytics'`, and `'profile'`. Setting `activeTab` to `'dashboard'` or `'khata'` matched no view and rendered a blank screen.
- Additionally, `pushNotificationActionPerformed` was registered inside `AppLayout.jsx` (which does not mount during cold start while `loading === true` or `!user`).

### Fixes Implemented
- Added `frontend/src/utils/notificationNav.js` with an explicit tab allowlist (`ALLOWED_TABS`), `resolveNotificationDestination` (mapping `ORDER_SUBMITTED`, `ORDER_ACCEPTED`, `ORDER_REJECTED`, `ORDERS_ACCEPTED_ALL`, `PAYMENT_CLAIM_SUBMITTED`, `PAYMENT_VERIFIED`, `PAYMENT_REJECTED`, `FORGOT_PIN_REQUEST`, `PIN_RESET_APPROVED`, `PIN_RESET_REJECTED`), and `sessionStorage`-backed pending navigation.
- Moved `pushNotificationActionPerformed` listener to top-level `AppContent` in `frontend/src/App.jsx`, waiting for `loading === false` and authentication before navigating, preserving pending navigation across expired-session login, and guarding `effectiveTab` so unknown tabs always fall back to the role's default dashboard.
- Standardized all backend FCM payloads (`orders.js`, `admin.js`, `member.js`, `khata.js`, `auth.js`) with structured `type`, `target`, and real database IDs (`orderId`, `claimId`, `requestId`).
- Wired `ck:notification-nav` refresh listeners in `AdminDashboard.jsx`, `AdminFinancePage.jsx`, and `MemberDashboard.jsx`.

---

## EPIC 9 — Member Approval for Admin Order Adjustments (2026-12-28)

### Implemented
- **Migration `008_order_adjustment_proposals`** (`backend/src/db/migrations.js`, `schema.js`): Tracks `version`, original order snapshot (`orig_*`), proposed order (`prop_*`), mandatory `explanation`, `status` (`pending`, `accepted`, `rejected`, `cancelled`, `replaced`), and responder timestamps.
- **Backend APIs:**
  - `POST /api/admin/orders/:id/adjustments`: Admin proposes an adjustment (with mandatory explanation and optional `replaceExisting`); notifies Member via FCM (`ORDER_ADJUSTMENT_PROPOSED` / `ORDER_ADJUSTMENT_REPLACED`).
  - `POST /api/admin/adjustments/:proposalId/cancel`: Admin cancels a pending proposal; notifies Member (`ORDER_ADJUSTMENT_CANCELLED`).
  - `POST /api/orders/adjustments/:proposalId/accept`: Order owner accepts (version-checked, atomic transaction updating `daily_orders` + existing `expenses` row without duplicate records); notifies Admin (`ADJUSTMENT_ACCEPTED`).
  - `POST /api/orders/adjustments/:proposalId/reject`: Order owner rejects (original order and accounting unchanged); notifies Admin (`ADJUSTMENT_REJECTED`).
- **Frontend UI:**
  - `MemberDashboard.jsx`: Dedicated **Approval Requests** section showing original vs proposed order, amount difference, Admin explanation, status (`Awaiting Member Approval`), explicit confirmation before **Accept Changes** / **Reject Changes**, and adjustment history.
  - `AdminDashboard.jsx`: **Adjust** button on pending & accepted orders, proposal modal, and **Order Adjustment Proposals** audit history card with **Replace Proposal** and **Cancel Proposal** actions.
  - `notificationNav.js`: Added routing for `ORDER_ADJUSTMENT_PROPOSED`, `ORDER_ADJUSTMENT_CANCELLED`, `ORDER_ADJUSTMENT_REPLACED`, `ADJUSTMENT_ACCEPTED`, and `ADJUSTMENT_REJECTED`.
- **Verification:** `41/41` backend tests passing (`epic9_adjustments.test.js` added).

---

## Global Rule — Notification on Every Meaningful Change (2026-12-28)

### Implemented
- **Migration `009_notification_events`** (`backend/src/db/migrations.js`, `schema.js`): Persistent audit trail and unique `event_id` deduplication table (`notification_events`).
- **`dispatchNotificationEvent` & `formatOrderDiff`** (`backend/src/services/pushNotifications.js`, `backend/src/utils/orders.js`): Generates unique `event_id`s, prevents duplicate event deliveries, records `sent_count`, formats clear `previous → new` diffs, and ensures notification errors never roll back business commits.
- **Complete Coverage:** Wired `dispatchNotificationEvent` across member order creation/edits/cancellations, admin approvals/rejections/accept-all, order adjustment proposals/edits/cancellations/accepts/rejects, payment claims/verifications/rejections, direct member balance settlements (`BALANCE_SETTLED`), and Forgot PIN workflows. Suppresses notifications on unchanged/no-op edits.
- **Verification:** Added `backend/tests/epic9_notifications_global.test.js`.

---

## Simple Admin Edit Amount Request System (2026-12-28)

### Implemented
- **Migration `010_order_amount_edit_allow_zero`**: Added `daily_orders.original_amount` and allowed non-negative `₹0+` monetary amounts for Edit Amount requests.
- **Admin Panel (`AdminDashboard.jsx`)**: Renamed "Adjust" button to **Edit**, simplified modal to ONLY **Original Amount** reference, **New Amount** input, mandatory **Description**, and **Send Request** button.
- **Member Panel (`MemberDashboard.jsx`)**: **Approval Requests** displays Original Amount, Proposed New Amount, Description, and Accept/Reject; **My Order History** displays `Original amount` with strikethrough, `Final amount` beside it, `Description`, and `Status: Accepted by member`.
- **Backend & Accounting**: Acceptance preserves `original_amount` permanently, updates `daily_orders.total_amount` and existing `expenses.amount` without duplicate records, and works even on closed-day corrections.
