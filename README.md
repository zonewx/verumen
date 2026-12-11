# Verumen

Private asset management in one place. Verumen gives you an overview of what you own and how it develops over time, with separate areas for different kinds of assets on one shared platform.

[verumen.com](https://verumen.com)

---

## What it does

| Area | In short |
|---|---|
| **Home** | An overview of your account and every area, with search and quick actions. |
| **Finance** | Asset management & historical tracking. |
| **Skins** | Counter-Strike skin trades from purchase to sale, with performance and yearly summaries. |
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
REMINDER_SECRET=        # optional: signs reminder unsubscribe links (defaults to the service key)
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
server.js                API
supabase.js              Database and auth clients
setup.js                 First-run admin setup
frontend/src/
  main.jsx               Entry point
  App.jsx                Routing and session
  GlobalBar.jsx          Top bar
  HomePage.jsx           Account home

  Finance.jsx            Finance section list
  FinanceCapital.jsx     Asset management: accounts, check-ins, net worth
  capitalStats.js        Asset management calculations and number formatting
  FinanceDocuments.jsx   Document vault
  DocViewer.jsx          In-page document viewer and editor

  CSSkins.jsx            Skins tool
  SkinsPerformance.jsx   Skins performance charts
  SkinsSummary.jsx       Skins yearly summary
  tradeStats.js          Trade calculations

  SocialFeed.jsx         Feed
  FriendsPage.jsx        Friends
  ProfilePageView.jsx    Profiles
  ProfileEditPage.jsx    Edit profile
  SettingsPage.jsx       Account settings

  AdminPanel.jsx         Admin panel
  ModeratorPanel.jsx     Moderator panel
  ModLog.jsx             Moderation log
  DevTools.jsx           Developer tools
  AuthScreens.jsx        Sign-in and account screens

  term.jsx               Shared UI pieces (panels, buttons, badges)
  Select.jsx             Standard dropdown
  chartKit.js            Chart helpers
  ChartParts.jsx         Chart components
  icons.jsx              Icons
  ui.js                  Layout constants
  index.css              Global styles
  …                      Smaller helpers (session token, cache, presence, site lock, backdrops)
```

---

<sub>Verumen operates independently and is not affiliated with any other entity.</sub>
