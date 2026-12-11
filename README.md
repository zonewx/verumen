# Verumen

Private asset management in one place. Verumen gives you an overview of what you own and how it develops over time, with separate areas for different kinds of assets on one shared platform.

[verumen.com](https://verumen.com)

---

## What it does

| Area | In short |
|---|---|
| **Home** | An overview of your account and every area, with search and quick actions. |
| **Finance** | Your net worth across accounts and currencies, followed month by month, plus a private document vault. |
| **Skins** | CS2 skin trades from purchase to sale, with performance and yearly summaries. |
| **Social** | Profiles, friends and an activity feed, for the parts you choose to share. |

Your financial data is private to you by default. New areas are added as their own modules on the same platform.

## Platform

Accounts with email verification, public profiles with privacy controls, role-based administration and moderation, and hardened authentication.

---

## Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS v4 (Vercel) |
| Backend | Node.js, Express (Railway) |
| Data & auth | Supabase: PostgreSQL, Auth and Realtime |
| Email | Resend |
| Integrations | Steam Web API |

---

## Getting started

```bash
npm install
npm --prefix frontend install
npm run setup     # creates the admin account
npm run dev       # API on :3000, web on :5173 (proxies /api)
```

### Environment

Create `.env` in the project root:

```env
SUPABASE_URL=
SUPABASE_SERVICE_KEY=
SUPABASE_ANON_KEY=

APP_URL=https://verumen.com
BASE_URL=https://verumen.com
PORT=3000
# NODE_ENV=production   # set in production only (secure cookies)

ROOT_ADMIN_ID=          # auth user id of the root admin
RECOVERY_ADMIN_ID=      # optional

STEAM_API_KEY=          # Skins: inventory and Steam level
RESEND_API_KEY=         # optional: transactional email
```

---

## Deployment

| Target | Notes |
|---|---|
| **Railway** (API) | Configured in `railway.json`; starts with `node server.js`. |
| **Vercel** (web) | Root directory is `frontend/`; `vercel.json` routes `/api/*` to Railway. |

Every push to `main` deploys to both.

---

## Structure

```
server.js            API
supabase.js          Database and auth clients
setup.js             First-run admin setup
frontend/src/
  App.jsx            Routing and session
  GlobalBar.jsx      Top bar
  SocialFeed.jsx     Feed
  ProfilePageView.jsx
  AdminPanel.jsx
  ModeratorPanel.jsx
  CSSkins.jsx        Skins tool
```

---

<sub>Verumen operates independently and is not affiliated with any other entity.</sub>
