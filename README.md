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
    npm test         # the checks of what is typed on the forms

**Shop PC, no internet needed for selling** (only photos and reading bills need it): build the screens once, then the backend serves everything at http://localhost:4000:

    cd frontend
    npm run build
    cd ../backend
    npm start

**Photos of bills from a phone:** set `PHONE_PORT=4001` in `backend/.env`. Phones on the same Wi-Fi then reach a page that sends one photo with a one-time code, and nothing else of the app. Windows asks once to let Node.js through the firewall: allow it for the kind of network the shop Wi-Fi is set to (Private or Public). Leave it empty when hosted.

**Photos** are kept in Cloudflare R2 (the `R2_...` settings in `backend/.env`); the database has only their names. A photo that is deleted or replaced in the app is deleted in R2 too. Each database has its own `R2_FOLDER`; when you move a database, keep the folder it had, or its photos are not found. The backup file does not contain the photos.

**Reading bills with AI:** set `ANTHROPIC_API_KEY` in `backend/.env`. The photo of a bill, and the names of the shop's items and suppliers, are then sent to Anthropic (Claude Haiku 5.5). No prices of the shop are sent. Without the key, bills are typed in.

**Hosting:** frontend on Vercel (root folder `frontend`, set `VITE_API_URL`), backend on Render (`render.yaml`), database on Neon, photos in Cloudflare R2. To add the first users to a hosted database, run `npm run seed` in `backend` with `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `SEED_OWNER_PIN`, `SEED_CASHIER1_PIN` and `SEED_CASHIER2_PIN` set.
