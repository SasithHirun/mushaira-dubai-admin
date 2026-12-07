# Mushaira Dubai — Unified Public Website & Admin Portal (Railway + MySQL)

Complete all-in-one **Public Website + Admin Dashboard + REST API + MySQL** project for **Indian Republic Day Kavi Sammelan & Mushaira, Dubai**, ready to deploy on **Railway** in a single service.

## Live URLs After Deployment

Once Railway gives you your domain (e.g. `https://your-app.up.railway.app`):

- **Public Website:** `https://your-app.up.railway.app/`
- **Admin Login:** `https://your-app.up.railway.app/admin/login`
- **Admin Dashboard:** `https://your-app.up.railway.app/admin`
- **Health Check:** `https://your-app.up.railway.app/api/health`

The public website (`site/`) is automatically connected to the Admin Portal API on the same domain — **no manual API URL editing or second host required!**

---

## Automatic First-Boot Setup

When deployed on Railway, `server.js` automatically:
1. Connects to Railway MySQL via `MYSQL_URL` (or `MYSQLHOST`/`MYSQLPORT`/`MYSQLUSER`/`MYSQLPASSWORD`/`MYSQLDATABASE`).
2. Creates all 6 tables (`admins`, `gallery_years`, `gallery_images`, `poet_editions`, `poets`, `blogs`).
3. Creates your default admin account from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
4. Imports all initial data into empty tables:
   - **17 Gallery Albums** (2003–2021, 2,627 archive photos)
   - **20 Poet Editions** (2003–2026, 252 poets)
   - **6 Blog Articles** + copies the 6 cover images into your persistent Railway Volume
5. Saves all uploaded photos inside `<RAILWAY_VOLUME_MOUNT_PATH>/uploads` so uploads persist permanently across redeploys.

---

## 5-Step Railway Deployment Guide

### Step 1 — Push this folder (`mushaira-railway`) to GitHub
Create a **Private** repo on [github.com/new](https://github.com/new) (e.g. `mushaira-dubai`), then run:

```powershell
cd "D:\Infobahn projects\New folder (4)\mushaira-railway"
git init
git add .
git commit -m "Unified Mushaira Dubai Website & Admin Portal for Railway"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/mushaira-dubai.git
git push -u origin main
```

### Step 2 — Deploy Repo & Add MySQL on Railway
1. Sign in to [railway.com](https://railway.com) with GitHub.
2. Click **+ New Project** → **Deploy from GitHub repo** → choose `mushaira-dubai`.
3. Click **+ Create** → **Database** → **Add MySQL** inside the same project.

### Step 3 — Add Environment Variables
Click your Node.js service → **Variables** → **Raw Editor** → paste:

```env
MYSQL_URL=${{MySQL.MYSQL_URL}}
NODE_ENV=production
JWT_SECRET=change-this-to-a-long-random-32-char-secret-key
ADMIN_NAME=Administrator
ADMIN_EMAIL=admin@mushairakvsdubai.org
ADMIN_PASSWORD=YourStrongPassword@2026
CORS_ORIGIN=*
AUTO_INIT_DB=true
AUTO_SEED_DB=true
```

### Step 4 — Attach Persistent Volume (For Uploaded Images)
1. Open your Node.js service → **Settings** → **Volumes** → **+ Add Volume**.
2. Set Mount Path to:
   ```
   /data
   ```
3. Redeploy so Railway mounts `/data` (`RAILWAY_VOLUME_MOUNT_PATH`).

### Step 5 — Generate Public Domain & Test
1. Open your Node.js service → **Settings** → **Networking** → **Generate Domain**.
2. Visit:
   - `https://YOUR-RAILWAY-URL/` → Live Public Website
   - `https://YOUR-RAILWAY-URL/admin/login` → Admin Dashboard Login
   - `https://YOUR-RAILWAY-URL/api/health` → Verify `"database": "connected"`

You can also connect your custom domain (e.g. `mushairakvsdubai.org`) directly under **Settings → Networking → Custom Domain**!
