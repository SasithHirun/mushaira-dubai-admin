# Mushaira Dubai Admin Portal — Railway + MySQL Edition

Production-ready **Node.js + Express + MySQL** Content Management Portal for **Indian Republic Day Kavi Sammelan & Mushaira, Dubai** (Photo Gallery Albums, Poets & Editions, and Blogs), pre-configured for **Railway** with automatic database bootstrap, initial archive seeding, and persistent Railway Volume uploads.

---

## What Happens Automatically on First Deploy

When this service boots on Railway:
1. Connects automatically using Railway's `MYSQL_URL` (or `MYSQLHOST`/`MYSQLPORT`/`MYSQLUSER`/`MYSQLPASSWORD`/`MYSQLDATABASE`).
2. Creates all 6 MySQL tables (`admins`, `gallery_years`, `gallery_images`, `poet_editions`, `poets`, `blogs`) if they do not exist.
3. Creates your default admin account from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
4. Automatically imports all initial content into empty tables:
   - **17 Gallery Albums** (2003–2021, 2,627 archive photos)
   - **20 Poet Editions** (2003–2026, 252 poets)
   - **6 Blog Articles** + copies the 6 cover images into your persistent upload volume
5. Automatically stores all new uploaded photos inside your attached **Railway Volume** (`RAILWAY_VOLUME_MOUNT_PATH/uploads`), so images survive every redeploy.

---

## Step-by-Step Deployment on Railway

### Step 1 — Push this folder to GitHub
1. Create a **private GitHub repository** (e.g. `mushaira-dubai-admin`).
2. Open a terminal inside this folder (`mushaira-railway`) and run:
   ```bash
   git init
   git add .
   git commit -m "Initial Railway-ready Admin Portal"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/mushaira-dubai-admin.git
   git push -u origin main
   ```

### Step 2 — Create Project & MySQL Database on Railway
1. Sign in to [railway.com](https://railway.com) with GitHub.
2. Click **New Project** → **Deploy from GitHub repo** → select `mushaira-dubai-admin`.
3. Inside the same project canvas, click **+ Create** → **Database** → **Add MySQL**.

### Step 3 — Set Environment Variables (on your Node.js Service)
Open your **Node.js service** → **Variables** tab → add these variables:

| Variable | Value |
|---|---|
| `MYSQL_URL` | `${{MySQL.MYSQL_URL}}` *(Railway variable reference to your MySQL service)* |
| `NODE_ENV` | `production` |
| `JWT_SECRET` | *(Any long random secret string, 32+ characters)* |
| `ADMIN_NAME` | `Administrator` |
| `ADMIN_EMAIL` | `admin@mushairakvsdubai.org` *(or your preferred email)* |
| `ADMIN_PASSWORD` | *(Choose a strong password for first login)* |
| `CORS_ORIGIN` | `*` *(or your live website domain, e.g. `https://mushairakvsdubai.org,https://www.mushairakvsdubai.org`)* |

> **Tip:** `AUTO_INIT_DB=true` and `AUTO_SEED_DB=true` are enabled by default. On subsequent deploys, existing rows are never overwritten.

### Step 4 — Attach a Persistent Volume (Important for Uploaded Photos!)
1. Click your **Node.js service** → **Settings** (or right-click canvas → **Add Volume**).
2. Attach a **Volume** to the Node.js service with Mount Path:
   ```
   /data
   ```
3. Railway sets `RAILWAY_VOLUME_MOUNT_PATH=/data` automatically, and this app saves all uploaded photos in `/data/uploads`.

### Step 5 — Generate Your Public URL
1. Click your **Node.js service** → **Settings** → **Networking** → **Generate Domain**.
2. Railway will give you a live HTTPS URL like:
   ```
   https://mushaira-dubai-admin-production.up.railway.app
   ```
3. Verify:
   - Health check: `https://YOUR-RAILWAY-URL/api/health` → should show `"status": "ok", "database": "connected", "bootstrap": "ready"`
   - Admin login: `https://YOUR-RAILWAY-URL/login`

---

## Connecting Your Public Website (`v2/`) to Railway

In your public website's `gallery-sync.js` (line 3), replace `http://localhost:4000` with your live Railway HTTPS URL:

```js
var API_BASE = (win.MUSHAIRA_GALLERY_API || 'https://YOUR-RAILWAY-URL.up.railway.app').replace(/\/+$/, '');
```

Then deploy your `v2/` static website folder to **Netlify**, **Hostinger**, or any web host — all Photo Albums, Poets, and Blogs managed in your Railway Admin Portal will sync live automatically!

---

## Local Development (Optional)
1. Copy `.env.example` to `.env` and set your local MySQL credentials.
2. Run:
   ```bash
   npm install
   npm start
   ```
3. Visit `http://localhost:4000/login`.
