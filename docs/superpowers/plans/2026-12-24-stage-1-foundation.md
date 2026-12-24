# Stage 1: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** A person can log in with a PIN, open the day, and move around the app shell. A blocked action can be allowed once with the owner PIN.

**Architecture:** two separate projects, `backend/` and `frontend/`, each with its own packages, build and `.env` (owner, 2026-12-24). The frontend calls the address in `VITE_API_URL`. Hosted for now: spec section 5a. Each spec section 12 stage gets its own plan, written when the stage before it is finished.

**Tech Stack:** as spec section 3.

**Spec:** `docs/superpowers/specs/2026-12-22-chicken-shop-pos-design.md` (sections 3 to 7, 9, 10, 12 item 1). Look: Figma "CrediFlow — Back Office Redesign", page "Chicken Shop POS" (owner confirmed 2026-12-24).

## Global Constraints

- ES modules. Money `Decimal(12,2)`, quantities `Decimal(12,3)`, sent as strings. Never floats.
- In development the server listens on `127.0.0.1:4000` only. When hosted, every computer must enter the shop password first.
- Time zone Asia/Colombo. The business date comes from the open day, not the clock.
- PIN: 4 digits, bcrypt. 5 wrong tries lock for 5 minutes. PINs are never logged.
- Override token: 60 seconds, single use, bound to one action and one user, in memory.
- Development database: its own PostgreSQL cluster in `backend/.devdb/` on port 5440. Never touch 5432 or 5433.
- No commits until the owner asks.

## Review Focus

- Correct PIN while locked: still refused, and says when to try again.
- Two people open the day at the same moment: one day exists, the other gets a clear 409.
- An override token used twice, by another user, or for another action: refused.
- A user switched off while logged in: the next request is refused.
- A day left open from yesterday: kept open and flagged; no second day is opened.

### Task 1: Workspace, database and seed

**Files:** `.gitignore`, `backend/{package.json,.env.example,scripts/dev-db.js}`, `backend/src/logic/{permissions,schemas}.js`, `backend/prisma/{schema.prisma,seed.js,migrations/}`

**Produces:** `PERMISSIONS: Record<key,label>`, `CASHIER_PRESET: string[]`, `loginSchema`, `overrideSchema`, `openDaySchema`; every model in spec section 6 plus `RefreshToken`.

- [x] `npm run db` creates and starts the cluster, both databases (`chicken_pos`, `chicken_pos_test`) and `backend/.env`; running it twice is harmless
- [x] Migration adds partial unique indexes: one OPEN day, one active WHOLE item, one current reconcile per day
- [x] Seed: owner, two cashiers, 3 categories, 18 items. Opening stock goes in as ADJUST movements, so `stock_qty` equals the ledger. Refuses to run if users exist

### Task 2: Login, permissions, owner PIN, open day

**Files:** `backend/src/{app,server}.js`, `config/{env,prisma,logger}.js`, `middleware/{auth,permission,validate,error}.js`, `routes/index.js`, `services/{auth,override,day,activity}.service.js`, `logic/dates.js`; tests `backend/test/*.test.js`

**Produces**
- `GET /api/auth/users` → `{ shopName, users: [{id,name,role}] }`
- `POST /api/auth/login {userId,pin}`, `/refresh` → `{ token, user }`; `POST /logout` → 204
- `POST /api/auth/override {action,pin}` → `{ overrideToken }`
- `GET /api/day/current` → `{ day, notClosed, suggestedOpeningCash }`; `POST /api/day/open {openingCash}` → 201
- `GET /api/activity` → last 200 rows, needs `master.users`
- `requirePermission(action, summary)` middleware; `businessDate(now?: Date) → "YYYY-MM-DD"`

- [x] Write the tests first, one per Review Focus line, plus: login works, wrong PIN refused, cashier gets `NEEDS_OWNER_PIN`, the override works once and is written to the log
- [x] Run and see them fail; implement; `npm test` passes

### Task 3: Client

**Files:** `frontend/src/{main,App}.jsx`, `index.css`, `lib/{api,utils}.js`, `auth/AuthContext.jsx`, `components/{PinPad,OwnerPinDialog,Shell}.jsx`, `components/ui/{button,input,dialog}.jsx`, `pages/{Login,OpenDay,Home,ActivityLog}.jsx`

**Consumes:** the endpoints above. `api` retries after 401 (refresh) and after `NEEDS_OWNER_PIN` (popup, then `X-Override-Token`).

- [x] Login card as drawn; keypad and keyboard both work. Opening cash is asked after login, only when no day is open
- [x] Rail, top bar and status bar as drawn. Screens from later stages are visible but switched off
- [x] `npm run build` passes, then click through in Chrome: wrong PIN, cashier login, open day, activity log through the owner PIN, switch user, reload
