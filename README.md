# Chicken Shop POS

Two separate apps, each with its own packages and `.env`.

**Backend** (Express, Prisma, PostgreSQL), needs PostgreSQL 16+ installed:

    cd backend
    npm install
    npm run setup    # first time only: database, tables, demo data
    npm run dev      # http://localhost:4000
    npm test

After a restart of the PC, run `npm run db` before `npm run dev`. Demo PINs are in `backend/prisma/seed.js`.

**Frontend** (React, Vite):

    cd frontend
    npm install
    copy .env.example .env
    npm run dev      # http://localhost:5173

**Shop PC, no internet needed:** build the screens once, then the backend serves everything at http://localhost:4000:

    cd frontend
    npm run build
    cd ../backend
    npm start

**Photos** are kept in Cloudflare R2 (the `R2_...` settings in `backend/.env`); the database has only their names. A photo that is replaced in the app is deleted in R2 too. Each database has its own `R2_FOLDER`; when you move a database, keep the folder it had, or its photos are not found. The backup file does not contain the photos.

**Hosting:** frontend on Vercel (root folder `frontend`, set `VITE_API_URL`), backend on Render (`render.yaml`), database on Neon. To add the first users to a hosted database, run `npm run seed` in `backend` with `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `SEED_OWNER_PIN`, `SEED_CASHIER1_PIN` and `SEED_CASHIER2_PIN` set.
