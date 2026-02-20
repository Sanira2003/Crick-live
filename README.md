# Cricket Next

## Run Locally

### 1) API (Express + MongoDB + Socket.IO)

```bash
cd api
cp .env.example .env
npm install
npm run dev
```

API runs on `http://localhost:4000`.

### 2) Web (Next.js App Router)

```bash
cd web
cp .env.local.example .env.local
npm install
npm run dev
```

Web runs on `http://localhost:3000`.

## Automated E2E Tests

Run from repo root:

```bash
node api/tests/e2e-normal.js
node api/tests/e2e-girlsOver.js
node api/tests/socket-listener.js
```

Each script prints `PASS/FAIL` per step and a final summary line.

## Environment Notes

- `JWT_SECRET` is required in `api/.env`; API startup fails fast if it is missing.
- Team players require `gender: "M" | "F"`.
- Match creation supports `girlsOverEnabled`.
- Super admin auth uses `POST /admin/auth` and `SUPER_ADMIN_PIN` (or `SUPER_ADMIN_PASSWORD`).
- Cloudinary upload uses `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
