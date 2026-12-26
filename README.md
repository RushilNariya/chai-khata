# Chai Khata

A full-stack shared daily tea & snacks ordering and expense management ("Khata") application for a 6-member group, built with React, Node.js/Express, SQLite/PostgreSQL, and Capacitor Android.

## Architecture

- **Backend (`/backend`)**: Node.js + Express REST API, JWT authentication, bcrypt PIN hashing, role-based access control (`admin` / `member`), dual SQLite & PostgreSQL adapter, Excel `.xlsx` export/restore (`exceljs`), and Google Sheets live sync.
- **Frontend (`/frontend`)**: React + Vite + Tailwind CSS (White & Navy Blue design system), persistent JWT session storage, 15s auto-refresh, and Capacitor Android hardware back-button support.
- **Android (`/frontend/android`)**: Capacitor Android project (`com.chaikhata.app`, `Chai Khata`) sharing the exact same backend API and database.

## Default Accounts (Seeded on Startup)

| ID | Username | Display Name | Role | Default PIN |
|---|---|---|---|---|
| 1 | `prince` | Prince | `admin` | `1234` |
| 2 | `aryan` | Aryan | `member` | `1234` |
| 3 | `darshil` | Darshil | `member` | `1234` |
| 4 | `jainik` | Jainik | `member` | `1234` |
| 5 | `rushil` | Rushil | `member` | `1234` |
| 6 | `shubham` | Shubham | `member` | `1234` |

## Local Development

### 1. Backend
```bash
cd backend
npm install
cp .env.example .env
npm run dev
```

### 2. Frontend
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

### 3. Run All Tests
```bash
cd backend
npm test
```

## Cloud Deployment (Render / Docker)

- **Render Blueprint**: Use [render.yaml](render.yaml) to deploy `chai-khata-api` (Node + PostgreSQL), `chai-khata-db` (managed PostgreSQL), and `chai-khata-web` (static Vite site).
- **Docker**: Build the backend container using [backend/Dockerfile](backend/Dockerfile).
- **Production API URL**: Set `VITE_API_BASE_URL` in `frontend/.env.production` (see `frontend/.env.production.example`) before running `npm run build`.
- **Google Sheets Live Sync (Optional)**: Set `GOOGLE_SHEET_ID`, `GOOGLE_CLIENT_EMAIL`, and `GOOGLE_PRIVATE_KEY` in `backend/.env` with `Expenses` and `ShopkeeperPayments` tabs in the target spreadsheet.

## Android APK Build (Capacitor)

> Requires Android SDK (`ANDROID_HOME`) and Java 21+.

1. Configure production API URL in `frontend/.env.production` and build web assets:
   ```bash
   cd frontend
   npm run build
   npx cap sync android
   ```
2. Generate Debug APK:
   ```bash
   cd frontend/android
   ./gradlew assembleDebug
   ```
   Output: `frontend/android/app/build/outputs/apk/debug/app-debug.apk`
3. Generate Signed Release APK (keystore already generated at `frontend/android/app/chai-khata-release.keystore` with `frontend/android/keystore.properties`):
   ```bash
   cd frontend/android
   ./gradlew assembleRelease
   ```
   Output: `frontend/android/app/build/outputs/apk/release/app-release.apk`
