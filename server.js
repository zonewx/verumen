require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { Resend } = require('resend');
const { supabase, db, supabaseAnon } = require('./supabase');

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const APP_URL = process.env.APP_URL || 'https://verumen.com';

// Emails use the site's terminal design: a dark card with a mono header strip, the emerald "V" tile,
// mono labels and an outlined emerald button. Email clients only handle tables and inline styles,
// so everything here is written that way, with solid hex colours instead of transparency.
const EMAIL_MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";
const EMAIL_SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const EMAIL_ASCII = '. : - = + * x % # @ # % x * + = - : .';

// Colours used in every email. Text greys are a step lighter than on the site, because mail apps render on
// their own backgrounds and small grey text loses contrast quickly.
const EC = {
  page: '#09090b', card: '#111113', line: '#2f2f35', tile: '#09090b',
  heading: '#fafafa', text: '#d4d4d8', muted: '#a1a1aa', faint: '#8b8b94',
  green: '#10b981', btnBg: '#0c2b22', btnLine: '#17694f', btnText: '#6ee7b7',
};
// Outlook (outlook.com, the new Outlook app, Outlook for phones) recolours dark emails in dark mode: plain
// background colours turn grey and border colours turn white. Two defences:
// - Every background is also painted as a one-colour gradient (solid()), which Outlook leaves alone; clients
//   without gradient support still get the plain colour.
// - There are no CSS borders. Outlines and dividers are thin filled strips (frame() and divider()), painted the
//   same way, so they can't be flipped to white.
// Text colours are restored where Outlook marks what it changed (data-ogsc); other clients ignore those rules.
const solid = c => `background-color:${c};background-image:linear-gradient(${c},${c})`;
const EMAIL_DARK_FIX = [
  ['e-heading', EC.heading], ['e-text', EC.text], ['e-muted', EC.muted], ['e-faint', EC.faint],
  ['e-green', EC.green], ['e-btn-text', EC.btnText],
].map(([c, col]) => `[data-ogsc] .${c},[data-ogsb] .${c}{color:${col} !important}`).join('\n');
// A 1px outline of `color` around `inner`, with rounded corners of `radius` px (the inner part should use radius - 1)
const frame = (color, radius, inner, width = '') => `<table cellpadding="0" cellspacing="0" role="presentation" bgcolor="${color}" ${width ? `width="${width}" ` : ''}style="${width ? 'width:100%;' : ''}border-collapse:separate;border-radius:${radius}px;${solid(color)}"><tr><td style="padding:1px;border-radius:${radius}px">${inner}</td></tr></table>`;
const divider = () => `<tr><td height="1" bgcolor="${EC.line}" style="height:1px;line-height:1px;font-size:1px;${solid(EC.line)}">&nbsp;</td></tr>`;

function buildEmail({ title, heading, body, buttonText, buttonUrl, footerNote, footer = 'You received this email because of activity on your Verumen account.' }) {
  const year = new Date().getFullYear();
  const tile = frame(EC.line, 6, `<table cellpadding="0" cellspacing="0" role="presentation"><tr><td class="e-green" align="center" valign="middle" bgcolor="${EC.tile}" style="width:22px;height:22px;border-radius:5px;${solid(EC.tile)};font-family:${EMAIL_MONO};font-size:14px;font-weight:700;line-height:22px;color:${EC.green};text-shadow:0 0 8px rgba(16,185,129,0.7)">V</td></tr></table>`);
  const button = frame(EC.btnLine, 8, `<table cellpadding="0" cellspacing="0" role="presentation"><tr><td bgcolor="${EC.btnBg}" style="border-radius:7px;${solid(EC.btnBg)}"><a class="e-btn-text" href="${buttonUrl}" style="display:inline-block;padding:11px 22px;font-family:${EMAIL_MONO};font-size:13px;font-weight:600;color:${EC.btnText};text-decoration:none;letter-spacing:0.3px">${buttonText} &rarr;</a></td></tr></table>`);
  const linkBox = frame(EC.line, 6, `<table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr><td class="e-muted" bgcolor="${EC.page}" style="padding:9px 11px;border-radius:5px;${solid(EC.page)};font-family:${EMAIL_MONO};font-size:11px;line-height:1.6;color:${EC.muted};word-break:break-all">${buttonUrl}</td></tr></table>`, '100%');
  const card = `<table width="100%" cellpadding="0" cellspacing="0" role="presentation" bgcolor="${EC.card}" style="width:100%;border-collapse:separate;border-radius:11px;overflow:hidden;${solid(EC.card)}">

      <!-- Header strip: V tile + wordmark, page title on the right -->
      <tr><td style="padding:0 20px;height:44px">
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation"><tr>
          <td style="width:24px;padding:9px 0">${tile}</td>
          <td class="e-heading" style="padding-left:10px;font-family:${EMAIL_MONO};font-size:11px;font-weight:600;letter-spacing:3px;text-transform:uppercase;color:${EC.heading}">Verumen</td>
          <td class="e-muted" align="right" style="font-family:${EMAIL_MONO};font-size:10px;letter-spacing:2px;text-transform:uppercase;color:${EC.muted}">
            <span class="e-green" style="color:${EC.green}">&#9679;</span>&nbsp; ${title}
          </td>
        </tr></table>
      </td></tr>
      ${divider()}

      <!-- Content -->
      <tr><td style="padding:30px 28px 8px">
        <p class="e-heading" style="margin:0 0 12px;font-size:20px;font-weight:600;color:${EC.heading};line-height:1.3;letter-spacing:-0.2px">${heading}</p>
        <p class="e-text" style="margin:0;font-size:15px;color:${EC.text};line-height:1.7">${body}</p>
      </td></tr>

      <!-- Button: outlined emerald, like the site's primary buttons -->
      <tr><td style="padding:26px 28px 30px">${button}</td></tr>
      ${divider()}

      <!-- Note + copyable link -->
      <tr><td style="padding:20px 28px 26px">
        <p class="e-muted" style="margin:0 0 16px;font-size:13px;color:${EC.muted};line-height:1.7">${footerNote}</p>
        <p class="e-faint" style="margin:0 0 6px;font-family:${EMAIL_MONO};font-size:10px;letter-spacing:2px;text-transform:uppercase;color:${EC.faint}">Or copy this link</p>
        ${linkBox}
      </td></tr>
    </table>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="color-scheme" content="dark"/><meta name="supported-color-schemes" content="dark"/>
<title>${title}</title>
<style>
:root{color-scheme:dark;supported-color-schemes:dark}
${EMAIL_DARK_FIX}
</style>
</head>
<body bgcolor="${EC.page}" style="margin:0;padding:0;${solid(EC.page)};font-family:${EMAIL_SANS}">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" bgcolor="${EC.page}" style="${solid(EC.page)}">
  <tr><td align="center" bgcolor="${EC.page}" style="padding:44px 20px 40px;${solid(EC.page)}">

    <!-- ASCII rule -->
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:520px">
      <tr><td class="e-faint" align="center" style="padding-bottom:18px;font-family:${EMAIL_MONO};font-size:11px;letter-spacing:3px;color:#52525b;white-space:nowrap;overflow:hidden">${EMAIL_ASCII}</td></tr>
    </table>

    <!-- Card, inside a 1px outline -->
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:520px"><tr><td>
    ${frame(EC.line, 12, card, '100%')}
    </td></tr></table>

    <!-- Footer -->
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:520px">
      <tr><td class="e-faint" align="center" style="padding:20px 12px 0;font-family:${EMAIL_MONO};font-size:10px;line-height:1.8;letter-spacing:1px;color:${EC.faint}">
        &copy; ${year} VERUMEN<br/>${footer}
      </td></tr>
    </table>

  </td></tr>
</table>
</body></html>`;
}

// ── Email templates ─────────────────────────────────────────────────────────
// Single source for every email's wording. Real sends and the admin preview both render
// from here, so a preview always matches what users actually receive.
const escHtml = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const strong = v => `<strong class="e-heading" style="color:${EC.heading};font-weight:600">${escHtml(v)}</strong>`;
const EMAIL_TEMPLATES = {
  welcome: {
    label: 'Welcome (registration)',
    build: ({ username, url }) => ({
      subject: 'Verify your Verumen email address',
      title: 'Verify email', heading: 'Welcome to Verumen',
      body: `Your account (${strong(username)}) has been created. Click below to verify your email address and confirm it's yours.`,
      buttonText: 'Verify email', buttonUrl: url,
      footerNote: "This link expires in 24 hours. If you didn't create this account, you can safely ignore this email.",
    }),
  },
  'admin-verify': {
    label: 'Verify Email (admin)',
    build: ({ username, url }) => ({
      subject: 'Verify your Verumen email address',
      title: 'Verify email', heading: 'Verify your email',
      body: `An administrator has linked this email address to your Verumen account (${strong(username)}). Click below to confirm it's yours.`,
      buttonText: 'Verify email', buttonUrl: url,
      footerNote: "This link expires in 24 hours. If you weren't expecting this, you can safely ignore it.",
    }),
  },
  'change-email': {
    label: 'Confirm New Email (self)',
    build: ({ username, url }) => ({
      subject: 'Confirm your new Verumen email address',
      title: 'Confirm email', heading: 'Confirm your new email',
      body: `You asked to use this address for your Verumen account (${strong(username)}). Click below to confirm it.`,
      buttonText: 'Confirm email', buttonUrl: url,
      footerNote: "This link expires in 24 hours. If you didn't request this, you can safely ignore it — your email won't change.",
    }),
  },
  'change-email-notice': {
    label: 'Email Change Notice (old address)',
    build: ({ username, newEmail }) => ({
      subject: 'Your Verumen email address is being changed',
      title: 'Email change', heading: 'Email change requested',
      body: `Someone signed in to your Verumen account (${strong(username)}) and asked to change its email to ${strong(newEmail)}. Nothing changes until that address is confirmed. If this wasn't you, change your password right away.`,
      buttonText: 'Go to Verumen', buttonUrl: APP_URL,
      footerNote: 'If you made this request, no action is needed.',
    }),
  },
  reset: {
    label: 'Password Reset (self)',
    build: ({ url }) => ({
      subject: 'Reset your Verumen password',
      title: 'Password reset', heading: 'Reset your password',
      body: "Someone requested a password reset for the Verumen account associated with this email. If this wasn't you, you can safely ignore this email.",
      buttonText: 'Reset password', buttonUrl: url,
      footerNote: 'This link expires in 10 minutes.',
    }),
  },
  'checkin-reminder': {
    label: 'Monthly check-in reminder',
    build: ({ username, url, month, pending, total, unsubscribeUrl }) => ({
      subject: `Time to check in your balances for ${month}`,
      title: 'Check-in reminder', heading: 'Monthly check-in',
      body: `Hi ${strong(username)}, ${escHtml(month)} ends in about a week. ${pending && total
        ? `${strong(`${pending} of your ${total}`)} accounts haven't been updated this month. `
        : ''}Take a minute to update your account balances, so your net worth history stays accurate.`,
      buttonText: 'Check in now', buttonUrl: url,
      footerNote: `You get this on the 25th of each month because check-in reminders are on.<br/><a class="e-text" href="${unsubscribeUrl}" style="color:${EC.text}">Turn them off</a> with one click, or under Settings on Verumen.`,
      footer: 'You received this email because monthly check-in reminders are on for your Verumen account.',
    }),
  },
  'admin-reset': {
    label: 'Password Reset (admin)',
    build: ({ url }) => ({
      subject: 'Reset your Verumen password',
      title: 'Password reset', heading: 'Reset your password',
      body: 'An administrator has sent you a password reset link for your Verumen account.',
      buttonText: 'Reset password', buttonUrl: url,
      footerNote: 'This link expires in 10 minutes.',
    }),
  },
};
function renderEmail(type, vars) {
  const t = EMAIL_TEMPLATES[type].build(vars);
  return { subject: t.subject, html: buildEmail(t) };
}

// In-memory presence map — userId → last heartbeat timestamp
const _presence = new Map();
const isOnline = id => _presence.has(id) && Date.now() - _presence.get(id) < 2 * 60 * 1000;
setInterval(() => {
  const cutoff = Date.now() - 3 * 60 * 1000;
  for (const [id, ts] of _presence) if (ts < cutoff) _presence.delete(id);
}, 60 * 1000).unref();

// Simple in-memory rate limiter for auth routes
const rateLimitMap = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of rateLimitMap) if (now > v.resetAt) rateLimitMap.delete(k); }, 5 * 60 * 1000).unref();
// Requests arrive via Vercel's rewrite proxy, so req.ip is Vercel's address for everyone.
// Vercel forwards the real client IP in its own headers; prefer those. They could be spoofed
// by calling the Railway URL directly, so per-IP limits are only a first line: anything that
// sends email or can lock an account is also limited by a key the caller can't fake
// (email address, username, account id, or a global cap).
function clientIp(req) {
  const fwd = req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'] || req.headers['x-forwarded-for'];
  return (typeof fwd === 'string' && fwd.split(',')[0].trim()) || req.ip || req.socket.remoteAddress;
}
// Counts a hit against `key`; returns true once more than `max` hits land within the window.
function hitLimit(key, max, windowMs) {
  const now = Date.now();
  const record = rateLimitMap.get(key) || { count: 0, resetAt: now + windowMs };
  if (now > record.resetAt) { record.count = 0; record.resetAt = now + windowMs; }
  record.count++;
  rateLimitMap.set(key, record);
  return record.count > max;
}
// True when `key` already has `max` hits in its current window (checks without counting)
function isLimited(key, max) {
  const record = rateLimitMap.get(key);
  return !!record && Date.now() <= record.resetAt && record.count >= max;
}
function rateLimit(maxRequests, windowMs, label) {
  return (req, res, next) => {
    if (hitLimit(`${label}:${clientIp(req)}`, maxRequests, windowMs)) {
      return res.status(429).json({ error: 'Too many attempts. Please wait a minute and try again.' });
    }
    next();
  };
}
const authRateLimit = rateLimit(10, 60 * 1000, 'auth');          // 10 attempts per minute per IP
const publicRateLimit = rateLimit(30, 60 * 1000, 'public');      // unauthenticated data routes

const heavyRateLimitMap = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of heavyRateLimitMap) if (now > v) heavyRateLimitMap.delete(k); }, 5 * 60 * 1000).unref();
function heavyRateLimit(cooldownMs, label) {
  return (req, res, next) => {
    if (isStaffRole(req.role)) return next();
    const key = `${req.user?.id}:${label}`;
    const now = Date.now();
    const resetAt = heavyRateLimitMap.get(key);
    if (resetAt && now < resetAt) {
      const secsLeft = Math.ceil((resetAt - now) / 1000);
      return res.status(429).json({ error: `Please wait ${secsLeft}s before refreshing again.` });
    }
    heavyRateLimitMap.set(key, now + cooldownMs);
    next();
  };
}

// Per-account limit for logged-in routes that call external services (Steam, CSFloat).
// Keyed by user id rather than IP, so faking forwarding headers doesn't get around it.
function userRateLimit(max, windowMs, label) {
  return (req, res, next) => {
    if (hitLimit(`${label}:${req.user.id}`, max, windowMs)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
    }
    next();
  };
}

// Map with a size cap and per-entry TTL — the oldest entry is evicted once it's full,
// so caches keyed by user-supplied values can't grow without bound.
function boundedCache(maxEntries, ttlMs) {
  const m = new Map();
  return {
    get(k) {
      const e = m.get(k);
      if (!e) return undefined;
      if (Date.now() - e.ts > ttlMs) { m.delete(k); return undefined; }
      return e.v;
    },
    set(k, v) {
      m.delete(k);
      m.set(k, { v, ts: Date.now() });
      if (m.size > maxEntries) m.delete(m.keys().next().value);
    },
  };
}

// ilike treats % and _ as wildcards, so user input must be escaped to get an exact
// case-insensitive match (e.g. "a_b@x.com" must not match "a.b@x.com").
const escapeLike = v => String(v).replace(/[\\%_]/g, m => '\\' + m);

const app = express();
app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: false, // served behind Vercel/Railway CDN which sets its own
  crossOriginEmbedderPolicy: false,
}));

const allowedOrigins = process.env.NODE_ENV === 'production'
  ? [process.env.APP_URL || 'https://verumen.com']
  : ['http://localhost:5173', 'http://localhost:3000', 'http://localhost:4173'];
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(cookieParser());

// Default 100kb body limit, except routes that carry images — those parse
// with largeJson in the route itself. A global parser that ran first would reject their
// bodies with 413 before the route-level limit ever applied.
const LARGE_BODY_ROUTES = [
  ['PUT',  /^\/api\/users\/[^/]+\/profile$/],
  ['POST', /^\/api\/activity\/screenshot$/],
  ['POST', /^\/api\/documents$/],
  ['PUT',  /^\/api\/documents\/[^/]+\/content$/],
];
const smallJson = express.json({ limit: '100kb' });
const largeJson = express.json({ limit: '20mb' });
app.use((req, res, next) =>
  LARGE_BODY_ROUTES.some(([m, re]) => req.method === m && re.test(req.path)) ? next() : smallJson(req, res, next));

// ── Structured logging ──────────────────────────────────────────────────────
const log = {
  info:  (msg, data = {}) => console.log(JSON.stringify({ level: 'info',  ts: new Date().toISOString(), msg, ...data })),
  warn:  (msg, data = {}) => console.log(JSON.stringify({ level: 'warn',  ts: new Date().toISOString(), msg, ...data })),
  error: (msg, data = {}) => console.log(JSON.stringify({ level: 'error', ts: new Date().toISOString(), msg, ...data })),
};

// Request logger middleware
app.use((req, res, next) => {
  if (req.path.startsWith('/api')) {
    const start = Date.now();
    res.on('finish', () => {
      if (res.statusCode >= 400) {
        log.warn('request', { method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - start });
      }
    });
  }
  next();
});

const FRONTEND_DIST = process.env.STATERA_FRONTEND || null;
if (FRONTEND_DIST) {
  const fs = require('fs');
  if (fs.existsSync(FRONTEND_DIST)) app.use(express.static(FRONTEND_DIST));
}

// Cached registration state — injected into index.html so the frontend knows
// the value synchronously before any API call completes.
let _allowRegistrationCached = true;
db.from('app_settings').select('value').eq('key', 'allowRegistration').single()
  .then(({ data }) => { if (data) _allowRegistrationCached = data.value !== 'false'; })
  .catch(() => {});

// ── Site lockdown ───────────────────────────────────────────────────────────
// An emergency switch for developers (Developer tools → Shutdown). While locked, the API refuses every request
// that doesn't come from a developer account, only developers can sign in, and shared trade pages show a locked
// notice. The state lives in the single-row table site_shutdown (id = 1) so it survives restarts; it's cached here
// and re-read every 30 s, which also means it can be flipped straight from Supabase (tick/untick "shutdown" in the
// table editor, or: update site_shutdown set shutdown = false where id = 1;).
const LOCKDOWN_OFF = { locked: false, since: null, by: null, message: '' };
let _lockdown = { ...LOCKDOWN_OFF };
const lockdownFromRow = row => row?.shutdown
  ? { locked: true, since: row.locked_at || null, by: row.locked_by || null, message: row.message || '' }
  : { ...LOCKDOWN_OFF };
async function loadLockdown() {
  const { data, error } = await db.from('site_shutdown').select('shutdown, message, locked_at, locked_by').eq('id', 1).maybeSingle();
  if (error) { log.error('site_shutdown read failed', { error: error.message }); return; } // keep the last known state
  _lockdown = lockdownFromRow(data);
}
loadLockdown().catch(() => {});
setInterval(() => { loadLockdown().catch(() => {}); }, 30 * 1000).unref();

// Requests that stay open while locked: health, the status check (the frontend reads the lock from it),
// login/refresh/logout (login itself refuses non-developers while locked), the lockdown control itself, and
// /api/init — the page-load bootstrap, which only carries the refresh cookie (no Authorization header), so the
// role can't be checked here; /api/init does that check itself once it has the session, and refuses everyone
// but developers.
const LOCKDOWN_OPEN_PATHS = new Set(['/api/health', '/api/auth/status', '/api/auth/login', '/api/auth/refresh', '/api/auth/logout', '/api/dev/lockdown', '/api/init']);
const lockedResponse = res => res.status(503).json({ error: 'Verumen is temporarily unavailable. Please try again later.', locked: true, message: _lockdown.message || '' });
async function roleFromRequest(req) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token || !supabaseAnon) return null;
  try {
    const { data: { user } } = await supabaseAnon.auth.getUser(token);
    if (!user) return null;
    const { data: profile } = await db.from('profiles').select('role').eq('id', user.id).single();
    return profile?.role || null;
  } catch { return null; }
}
app.use(async (req, res, next) => {
  if (!_lockdown.locked) return next();
  // Express matches routes case-insensitively ("/API/feed" reaches /api/feed), so the checks use a
  // lower-cased path; otherwise changing the case of the URL would skip the lock
  const p = req.path.toLowerCase();
  const isApi = p.startsWith('/api');
  const isTradePage = p.startsWith('/trade/');
  if (!isApi && !isTradePage) return next(); // the frontend app itself loads and shows the lock screen
  if (isApi && LOCKDOWN_OPEN_PATHS.has(p)) return next();
  if (await roleFromRequest(req) === 'developer') return next();
  if (isTradePage) return res.status(503).send(buildTradePageHtml({ error: 'Verumen is temporarily unavailable' }));
  return lockedResponse(res);
});

// ── Health check ───────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', uptime: Math.floor(process.uptime()), ts: new Date().toISOString() });
});

// ── Session revocation ──────────────────────────────────────────────────────
// A password reset stamps profiles.password_changed_at. Any session that was signed into
// before that moment is rejected. Supabase's `amr` claim carries the original sign-in time
// and survives token refreshes, so a refreshed old session is still recognised as old.
function sessionStartedAt(accessToken) {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString());
    const times = (payload.amr || []).map(a => a.timestamp).filter(Number.isFinite);
    return (times.length ? Math.min(...times) : payload.iat) * 1000;
  } catch { return 0; }
}
const CLOCK_SKEW_MS = 10 * 1000;
function sessionRevoked(accessToken, passwordChangedAt) {
  if (!passwordChangedAt) return false;
  return sessionStartedAt(accessToken) < new Date(passwordChangedAt).getTime() - CLOCK_SKEW_MS;
}
const markPasswordChanged = userId =>
  db.from('profiles').update({ password_changed_at: new Date().toISOString() }).eq('id', userId);

// ── Root admin identity ─────────────────────────────────────────────────────
// The root admin and its recovery account are identified by their immutable auth user id,
// never by username — usernames can be changed, so a name-based check could be claimed just
// by renaming an account. If an id isn't configured, nobody matches (fails closed).
const ROOT_ADMIN_ID = process.env.ROOT_ADMIN_ID || null;
const RECOVERY_ADMIN_ID = process.env.RECOVERY_ADMIN_ID || null;
if (!ROOT_ADMIN_ID) log.warn('ROOT_ADMIN_ID not set — root-admin-only actions are disabled');
const isRootAdmin = id => !!ROOT_ADMIN_ID && id === ROOT_ADMIN_ID;
// Roles: user < moderator < admin < developer. A developer can do everything an admin can (plus the
// frontend dev tools). The developer role is only ever set directly in the database, never through the API.
const isAdminRole = role => role === 'admin' || role === 'developer';
const isStaffRole = role => isAdminRole(role) || role === 'moderator';
const isRecoveryAdmin = id => !!RECOVERY_ADMIN_ID && id === RECOVERY_ADMIN_ID;
// Display name reserved for the root admin, so no other account can pose as it
const RESERVED_USERNAME = 'admin';

// ── Auth middleware ─────────────────────────────────────────────────────────
async function requireUser(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Not authenticated' });
  // Verify via supabaseAnon.auth.getUser(token): calls Supabase's /auth/v1/user endpoint
  // which verifies the JWT signature and checks live session state (catches revocations).
  // Uses the anon client so the service-role clients (supabase, db) are never touched.
  if (!supabaseAnon) return res.status(500).json({ error: 'Auth not configured' });
  const { data: { user }, error } = await supabaseAnon.auth.getUser(token);
  if (error || !user) return res.status(401).json({ error: 'Invalid or expired session' });
  req.user = user;
  const { data: profile } = await db.from('profiles').select('username, role, email, email_verified, password_changed_at').eq('id', user.id).single();
  if (!profile) return res.status(401).json({ error: 'Profile not found' });
  if (sessionRevoked(token, profile.password_changed_at)) return res.status(401).json({ error: 'Your password was reset. Please log in again.' });
  // Same rule as /api/auth/login — a token obtained some other way mustn't skip verification
  if (profile.email && !profile.email_verified) return res.status(403).json({ error: 'Please verify your email address before continuing.' });
  req.username = profile.username;
  req.role = profile.role;
  next();
}

async function requireModerator(req, res, next) {
  await requireUser(req, res, () => {
    if (!isStaffRole(req.role)) {
      return res.status(403).json({ error: 'Moderator access required' });
    }
    next();
  });
}

async function requireAdmin(req, res, next) {
  await requireUser(req, res, () => {
    if (!isAdminRole(req.role)) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    next();
  });
}

// ── Auth routes ─────────────────────────────────────────────────────────────
app.get('/api/auth/status', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store'); // registration / lock state must always be current
  const [{ count, error: countErr }, { data: settings }] = await Promise.all([
    db.from('profiles').select('*', { count: 'exact', head: true }),
    db.from('app_settings').select('key, value'),
  ]);
  const s = {};
  (settings || []).forEach(r => { s[r.key] = r.value; });
  const allowRegistration = s.allowRegistration !== 'false';
  const userLimit = parseInt(s.userLimit || '0', 10);
  const userCount = count || 0;
  const reachedLimit = userLimit > 0 && userCount >= userLimit;
  // If the count query failed, assume users exist so the frontend stays on login
  const hasUsers = countErr ? true : userCount > 0;
  res.json({ hasUsers, allowRegistration, userLimit, reachedLimit, siteLocked: !!_lockdown.locked, lockMessage: _lockdown.locked ? (_lockdown.message || '') : '' });
});

app.post('/api/auth/register', authRateLimit, async (req, res) => {
  const { username, password, country, email } = req.body;
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return res.status(400).json({ error: 'Username and password required.' });
  const { data: regSetting } = await db.from('app_settings').select('value').eq('key', 'allowRegistration').single();
  if (regSetting && regSetting.value === 'false') return res.status(403).json({ error: 'Registration is currently disabled.' });
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username.trim())) return res.status(400).json({ error: 'Username must be 3-20 characters, letters/numbers/underscore only.' });
  if (username.trim().toLowerCase() === RESERVED_USERNAME) return res.status(400).json({ error: 'Username already taken.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return res.status(400).json({ error: 'A valid email address is required.' });
  if (country !== undefined && country !== '' && !/^[a-z]{2}$/.test(country)) return res.status(400).json({ error: 'Invalid country code.' });
  const { data: existing } = await db.from('profiles').select('id').ilike('username', escapeLike(username.trim())).single();
  if (existing) return res.status(400).json({ error: 'Username already taken.' });
  const { data: existingEmail } = await db.from('profiles').select('id').ilike('email', escapeLike(email.trim())).single();
  if (existingEmail) return res.status(400).json({ error: 'Unable to complete registration. Please check your details and try again.' });
  const [{ count }, { data: limitSetting }] = await Promise.all([
    db.from('profiles').select('*', { count: 'exact', head: true }),
    db.from('app_settings').select('value').eq('key', 'userLimit').single(),
  ]);
  const userLimit = parseInt(limitSetting?.value || '0', 10);
  if (userLimit > 0 && count >= userLimit) return res.status(400).json({ error: `User limit of ${userLimit} reached.` });
  const fakeEmail = `${username.trim().toLowerCase()}@statera.local`;
  const { data: authData, error: authError } = await supabase.auth.admin.createUser({ email: fakeEmail, password, email_confirm: true });
  if (authError) return res.status(400).json({ error: authError.message });
  // Registration never grants staff roles — the admin account is created by `npm run setup`
  const { error: profileError } = await db.from('profiles').insert({ id: authData.user.id, username: username.trim(), role: 'user', bio: '', steam_id: '', public_inventory: false, public_holdings: false, country: country || 'se', email: email.trim().toLowerCase(), email_verified: false });
  if (profileError) return res.status(500).json({ error: profileError.message });
  const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({ email: fakeEmail, password });
  if (signInError) return res.status(500).json({ error: signInError.message });
  // Send verification email — 24h expiry since new users may not check immediately
  if (resend) {
    const vToken = crypto.randomBytes(32).toString('hex');
    const vExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await db.from('email_verification_tokens').insert({ username: username.trim(), email: email.trim().toLowerCase(), token: vToken, expires_at: vExpiry });
    const verifyUrl = `${APP_URL}/?email_token=${vToken}`;
    resend.emails.send({
      from: 'Verumen <noreply@verumen.com>',
      to: email.trim(),
      ...renderEmail('welcome', { username: username.trim(), url: verifyUrl }),
    }).catch(e => log.error('registration verify email failed', { error: e.message }));
  }
  // Don't log the user in — require email verification first
  res.json({ success: true, needsVerification: true, username: username.trim() });
});

const REFRESH_COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  maxAge: 6 * 60 * 60 * 1000,
  path: '/',
};

app.post('/api/auth/login', authRateLimit, async (req, res) => {
  const { username, password } = req.body;
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return res.status(400).json({ error: 'Username and password required.' });
  // Failed logins are counted per username+IP (tight) and per username across all IPs (looser).
  // A single source gets locked out after 10 misses without locking the real owner out; it
  // takes 50 misses from anywhere — i.e. a deliberate attack — before the account itself pauses.
  const name = username.trim().toLowerCase();
  const pairKey = `login-pair:${name}:${clientIp(req)}`;
  const userKey = `login-user:${name}`;
  const LOGIN_WINDOW = 15 * 60 * 1000;
  if (isLimited(pairKey, 10) || isLimited(userKey, 50)) {
    return res.status(429).json({ error: 'Too many failed attempts for this account. Please wait 15 minutes and try again.' });
  }
  const email = `${name}@statera.local`;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    hitLimit(pairKey, 10, LOGIN_WINDOW);
    hitLimit(userKey, 50, LOGIN_WINDOW);
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  rateLimitMap.delete(pairKey);
  rateLimitMap.delete(userKey);
  const { data: profile } = await db.from('profiles').select('username, role, email, email_verified').eq('id', data.user.id).single();
  if (!profile) return res.status(401).json({ error: 'Invalid username or password.' });
  if (profile.email && !profile.email_verified) {
    return res.status(403).json({ error: 'Please verify your email address before signing in. Check your inbox for the verification link.' });
  }
  if (_lockdown.locked && profile.role !== 'developer') {
    return res.status(503).json({ error: 'Your account can’t sign in while Verumen is unavailable. Please try again later.', locked: true, message: _lockdown.message || '' });
  }
  res.cookie('refresh_token', data.session.refresh_token, REFRESH_COOKIE_OPTS);
  res.json({ success: true, username: profile.username, role: profile.role, token: data.session.access_token });
});

app.post('/api/auth/refresh', async (req, res) => {
  const refreshToken = req.cookies.refresh_token;
  if (!refreshToken) return res.status(401).json({ error: 'No refresh token' });
  const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
  if (error) return res.status(401).json({ error: 'Session expired. Please log in again.' });
  const { data: p } = await db.from('profiles').select('password_changed_at').eq('id', data.user.id).single();
  if (sessionRevoked(data.session.access_token, p?.password_changed_at)) {
    res.clearCookie('refresh_token', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/' });
    return res.status(401).json({ error: 'Your password was reset. Please log in again.' });
  }
  res.cookie('refresh_token', data.session.refresh_token, REFRESH_COOKIE_OPTS);
  res.json({ token: data.session.access_token });
});

// Single round-trip bootstrap: refresh session + fetch critical data in parallel
app.get('/api/init', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // Run app-status queries + session refresh in parallel
  const [statusResult, refreshResult] = await Promise.allSettled([
    Promise.all([
      db.from('profiles').select('*', { count: 'exact', head: true }),
      db.from('app_settings').select('key, value'),
    ]),
    req.cookies.refresh_token
      ? supabase.auth.refreshSession({ refresh_token: req.cookies.refresh_token })
      : Promise.resolve(null),
  ]);

  const [{ count, error: countErr } = {}, { data: settings } = {}] =
    statusResult.status === 'fulfilled' ? statusResult.value : [{}, {}];
  const s = {};
  (settings || []).forEach(r => { s[r.key] = r.value; });
  const allowRegistration = s.allowRegistration !== 'false';
  const userLimit = parseInt(s.userLimit || '0', 10);
  const reachedLimit = userLimit > 0 && (count || 0) >= userLimit;
  const hasUsers = countErr ? true : (count || 0) > 0;
  const baseStatus = { hasUsers, allowRegistration, userLimit, reachedLimit };

  const session = refreshResult.status === 'fulfilled' ? refreshResult.value?.data?.session : null;
  // While locked, only a developer's session gets past this route (see LOCKDOWN_OPEN_PATHS)
  if (!session) return _lockdown.locked ? lockedResponse(res) : res.json({ ...baseStatus, ok: false });
  const userId = refreshResult.value.data.user.id;
  const { data: pwRow } = await db.from('profiles').select('password_changed_at').eq('id', userId).single();
  if (sessionRevoked(session.access_token, pwRow?.password_changed_at)) {
    res.clearCookie('refresh_token', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/' });
    return _lockdown.locked ? lockedResponse(res) : res.json({ ...baseStatus, ok: false });
  }

  res.cookie('refresh_token', session.refresh_token, REFRESH_COOKIE_OPTS);

  // Fetch profile + friendships + announcements in parallel
  const [profileRes, friendshipsRes, announcementsRes] = await Promise.allSettled([
    db.from('profiles').select('username, role').eq('id', userId).single(),
    db.from('friendships').select('requester_id, addressee_id, status').or(`requester_id.eq.${userId},addressee_id.eq.${userId}`),
    db.from('announcements').select('*').order('created_at', { ascending: false }).limit(10),
  ]);

  const profile = profileRes.value?.data;
  if (!profile) return _lockdown.locked ? lockedResponse(res) : res.json({ ...baseStatus, ok: false });
  if (_lockdown.locked && profile.role !== 'developer') return lockedResponse(res);

  const friendships = friendshipsRes.value?.data || [];
  const announcements = announcementsRes.value?.data || [];

  const accepted = friendships.filter(f => f.status === 'accepted');
  const incoming = friendships.filter(f => f.status === 'pending' && f.addressee_id === userId);
  const outgoing = friendships.filter(f => f.status === 'pending' && f.requester_id === userId);
  const friendIds = accepted.map(f => f.requester_id === userId ? f.addressee_id : f.requester_id);
  const feedIds = [...new Set([...friendIds, userId])];
  const allProfileIds = [...new Set([...feedIds, ...incoming.map(f => f.requester_id), ...outgoing.map(f => f.addressee_id)])];

  // Fetch activity + all needed profiles in parallel
  const [activityRes, profilesRes] = await Promise.allSettled([
    db.from('activity').select('id, user_id, type, payload, created_at').in('user_id', feedIds).order('created_at', { ascending: false }).limit(FEED_FETCH),
    db.from('profiles').select('id, username, avatar_base64, bio, role').in('id', allProfileIds),
  ]);

  const activity = activityRes.value?.data || [];
  const profiles = profilesRes.value?.data || [];
  const profileMap = Object.fromEntries(profiles.map(p => [p.id, p]));

  // Same visibility and formatting as /api/feed, so the first load shows exactly what a refresh would
  const visibleActivity = (await visibleToViewer(dropStaleFriendPosts(activity), userId).catch(() => [])).slice(0, FEED_SIZE);
  const feed = visibleActivity.map(a => formatFeedItem(a, profileMap[a.user_id]));

  const fmt = p => ({ username: p.username, avatarBase64: p.avatar_base64, bio: p.bio, role: p.role, isOnline: isOnline(p.id) });
  const friends = {
    friends: friendIds.map(id => profileMap[id]).filter(Boolean).map(fmt),
    incoming: incoming.map(f => profileMap[f.requester_id]).filter(Boolean).map(fmt),
    outgoing: outgoing.map(f => profileMap[f.addressee_id]?.username).filter(Boolean),
  };

  res.json({
    ...baseStatus,
    ok: true,
    token: session.access_token,
    username: profile.username,
    role: profile.role,
    feed,
    friends,
    announcements,
  });
});

app.post('/api/auth/logout', async (req, res) => {
  res.clearCookie('refresh_token', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/' });
  res.json({ success: true });
});

app.post('/api/auth/change-password', requireUser, authRateLimit, async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!newPassword || newPassword.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  const email = `${req.username.toLowerCase()}@statera.local`;
  const { error: verifyError } = await supabase.auth.signInWithPassword({ email, password: currentPassword });
  if (verifyError) return res.status(401).json({ error: 'Current password is incorrect.' });
  const { error } = await supabase.auth.admin.updateUserById(req.user.id, { password: newPassword });
  if (error) return res.status(500).json({ error: error.message });
  // Revoke every other session so a stolen session doesn't survive the password change
  const jwt = req.headers.authorization?.replace('Bearer ', '');
  await supabase.auth.admin.signOut(jwt, 'others').catch(e => log.warn('signOut others failed', { error: e.message }));
  res.json({ success: true });
});

// Own account details for the Settings page
app.get('/api/auth/me', requireUser, async (req, res) => {
  const [{ data: profile }, { data: pending }] = await Promise.all([
    db.from('profiles').select('username, email, email_verified').eq('id', req.user.id).single(),
    db.from('email_verification_tokens').select('email, expires_at').eq('username', req.username).eq('used', false)
      .gt('expires_at', new Date().toISOString()).order('expires_at', { ascending: false }).limit(1),
  ]);
  res.json({
    username: profile?.username,
    isRootAdmin: isRootAdmin(req.user.id),
    email: profile?.email || null,
    emailVerified: !!profile?.email_verified,
    pendingEmail: pending?.[0]?.email || null,
  });
});

// Self-service email change. Requires the current password (so a hijacked session can't
// redirect the account's email and then take it over via password reset), and only takes
// effect once the link sent to the NEW address is clicked (/api/auth/verify-email).
app.post('/api/auth/change-email', requireUser, authRateLimit, async (req, res) => {
  const { email, password } = req.body || {};
  const newEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (!password) return res.status(400).json({ error: 'Enter your current password.' });
  if (!resend) return res.status(500).json({ error: 'Email service is not configured.' });
  const { error: pwErr } = await supabase.auth.signInWithPassword({ email: `${req.username.toLowerCase()}@statera.local`, password });
  if (pwErr) return res.status(401).json({ error: 'Current password is incorrect.' });
  const { data: me } = await db.from('profiles').select('email').eq('id', req.user.id).single();
  if (me?.email && me.email.toLowerCase() === newEmail) return res.status(400).json({ error: 'That is already your email address.' });
  const { data: taken } = await db.from('profiles').select('id').ilike('email', escapeLike(newEmail)).neq('id', req.user.id).limit(1);
  if (taken?.length) return res.status(400).json({ error: 'That email address is already in use.' });

  // Only one pending change at a time
  await db.from('email_verification_tokens').update({ used: true }).eq('username', req.username).eq('used', false);
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const { error: insErr } = await db.from('email_verification_tokens').insert({ username: req.username, email: newEmail, token, expires_at: expiresAt });
  if (insErr) return res.status(500).json({ error: 'Could not start the email change. Please try again.' });
  try {
    await resend.emails.send({
      from: 'Verumen <noreply@verumen.com>',
      to: newEmail,
      ...renderEmail('change-email', { username: req.username, url: `${APP_URL}/?email_token=${token}` }),
    });
  } catch (e) {
    log.error('change-email send failed', { error: e.message });
    return res.status(500).json({ error: 'Could not send the confirmation email. Please try again.' });
  }
  // Heads-up to the current address so an unexpected request is noticed before it's confirmed
  if (me?.email) {
    resend.emails.send({
      from: 'Verumen <noreply@verumen.com>',
      to: me.email,
      ...renderEmail('change-email-notice', { username: req.username, newEmail }),
    }).catch(e => log.error('change-email notice to old address failed', { error: e.message }));
  }
  res.json({ success: true, pendingEmail: newEmail });
});

app.post('/api/auth/forgot-password', authRateLimit, async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
  if (!email) return res.status(400).json({ error: 'Enter your email address.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  // At most 3 reset emails per address per hour, however many IPs ask. Over the limit we still
  // answer "success" so the response doesn't reveal whether the address has an account.
  if (hitLimit(`reset-email:${String(email).trim().toLowerCase()}`, 3, 60 * 60 * 1000)) {
    await new Promise(r => setTimeout(r, 400));
    return res.json({ success: true });
  }
  // Always respond with success to prevent email enumeration; add delay for non-existing emails to match timing of the full send path
  const { data: profile } = await db.from('profiles').select('username, email').ilike('email', escapeLike(email.trim())).single();
  if (!profile?.email) { await new Promise(r => setTimeout(r, 400)); return res.json({ success: true }); }
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 minutes
  await db.from('password_reset_tokens').insert({ username: profile.username, token, expires_at: expiresAt });
  if (resend) {
    const resetUrl = `${APP_URL}/?reset_token=${token}`;
    await resend.emails.send({
      from: 'Verumen <noreply@verumen.com>',
      to: profile.email,
      ...renderEmail('reset', { url: resetUrl }),
    }).catch(e => log.error('resend failed', { error: e.message }));
  }
  res.json({ success: true });
});

app.post('/api/auth/reset-password', authRateLimit, async (req, res) => {
  const { token, password } = req.body;
  if (typeof token !== 'string' || typeof password !== 'string' || !token || !password) return res.status(400).json({ error: 'Token and password required.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  const { data: resetEntry } = await db.from('password_reset_tokens').select('*').eq('token', token).eq('used', false).single();
  if (!resetEntry || new Date(resetEntry.expires_at) < new Date()) {
    return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
  }
  // Mark token used atomically before changing password to prevent TOCTOU race.
  // .select() is required — without it Supabase JS v2 returns count:null (no body), so
  // count===0 never fires. With .select() an empty array means 0 rows were updated (already used).
  const { data: updated } = await db.from('password_reset_tokens').update({ used: true }).eq('token', token).eq('used', false).select('token');
  if (!updated || updated.length === 0) return res.status(400).json({ error: 'This reset link has already been used.' });
  const { data: profile } = await db.from('profiles').select('id').eq('username', resetEntry.username).single();
  if (!profile) return res.status(404).json({ error: 'User not found.' });
  const { error } = await supabase.auth.admin.updateUserById(profile.id, { password });
  if (error) return res.status(500).json({ error: error.message });
  await markPasswordChanged(profile.id);
  res.json({ success: true });
});

// ── Profile routes ──────────────────────────────────────────────────────────
// Without ?q: every user — staff only (moderator panel). With ?q: up to 20 users whose username or bio
// contains it (search boxes, any signed-in user). The full list isn't open to everyone: it's the whole
// user directory, avatars included.
app.get('/api/users', requireUser, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 50) : '';
  if (!q && !isStaffRole(req.role)) return res.status(403).json({ error: 'Search for a user by name.' });
  let query = db.from('profiles').select('username, role, bio, public_inventory, avatar_base64, created_at');
  if (q) {
    // Commas, brackets and * have meaning inside or(), so they're dropped from the term
    const term = escapeLike(q.replace(/[,()"*]/g, ''));
    if (!term) return res.json([]);
    query = query.or(`username.ilike.*${term}*,bio.ilike.*${term}*`).order('username').limit(20);
  }
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });
  res.json(data.map(p => ({ username: p.username, role: p.role, bio: p.bio, publicInventory: p.public_inventory, avatarBase64: p.avatar_base64 || null, createdAt: p.created_at })));
});

app.get('/api/users/:username/profile', async (req, res) => {
  const { data, error } = await db.from('profiles').select('*').ilike('username', escapeLike(req.params.username)).single();
  if (error || !data) return res.status(404).json({ error: 'User not found' });
  if (data.is_public === false) {
    const token = req.headers.authorization?.replace('Bearer ', '');
    let authenticated = false;
    if (token && supabaseAnon) { const { data: { user } } = await supabaseAnon.auth.getUser(token); if (user) authenticated = true; }
    if (!authenticated) return res.json({ username: data.username, avatarBase64: data.avatar_base64, isPrivate: true });
  }
  res.json({ username: data.username, role: data.role, bio: data.bio, country: data.country || 'se', isPublic: data.is_public !== false, publicInventory: data.public_inventory, publicCsTrades: data.public_cs_trades || false, steamId: data.steam_verified ? (data.steam_id || null) : null, steamVerified: data.steam_verified || false, steamLevel: data.steam_verified ? (data.steam_level || 0) : 0, showcaseItems: data.showcase_items || [], avatarBase64: data.avatar_base64, createdAt: data.created_at });
});

app.put('/api/users/:username/profile', requireUser, largeJson, async (req, res) => {
  if (req.username !== req.params.username) return res.status(403).json({ error: "Cannot edit another user's profile." });
  const { bio, steamId, publicInventory, publicCsTrades, avatarBase64, country, isPublic } = req.body;
  const update = {};
  if (bio !== undefined && typeof bio !== 'string') return res.status(400).json({ error: 'Invalid bio.' });
  if (steamId !== undefined && typeof steamId !== 'string') return res.status(400).json({ error: 'Invalid Steam ID.' });
  if (avatarBase64 !== undefined && avatarBase64 !== null && typeof avatarBase64 !== 'string') return res.status(400).json({ error: 'Invalid image.' });
  if (bio !== undefined) { if (bio.length > 500) return res.status(400).json({ error: 'Bio must be 500 characters or fewer.' }); update.bio = bio; }
  if (country !== undefined) { if (typeof country !== 'string' || !/^[a-z]{2}$/.test(country)) return res.status(400).json({ error: 'Invalid country code.' }); update.country = country; }
  if (steamId !== undefined) { if (steamId.length > 64) return res.status(400).json({ error: 'Invalid Steam ID.' }); update.steam_id = steamId; if (steamId !== (await db.from('profiles').select('steam_id').eq('id', req.user.id).single()).data?.steam_id) update.steam_verified = false; }
  if (publicInventory !== undefined) update.public_inventory = !!publicInventory;
  if (publicCsTrades !== undefined) update.public_cs_trades = !!publicCsTrades;
  if (isPublic !== undefined) update.is_public = !!isPublic;
  if (avatarBase64 !== undefined) {
    if (avatarBase64 && avatarBase64.length > 1.5 * 1024 * 1024) return res.status(400).json({ error: 'Avatar too large. Maximum 1.5 MB.' });
    const ALLOWED_IMG = ['data:image/jpeg;', 'data:image/jpg;', 'data:image/png;', 'data:image/webp;', 'data:image/gif;'];
    if (avatarBase64 && !ALLOWED_IMG.some(p => avatarBase64.startsWith(p))) return res.status(400).json({ error: 'Invalid image format. JPEG, PNG, WebP or GIF only.' });
    update.avatar_base64 = avatarBase64;
  }
  const { data, error } = await db.from('profiles').update(update).eq('id', req.user.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true, profile: { username: data.username, bio: data.bio, country: data.country, steamId: data.steam_id, publicInventory: data.public_inventory, publicCsTrades: data.public_cs_trades || false, avatarBase64: data.avatar_base64, steamLevel: data.steam_level } });
});

// Change username
app.put('/api/users/:username/username', requireUser, async (req, res) => {
  if (req.username !== req.params.username) return res.status(403).json({ error: "Cannot edit another user's profile." });
  const { newUsername } = req.body;
  if (!newUsername) return res.status(400).json({ error: 'Username is required.' });
  // Validate format: 3-20 chars, letters/numbers/underscores only
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(newUsername)) return res.status(400).json({ error: 'Username must be 3-20 characters and contain only letters, numbers, and underscores.' });
  // Check uniqueness (case-insensitive)
  // The root admin keeps its name, and nobody else may take the reserved one
  if (isRootAdmin(req.user.id)) return res.status(403).json({ error: 'This username cannot be changed.' });
  if (newUsername.toLowerCase() === RESERVED_USERNAME) return res.status(409).json({ error: 'Username is already taken.' });
  const { data: existing } = await db.from('profiles').select('id').ilike('username', escapeLike(newUsername)).single();
  if (existing && existing.id !== req.user.id) return res.status(409).json({ error: 'Username is already taken.' });
  // Login derives the auth email from the username, so it must change in step or the user is
  // locked out of signing in with their new name. Update auth first; only then the profile.
  const oldUsername = req.username;
  const { error: authErr } = await supabase.auth.admin.updateUserById(req.user.id, { email: `${newUsername.toLowerCase()}@statera.local`, email_confirm: true });
  if (authErr) return res.status(500).json({ error: 'Could not update login: ' + authErr.message });
  const { data, error } = await db.from('profiles').update({ username: newUsername }).eq('id', req.user.id).select().single();
  if (error) {
    await supabase.auth.admin.updateUserById(req.user.id, { email: `${oldUsername.toLowerCase()}@statera.local`, email_confirm: true });
    return res.status(500).json({ error: error.message });
  }
  // Pending reset / verification links are keyed by username — carry them over
  await Promise.all([
    db.from('password_reset_tokens').update({ username: newUsername }).eq('username', oldUsername),
    db.from('email_verification_tokens').update({ username: newUsername }).eq('username', oldUsername),
  ]);
  res.json({ success: true, username: data.username });
});

// "Public profile" off means the profile needs a logged-in viewer. The profile route enforces
// it; every per-profile data endpoint must too, or logged-out visitors can read around it.
async function viewerMayAccess(req, profile) {
  if (profile.is_public !== false) return true;
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token || !supabaseAnon) return false;
  const { data } = await supabaseAnon.auth.getUser(token);
  return !!data?.user;
}
const PRIVATE_PROFILE_ERROR = { error: 'This profile is private. Log in to view it.' };

// Server-rendered trade share page — handles og: meta tags for link previews (Discord, etc.)
function buildTradePageHtml(opts) {
  // Terminal design, matching the app: dark panels with mono header strips, mono labels and values,
  // emerald accents, and the "V" tile + VERUMEN wordmark in the top bar.
  const BASE = process.env.APP_URL || 'https://verumen.com';
  const e = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";
  const css = `*{box-sizing:border-box;margin:0;padding:0}
body{background:#09090b;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;min-height:100vh}
a{color:inherit;text-decoration:none}
.mono{font-family:${MONO}}
.bar{position:sticky;top:0;z-index:5;height:64px;background:rgba(9,9,11,.85);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid rgba(39,39,42,.9)}
.bar-in{max-width:1200px;height:100%;margin:0 auto;padding:0 24px;display:flex;align-items:center}
.brand{display:flex;align-items:center;gap:10px}
.tile{width:28px;height:28px;border-radius:6px;border:1px solid #27272a;background:#09090b;display:flex;align-items:center;justify-content:center;font-family:${MONO};font-weight:700;font-size:15px;color:#34d399;text-shadow:0 0 8px rgba(16,185,129,.7)}
.word{font-family:${MONO};font-size:12px;font-weight:600;letter-spacing:.25em;text-transform:uppercase;color:#f4f4f5}
.card{position:relative;background:rgba(9,9,11,.78);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(39,39,42,.9);border-radius:12px;box-shadow:0 25px 50px -12px rgba(0,0,0,.6)}
.bg{position:fixed;inset:0;z-index:0;pointer-events:none;overflow:hidden}
.bg canvas,.bg svg{position:absolute;inset:0;width:100%;height:100%}
.bg .vig{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 50%,transparent 35%,rgba(0,0,0,.8) 100%)}
main{position:relative;z-index:1}
.strip{display:flex;align-items:center;justify-content:space-between;gap:12px;height:36px;padding:0 16px;border-bottom:1px solid rgba(39,39,42,.9);font-family:${MONO};font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#d4d4d8}
.dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:#10b981;box-shadow:0 0 6px rgba(16,185,129,.8);margin-right:8px;vertical-align:middle}
.lbl{font-family:${MONO};font-size:10px;letter-spacing:.15em;text-transform:uppercase;color:#71717a}
.badge{display:inline-flex;align-items:center;padding:1px 6px;border-radius:4px;border:1px solid;font-family:${MONO};font-size:10px;letter-spacing:.05em;text-transform:uppercase}
.b-green{border-color:rgba(16,185,129,.4);background:rgba(16,185,129,.1);color:#6ee7b7}
.b-zinc{border-color:#3f3f46;background:rgba(39,39,42,.6);color:#d4d4d8}
.box{border:1px solid rgba(39,39,42,.8);background:rgba(24,24,27,.6);border-radius:8px;padding:9px 12px}
.val{font-family:${MONO};font-size:13px;color:#e4e4e7;margin-top:3px}
.btn{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:6px;border:1px solid #27272a;background:rgba(24,24,27,.7);font-family:${MONO};font-size:11px;color:#d4d4d8;transition:border-color .15s,color .15s}
.btn:hover{border-color:#52525b;color:#fff}
.stk{position:relative;display:inline-flex}
.stk-tip{position:absolute;bottom:calc(100% + 6px);left:50%;transform:translateX(-50%);background:#09090b;border:1px solid #27272a;color:#f4f4f5;font-family:${MONO};font-size:11px;white-space:nowrap;padding:4px 8px;border-radius:6px;pointer-events:none;opacity:0;transition:opacity .15s;z-index:10;box-shadow:0 4px 12px rgba(0,0,0,.5)}
.stk:hover .stk-tip{opacity:1}
.shot{display:block;border:1px solid #27272a;border-radius:10px;overflow:hidden;position:relative}
.shot img{display:block;width:100%}
.shot span{position:absolute;inset:auto 10px 10px auto;opacity:0;transition:opacity .15s}
.shot:hover span{opacity:1}
.wrap{max-width:1200px;margin:0 auto;padding:32px 24px;display:flex;gap:16px;align-items:flex-start}
.info{width:340px;flex-shrink:0}
@media (max-width:860px){.wrap{flex-direction:column}.info{width:100%}}`;
  // Same ASCII field as the login backdrop (frontend/src/AsciiField.jsx), ported to plain JS with no cursor reaction
  const backdrop = `<div class="bg" aria-hidden="true">
  <canvas id="ascii"></canvas>
  <svg style="opacity:.045"><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="4" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#grain)"/></svg>
  <div class="vig"></div>
</div>
<script>
(function () {
  var RAMP = ' .:-;+*x%#@', CELL_W = 9, CELL_H = 15, FPS = 60, SPEED = 0.00006, SCALE = 0.045;
  var FONT = '12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  var canvas = document.getElementById('ascii'); if (!canvas) return;
  var ctx = canvas.getContext('2d'); if (!ctx) return;
  var perm = new Uint8Array(512), p = [], i, j, tmp;
  for (i = 0; i < 256; i++) p[i] = i;
  for (i = 255; i > 0; i--) { j = (Math.random() * (i + 1)) | 0; tmp = p[i]; p[i] = p[j]; p[j] = tmp; }
  for (i = 0; i < 512; i++) perm[i] = p[i & 255];
  function fade(t) { return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function h(x, y, z) { return perm[perm[perm[x & 255] + (y & 255)] + (z & 255)] / 255; }
  function noise3(x, y, z) {
    var xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
    return lerp(
      lerp(lerp(h(xi, yi, zi), h(xi + 1, yi, zi), u), lerp(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
      lerp(lerp(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), lerp(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
  }
  function field(x, y, t) { return noise3(x, y, t) * 0.65 + noise3(x * 2.1 + 17, y * 2.1 + 31, t * 1.6) * 0.35; }
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var W = 0, H = 0, cols = 0, rows = 0, last = -1e9, buckets = RAMP.split('').map(function () { return []; });
  function draw(ts) {
    var t = ts * SPEED, r, c, v, k, b, a;
    for (k = 0; k < buckets.length; k++) buckets[k].length = 0;
    for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) {
      v = (field(c * SCALE, r * SCALE * (CELL_H / CELL_W), t) - 0.42) / 0.4;
      if (v <= 0) continue;
      k = Math.min(RAMP.length - 1, Math.floor(v * RAMP.length));
      if (k > 0) buckets[k].push(c * CELL_W, r * CELL_H);
    }
    ctx.clearRect(0, 0, W, H); ctx.font = FONT; ctx.textBaseline = 'top';
    for (k = 1; k < RAMP.length; k++) {
      b = buckets[k]; if (!b.length) continue;
      a = 0.12 + (k / (RAMP.length - 1)) * 0.5;
      ctx.fillStyle = 'rgba(212,212,216,' + a + ')';
      for (i = 0; i < b.length; i += 2) ctx.fillText(RAMP[k], b[i], b[i + 1]);
    }
  }
  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(W / CELL_W) + 1; rows = Math.ceil(H / CELL_H) + 1;
    if (reduce) draw(0);
  }
  function frame(ts) { if (ts - last >= 1000 / FPS) { last = ts; draw(ts); } requestAnimationFrame(frame); }
  resize(); window.addEventListener('resize', resize);
  if (reduce) draw(0); else requestAnimationFrame(frame);
})();
</script>`;
  const topBar = `<header class="bar"><div class="bar-in"><a href="${e(BASE)}" class="brand" aria-label="Verumen home"><span class="tile">V</span><span class="word">Verumen</span></a></div></header>`;
  const head = (title, extra = '') => `<head>
  <meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark">
  <title>${e(title)}</title>
  <link rel="icon" type="image/png" href="${e(BASE)}/logo.png">${extra}
  <style>${css}</style>
</head>`;

  if (opts.error) {
    return `<!DOCTYPE html><html lang="en">${head('Trade not found — Verumen')}<body>${backdrop}${topBar}
<main style="max-width:420px;margin:0 auto;padding:96px 24px;">
  <div class="card"><div class="strip"><span><span class="dot" style="background:#ef4444;box-shadow:0 0 6px rgba(239,68,68,.8)"></span>Item</span></div>
  <p class="mono" style="padding:40px 16px;text-align:center;font-size:12px;color:#a1a1aa;">${e(String(opts.error).toLowerCase())}</p></div>
</main></body></html>`;
  }

  const { displayName, hasStar, isST, exterior, floatValue, pattern, purchaseDate, purchasePrice, sold, salePrice, saleDate, notes, screenshotImgUrl, screenshotPageUrl, ogImageUrl, iconUrl, stickers, username, avatarBase64 } = opts;
  // All prices are USD
  const fmt = n => n != null ? `$${Number(n).toLocaleString('en-US', {minimumFractionDigits:2,maximumFractionDigits:2})}` : '—';
  const nameColor = hasStar ? '#c4b5fd' : isST ? '#fb923c' : '#f4f4f5';
  const isVanilla = /vanilla\s*$/i.test(opts.skinName || '');
  const pnl = sold && salePrice != null && purchasePrice != null ? Number(salePrice) - Number(purchasePrice) : null;
  const avatarEl = avatarBase64
    ? `<img src="${e(avatarBase64)}" alt="" style="width:32px;height:32px;border-radius:50%;object-fit:cover;border:1px solid #3f3f46;flex-shrink:0;">`
    : `<span class="mono" style="width:32px;height:32px;border-radius:50%;background:#27272a;border:1px solid #3f3f46;display:flex;align-items:center;justify-content:center;font-size:12px;color:#e4e4e7;flex-shrink:0;">${e((username?.[0]||'?').toUpperCase())}</span>`;
  const stats = [
    ['Float', floatValue && !isVanilla ? parseFloat(floatValue).toFixed(4) : '—'],
    ['Pattern', pattern ? String(pattern) : '—'],
    ['Buy date', purchaseDate || '—'],
    ['Buy price', fmt(purchasePrice)],
    ['Sale date', sold ? (saleDate || '—') : '—'],
    ['Sale price', sold ? fmt(salePrice) : '—'],
  ];
  const fullTitle = `${hasStar?'★ ':''}${displayName}${exterior?' | '+exterior:''}`;

  const infoHtml = `
  <section class="card info">
    <div class="strip"><span><span class="dot"></span>Item</span><span class="badge ${sold ? 'b-zinc' : 'b-green'}">${sold ? 'Sold' : 'Holding'}</span></div>
    <div style="padding:18px 16px 16px;">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px;">
        ${iconUrl ? `<img src="${e(iconUrl)}" alt="" style="width:64px;height:48px;object-fit:contain;flex-shrink:0;">` : ''}
        <div style="min-width:0;">
          <h1 style="color:${nameColor};font-size:17px;font-weight:600;line-height:1.3;">${hasStar?'<span style="margin-right:3px;">★</span>':''}${e(displayName)}</h1>
          ${exterior && !isVanilla ? `<p class="mono" style="color:#71717a;font-size:11px;margin-top:3px;">${e(exterior)}</p>` : ''}
        </div>
      </div>
      ${floatValue && !isVanilla ? `
      <div style="margin-bottom:16px;">
        <p class="lbl" style="margin-bottom:8px;">Wear</p>
        <div style="position:relative;height:6px;border-radius:999px;overflow:hidden;background:linear-gradient(to right,#22c55e,#84cc16,#eab308,#f97316,#ef4444);">
          ${[7,15,38,45].map(v => `<div style="position:absolute;top:0;bottom:0;width:1px;background:rgba(0,0,0,.35);left:${v}%"></div>`).join('')}
          <div style="position:absolute;top:50%;width:10px;height:10px;background:#fff;border-radius:50%;border:2px solid #09090b;transform:translate(-50%,-50%);left:${Math.min(parseFloat(floatValue)*100,99.5)}%;"></div>
        </div>
        <div class="mono" style="position:relative;height:12px;margin-top:5px;font-size:9px;color:#52525b;">
          ${[['FN',3.5],['MW',11],['FT',26.5],['WW',41.5],['BS',72.5]].map(([l,c]) => `<span style="position:absolute;left:${c}%;transform:translateX(-50%);">${l}</span>`).join('')}
        </div>
      </div>` : ''}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:${pnl != null ? '8px' : '16px'};">
        ${stats.map(([lbl,val]) => `<div class="box"><p class="lbl">${e(lbl)}</p><p class="val" style="${val === '—' ? 'color:#52525b' : ''}">${e(val)}</p></div>`).join('')}
      </div>
      ${pnl != null ? `<div class="box" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;"><p class="lbl">P&amp;L</p><p class="mono" style="font-size:15px;color:${pnl >= 0 ? '#34d399' : '#f87171'};">${pnl >= 0 ? '+' : '-'}${e(fmt(Math.abs(pnl)))}</p></div>` : ''}
      ${stickers && stickers.length > 0 ? `
      <div style="margin-bottom:16px;">
        <p class="lbl" style="margin-bottom:8px;">Stickers</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          ${stickers.map(s => `<div class="stk"><img src="${e(s.url)}" alt="${e(s.name||'')}" style="width:40px;height:40px;object-fit:contain;">${s.name?`<span class="stk-tip">${e(s.name)}</span>`:''}</div>`).join('')}
        </div>
      </div>` : ''}
      <div class="box" style="margin-bottom:16px;">
        <p class="lbl" style="margin-bottom:4px;">Notes</p>
        ${notes ? `<p style="font-size:13px;line-height:1.6;color:#d4d4d8;white-space:pre-wrap;word-break:break-word;">${e(notes)}</p>` : `<p class="mono" style="font-size:12px;color:#52525b;">no notes</p>`}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:14px;border-top:1px solid rgba(39,39,42,.9);">
        <a href="${e(BASE)}/user/${e(username)}" style="display:flex;align-items:center;gap:10px;min-width:0;">
          ${avatarEl}
          <span style="min-width:0;"><span class="lbl" style="display:block;">Owned by</span><span style="display:block;font-size:14px;font-weight:600;color:#f4f4f5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${e(username||'unknown')}</span></span>
        </a>
        ${username ? `<a class="btn" href="${e(BASE)}/user/${e(username)}">Profile →</a>` : ''}
      </div>
    </div>
  </section>`;

  const shotHtml = screenshotImgUrl ? `
  <section class="card" style="flex:1;min-width:0;">
    <div class="strip"><span><span class="dot"></span>Screenshot</span></div>
    <div style="padding:12px;">
      <a class="shot" href="${e(screenshotPageUrl || screenshotImgUrl)}" target="_blank" rel="noopener noreferrer"><img src="${e(screenshotImgUrl)}" alt="Steam screenshot"><span class="btn" style="background:rgba(9,9,11,.85)">View on Steam ↗</span></a>
    </div>
  </section>` : '';

  const bodyHtml = screenshotImgUrl
    ? `<div class="wrap">${infoHtml}${shotHtml}</div>`
    : `<div class="wrap" style="max-width:420px;">${infoHtml}</div>`;

  const og = `
  <meta property="og:title" content="${e(fullTitle)}">
  <meta property="og:description" content="${sold?'Sold':'Holding'} · Owned by ${e(username||'Verumen')}, shared via Verumen">
  <meta property="og:site_name" content="Verumen">
  ${ogImageUrl?`<meta property="og:image" content="${e(ogImageUrl)}">`:''}
  <meta name="twitter:card" content="${screenshotImgUrl||ogImageUrl?'summary_large_image':'summary'}">`;
  return `<!DOCTYPE html>
<html lang="en">
${head(fullTitle, og)}
<body>
  ${backdrop}
  ${topBar}
  <main>${bodyHtml}</main>
</body>
</html>`;
}

app.get('/trade/:token', async (req, res) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.token))
    return res.status(404).send(buildTradePageHtml({ error: 'Trade not found' }));
  const { data: item, error } = await db.from('cs_inventory')
    .select('skin_name, exterior, float_value, pattern, purchase_price, purchase_date, sold, notes, screenshot_url, user_id, icon_url, stickers, cs_sales(sale_price, sale_date, screenshot_url)')
    .eq('share_token', req.params.token).single();
  if (error || !item) return res.status(404).send(buildTradePageHtml({ error: 'Trade not found' }));
  const { data: profile } = await db.from('profiles').select('username, avatar_base64').eq('id', item.user_id).single();
  const screenshotPageUrl = item.screenshot_url || item.cs_sales?.[0]?.screenshot_url || null;
  let screenshotImgUrl = null;
  if (screenshotPageUrl) {
    const idMatch = screenshotPageUrl.match(/id=(\d+)/);
    // Full-resolution image (the page's og:image is only a 512px preview)
    if (idMatch) screenshotImgUrl = await fetchSteamScreenshotPreview(idMatch[1]);
  }
  const sale = item.cs_sales?.[0] ?? null;
  const cleaned = (item.skin_name || '').replace(/\s*\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)\s*$/i, '');
  const hasStar = cleaned.startsWith('★');
  const isST = cleaned.startsWith('StatTrak');
  const displayName = hasStar ? cleaned.slice(1).trim() : cleaned;
  const ogImageUrl = item.icon_url || screenshotImgUrl || null;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(buildTradePageHtml({ skinName: item.skin_name, displayName, hasStar, isST, exterior: item.exterior, floatValue: item.float_value, pattern: item.pattern, purchaseDate: item.purchase_date, purchasePrice: item.purchase_price, sold: item.sold, salePrice: sale?.sale_price, saleDate: sale?.sale_date, notes: item.notes, screenshotImgUrl, screenshotPageUrl, ogImageUrl, iconUrl: item.icon_url, stickers: item.stickers || [], username: profile?.username, avatarBase64: profile?.avatar_base64 }));
});

// A skin's market icon never changes, so found icons are shared across users and requests.
// Misses aren't cached — they're usually Steam rate limits, not a missing item.
const steamIconCache = boundedCache(5000, 24 * 60 * 60 * 1000);
async function fetchSteamIcon(skinName, exterior) {
  // Vanilla items (e.g. "★ Butterfly Knife | Vanilla") have no exterior in their market hash name
  const isVanilla = /\|\s*Vanilla\s*$/i.test(skinName);
  const name = skinName.replace(/\s*\|\s*Vanilla\s*$/i, '');
  const marketHashName = (!isVanilla && exterior && exterior !== 'Vanilla') ? `${name} (${exterior})` : name;
  const cached = steamIconCache.get(marketHashName);
  if (cached) return cached;
  // Use market_hash_name for exact matching instead of fuzzy query=
  const r = await fetch(
    `https://steamcommunity.com/market/search/render/?appid=730&norender=1&count=1&market_hash_name=${encodeURIComponent(marketHashName)}`,
    { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'Mozilla/5.0' } }
  );
  if (!r.ok) return null;
  const data = await r.json();
  const iconPath = data?.results?.[0]?.asset_description?.icon_url;
  const iconUrl = iconPath ? `https://community.cloudflare.steamstatic.com/economy/image/${iconPath}` : null;
  if (iconUrl) steamIconCache.set(marketHashName, iconUrl);
  return iconUrl;
}

// Look up a single skin icon by name — checks user's inventory first, falls back to Steam Market.
// The feed calls this once per post, so the limit leaves room for a full page of posts.
app.get('/api/cs/skin-icon', requireUser, userRateLimit(120, 60 * 1000, 'skin-icon'), async (req, res) => {
  const { name, exterior } = req.query;
  if (!name) return res.status(400).json({ error: 'name required' });
  // Check if user already has this skin in their inventory with an icon
  const { data: existing } = await db
    .from('cs_inventory')
    .select('icon_url')
    .eq('user_id', req.user.id)
    .ilike('skin_name', name)
    .not('icon_url', 'is', null)
    .limit(1)
    .single();
  if (existing?.icon_url) return res.json({ iconUrl: existing.icon_url });
  try {
    const iconUrl = await fetchSteamIcon(name, exterior);
    res.json({ iconUrl: iconUrl || null });
  } catch(e) {
    res.json({ iconUrl: null });
  }
});

// Auto-fetch missing Steam market icons for user's CS inventory. Runs at most every 2 minutes
// per user and handles up to 25 items per run (paced), so a large registry can't turn one
// request into hundreds of back-to-back Steam calls; the rest fill in on later visits.
const SYNC_ICONS_PER_RUN = 25;
// Items whose icon wasn't found are skipped for a day, so a few unresolvable items can't
// occupy every run and keep the rest of a large registry from ever getting icons
const iconMissCache = boundedCache(20000, 24 * 60 * 60 * 1000);
app.post('/api/cs/sync-icons', requireUser, heavyRateLimit(2 * 60 * 1000, 'sync-icons'), async (req, res) => {
  const { data: items } = await db
    .from('cs_inventory')
    .select('id, skin_name, exterior, icon_url')
    .eq('user_id', req.user.id);
  const needsIcon = (items || []).filter(i => !i.icon_url && !iconMissCache.get(String(i.id))).slice(0, SYNC_ICONS_PER_RUN);
  if (!needsIcon.length) return res.json({ updated: 0 });
  let updated = 0;
  for (const [i, item] of needsIcon.entries()) {
    if (i > 0) await sleep(300);
    try {
      const iconUrl = await fetchSteamIcon(item.skin_name, item.exterior);
      if (!iconUrl) { iconMissCache.set(String(item.id), true); continue; }
      // .is('icon_url', null) prevents overwriting an icon the user manually set
      // while this background loop was still running (race condition guard)
      const { data: upd } = await db.from('cs_inventory')
        .update({ icon_url: iconUrl })
        .eq('id', item.id)
        .eq('user_id', req.user.id)
        .is('icon_url', null)
        .select('id');
      if (upd?.length) updated++;
    } catch(e) {}
  }
  res.json({ updated });
});

// Reset and re-fetch icon for a single inventory item
app.post('/api/cs/inventory/:id/reset-icon', requireUser, userRateLimit(10, 60 * 1000, 'reset-icon'), async (req, res) => {
  const { data: item } = await db.from('cs_inventory')
    .select('id, skin_name, exterior, steam_asset_id')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();
  if (!item) return res.status(404).json({ error: 'Item not found' });

  let iconUrl = null;

  // Prefer: pull icon directly from Steam inventory (same source as the grid images)
  if (item.steam_asset_id) {
    try {
      const { data: profile } = await db.from('profiles').select('steam_id').eq('id', req.user.id).single();
      if (/^\d{17}$/.test(profile?.steam_id || '')) { // unverified IDs are free text — only fetch real SteamID64s
        const invData = await fetchSteamInventory(profile.steam_id);
        if (invData?.assets && invData?.descriptions) {
          const descMap = {};
          (invData.descriptions || []).forEach(d => { descMap[`${d.classid}_${d.instanceid}`] = d; });
          const asset = (invData.assets || []).find(a => a.assetid === item.steam_asset_id);
          if (asset) {
            const desc = descMap[`${asset.classid}_${asset.instanceid}`];
            if (desc?.icon_url) {
              iconUrl = `https://community.cloudflare.steamstatic.com/economy/image/${desc.icon_url}/360x360`;
            }
          }
        }
      }
    } catch(e) {}
  }

  // Fallback: Steam Market exact-name search
  if (!iconUrl) {
    try { iconUrl = await fetchSteamIcon(item.skin_name, item.exterior); } catch(e) {}
  }

  if (iconUrl) {
    await db.from('cs_inventory').update({ icon_url: iconUrl }).eq('id', item.id).eq('user_id', req.user.id);
  }
  res.json({ iconUrl: iconUrl || null });
});

// Authenticated profile holdings — own profile only, no public_cs_trades check needed
// Requires: ALTER TABLE cs_inventory ADD COLUMN IF NOT EXISTS hidden_from_profile BOOLEAN DEFAULT FALSE;
app.get('/api/cs/profile-holdings', requireUser, async (req, res) => {
  const { data, error } = await db.from('cs_inventory')
    .select('id, skin_name, exterior, icon_url, share_token, purchase_date, sold, screenshot_url, hidden_from_profile')
    .eq('user_id', req.user.id)
    .not('sold', 'is', true)
    .order('purchase_date', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json((data || []).map(item => ({
    id: item.id,
    skinName: item.skin_name,
    exterior: item.exterior,
    hasStar: (item.skin_name || '').includes('★'),
    iconUrl: item.icon_url,
    shareToken: item.share_token,
    purchaseDate: item.purchase_date,
    sold: item.sold,
    screenshotUrl: item.screenshot_url,
    hiddenFromProfile: item.hidden_from_profile || false,
  })));
});

app.patch('/api/cs/inventory/:id/profile-visibility', requireUser, async (req, res) => {
  const { hidden } = req.body;
  const { error } = await db.from('cs_inventory')
    .update({ hidden_from_profile: !!hidden })
    .eq('id', req.params.id)
    .eq('user_id', req.user.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

// Public CS trades endpoint — requires public_cs_trades column: ALTER TABLE profiles ADD COLUMN IF NOT EXISTS public_cs_trades BOOLEAN DEFAULT FALSE;
app.get('/api/users/:username/cs-trades', async (req, res) => {
  const { data: profile } = await db.from('profiles').select('id, public_cs_trades, is_public').eq('username', req.params.username).single();
  if (!profile) return res.status(404).json({ error: 'User not found' });
  if (!(await viewerMayAccess(req, profile))) return res.status(403).json(PRIVATE_PROFILE_ERROR);
  // Allow owner to always see their own trades regardless of public setting
  const token = req.headers.authorization?.replace('Bearer ', '');
  let isOwner = false;
  if (token && supabaseAnon) {
    const { data: { user } } = await supabaseAnon.auth.getUser(token);
    if (user?.id === profile.id) isOwner = true;
  }
  if (!isOwner && !profile.public_cs_trades) return res.status(403).json({ error: "This user's CS trades are private." });
  let query = db.from('cs_inventory')
    .select('id, skin_name, exterior, float_value, pattern, notes, icon_url, share_token, purchase_price, purchase_date, sold, screenshot_url, hidden_from_profile, cs_sales(sale_price, sale_date, screenshot_url)')
    .eq('user_id', profile.id)
    .order('purchase_date', { ascending: false });
  if (!isOwner) query = query.eq('hidden_from_profile', false);
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: error.message });
  res.json((data || []).map(item => ({
    id: item.id,
    skinName: item.skin_name,
    exterior: item.exterior,
    floatValue: item.float_value,
    pattern: item.pattern,
    hasStar: (item.skin_name || '').includes('★'),
    notes: item.notes,
    iconUrl: item.icon_url,
    shareToken: item.share_token,
    purchasePrice: item.purchase_price,
    purchaseDate: item.purchase_date,
    sold: item.sold,
    salePrice: item.cs_sales?.[0]?.sale_price ?? null,
    saleDate: item.cs_sales?.[0]?.sale_date ?? null,
    screenshotUrl: item.screenshot_url || item.cs_sales?.[0]?.screenshot_url || null,
  })));
});

app.get('/api/users/:username/friends', publicRateLimit, async (req, res) => {
  const { data: profile } = await db.from('profiles').select('id, is_public').eq('username', req.params.username).single();
  if (!profile) return res.status(404).json({ error: 'User not found' });
  if (!(await viewerMayAccess(req, profile))) return res.status(403).json(PRIVATE_PROFILE_ERROR);
  const { data: friendships } = await db
    .from('friendships')
    .select('requester_id, addressee_id')
    .or(`requester_id.eq.${profile.id},addressee_id.eq.${profile.id}`)
    .eq('status', 'accepted');
  const friendIds = (friendships || []).map(f => f.requester_id === profile.id ? f.addressee_id : f.requester_id);
  if (!friendIds.length) return res.json([]);
  const { data: friends } = await db.from('profiles').select('id, username, avatar_base64, role').in('id', friendIds);
  // Online status is only shared with logged-in viewers
  const token = req.headers.authorization?.replace('Bearer ', '');
  const viewerLoggedIn = !!(token && supabaseAnon && (await supabaseAnon.auth.getUser(token)).data?.user);
  res.json((friends || []).map(p => ({ username: p.username, avatarBase64: p.avatar_base64, role: p.role, ...(viewerLoggedIn ? { isOnline: isOnline(p.id) } : {}) })));
});

// ── Admin DB browser ────────────────────────────────────────────────────────
const DB_TABLES = [
  'profiles', 'cs_inventory', 'cs_sales', 'cs_price_cache', 'activity', 'friendships',
  'moderation_log', 'app_settings', 'announcements', 'site_shutdown', 'documents',
];

app.get('/api/admin/db/size', requireAdmin, async (req, res) => {
  const { data, error } = await db.rpc('get_db_size_stats');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

app.get('/api/admin/db/tables', requireAdmin, async (req, res) => {
  const counts = await Promise.all(DB_TABLES.map(async t => {
    const { count, error } = await db.from(t).select('*', { count: 'exact', head: true });
    return { table: t, rows: error ? null : count };
  }));
  res.json(counts);
});

// Admin table search: tables up to this many rows are scanned in full; larger ones are matched by Postgres
const DB_SEARCH_SCAN_MAX = 5000;
app.get('/api/admin/db/table/:name', requireAdmin, async (req, res) => {
  const { name } = req.params;
  if (!DB_TABLES.includes(name)) return res.status(400).json({ error: 'Unknown table' });
  const page = Math.max(0, parseInt(req.query.page || '0', 10));
  const limit = 50;
  const filterCol = req.query.filter_col;
  const filterVal = req.query.filter_val;
  const hasFilter = filterCol && filterVal && /^[a-z_]+$/.test(filterCol);
  const q = String(req.query.q || '').trim().slice(0, 100);
  const base = (sel, opts) => { let x = db.from(name).select(sel, opts); return hasFilter ? x.eq(filterCol, filterVal) : x; };

  if (q) {
    // Search across the whole table, not just one page
    const { count: n, error: cErr } = await base('*', { count: 'exact', head: true });
    if (cErr) return res.status(500).json({ error: cErr.message });
    // The query is split into words, and a row matches when every word appears somewhere in it, in any order
    // and with anything in between: "karambit lore" finds "★ Karambit | Lore (Field-Tested)".
    const words = [...new Set(q.toLowerCase().split(/[\s|]+/).filter(Boolean))].slice(0, 8);
    if (!words.length) return res.json({ rows: [], total: 0, page, limit, searched: true });
    if ((n || 0) <= DB_SEARCH_SCAN_MAX) {
      // Small table: scan every row and match any column (uuids, numbers and JSON included), as the UI displays
      // them. Rows are read a small chunk at a time and only the requested page of matches is kept — rows can
      // carry 1.5 MB images (avatars, image posts), so holding a whole table in memory could exhaust the server.
      const SCAN_CHUNK = 100;
      // Longer strings (base64 images) are skipped when matching — nothing to find there. Inside JSON columns only
      // those strings are dropped, so a post's caption still matches even though its payload also holds an image.
      const MAX_MATCH_LEN = 2000;
      const skipLong = (k, v) => (typeof v === 'string' && v.length > MAX_MATCH_LEN ? undefined : v);
      const asText = v => (v !== null && typeof v === 'object') ? JSON.stringify(v, skipLong) : String(v);
      const from0 = page * limit, to0 = from0 + limit;
      const pageRows = [];
      let total = 0;
      for (let from = 0; from < (n || 0); from += SCAN_CHUNK) {
        const { data, error } = await base('*').range(from, Math.min(from + SCAN_CHUNK - 1, n - 1));
        if (error) return res.status(500).json({ error: error.message });
        for (const r of data) {
          const hay = Object.values(r).filter(v => v !== null).map(asText)
            .filter(s => s.length <= MAX_MATCH_LEN || s.startsWith('{') || s.startsWith('[')).join('\n').toLowerCase();
          if (!words.every(w => hay.includes(w))) continue;
          if (total >= from0 && total < to0) pageRows.push(r);
          total++;
        }
      }
      return res.json({ rows: pageRows, total, page, limit, searched: true });
    }
    // Large table: let Postgres match with ILIKE on the text columns, found from a sample of rows
    // (uuid, timestamp, number and JSON columns can't be ILIKE-matched without a cast, so they're skipped)
    const { data: sample, error: sErr } = await base('*').limit(50);
    if (sErr) return res.status(500).json({ error: sErr.message });
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const tsRe = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?/;
    const cols = Object.keys(sample?.[0] || {}).filter(c => /^[a-z_][a-z0-9_]*$/.test(c) &&
      sample.some(r => typeof r[c] === 'string' && !uuidRe.test(r[c]) && !tsRe.test(r[c])));
    // Characters with meaning in PostgREST's or=() syntax or in LIKE patterns split words, like spaces do
    const terms = [...new Set(words.flatMap(w => w.split(/[*,()"\\%_]+/)).filter(Boolean))];
    if (!cols.length || !terms.length) return res.json({ rows: [], total: 0, page, limit, searched: true });
    // One or() per word: a word may match any text column, and every word has to match (the or() filters are ANDed)
    let query = base('*', { count: 'exact' });
    for (const t of terms) query = query.or(cols.map(c => `${c}.ilike.*${t}*`).join(','));
    const { data, error, count } = await query.range(page * limit, page * limit + limit - 1);
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ rows: data, total: count, page, limit, searched: true });
  }

  const { data, error, count } = await base('*', { count: 'exact' }).range(page * limit, page * limit + limit - 1);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ rows: data, total: count, page, limit });
});

// ── Activity helpers ────────────────────────────────────────────────────────
async function appendActivity(userId, type, payload={}) {
  const { error } = await db.from('activity').insert({ user_id:userId, type, payload });
  if (error) log.error('appendActivity failed', { userId, type, error: error.message });
}
async function appendModLog(moderator, action, targetUser, details='') { await db.from('moderation_log').insert({ moderator, action, target_user:targetUser, details }); }

// ── Friends ─────────────────────────────────────────────────────────────────
app.post('/api/users/heartbeat', requireUser, (req, res) => {
  _presence.set(req.user.id, Date.now());
  res.json({ ok: true });
});

app.get('/api/friends', requireUser, async (req, res) => {
  const userId = req.user.id;
  const { data: all } = await db.from('friendships').select('requester_id, addressee_id, status').or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);
  const accepted=(all||[]).filter(f=>f.status==='accepted'), incoming=(all||[]).filter(f=>f.status==='pending'&&f.addressee_id===userId), outgoing=(all||[]).filter(f=>f.status==='pending'&&f.requester_id===userId);
  const getProfiles = async (ids) => { if(!ids.length) return []; const { data } = await db.from('profiles').select('id, username, avatar_base64, bio, role').in('id', ids); return data||[]; };
  const friendIds=accepted.map(f=>f.requester_id===userId?f.addressee_id:f.requester_id);
  const [fp, ip, op] = await Promise.all([getProfiles(friendIds), getProfiles(incoming.map(f=>f.requester_id)), getProfiles(outgoing.map(f=>f.addressee_id))]);
  const fmt = p => ({ username: p.username, avatarBase64: p.avatar_base64, role: p.role, isOnline: isOnline(p.id) });
  res.json({ friends: fp.map(fmt), incoming: ip.map(fmt), outgoing: op.map(p => p.username) });
});

app.get('/api/friends/pending-count', requireUser, async (req, res) => {
  const { count } = await db.from('friendships').select('*', { count:'exact', head:true }).eq('addressee_id', req.user.id).eq('status', 'pending');
  res.json({ count:count||0 });
});

app.post('/api/friends/request/:username', requireUser, async (req, res) => {
  const { data: target } = await db.from('profiles').select('id, username').eq('username', req.params.username).single();
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'Cannot friend yourself.' });
  const { data: reverse } = await db.from('friendships').select('id').eq('requester_id', target.id).eq('addressee_id', req.user.id).eq('status', 'pending').single();
  if (reverse) { await db.from('friendships').update({ status:'accepted' }).eq('id', reverse.id); const pair = { requester: target.username, addressee: req.username }; await Promise.all([appendActivity(req.user.id,'friend_added',{ targetUser:target.username, ...pair }),appendActivity(target.id,'friend_added',{ targetUser:req.username, ...pair })]); return res.json({ success:true, status:'accepted' }); }
  const { error } = await db.from('friendships').insert({ requester_id:req.user.id, addressee_id:target.id, status:'pending' });
  if (error) return res.status(400).json({ error:error.message });
  res.json({ success:true, status:'requested' });
});

app.post('/api/friends/accept/:username', requireUser, async (req, res) => {
  const { data: sender } = await db.from('profiles').select('id, username').eq('username', req.params.username).single();
  if (!sender) return res.status(404).json({ error: 'User not found.' });
  const { data: accepted } = await db.from('friendships').update({ status:'accepted' }).eq('requester_id', sender.id).eq('addressee_id', req.user.id).eq('status', 'pending').select('id');
  if (!accepted?.length) return res.status(404).json({ error: 'No pending friend request from this user.' });
  // Both sides get a row so each person's friends see it; the feed merges the pair into one post
  const pair = { requester: sender.username, addressee: req.username };
  await Promise.all([appendActivity(req.user.id,'friend_added',{ targetUser:sender.username, ...pair }),appendActivity(sender.id,'friend_added',{ targetUser:req.username, ...pair })]);
  res.json({ success:true });
});

app.post('/api/friends/decline/:username', requireUser, async (req, res) => {
  const { data: sender } = await db.from('profiles').select('id').eq('username', req.params.username).single();
  if (!sender) return res.status(404).json({ error: 'User not found.' });
  await db.from('friendships').delete().eq('requester_id', sender.id).eq('addressee_id', req.user.id);
  res.json({ success:true });
});

app.post('/api/friends/remove/:username', requireUser, async (req, res) => {
  const { data: target } = await db.from('profiles').select('id').eq('username', req.params.username).single();
  if (!target) return res.status(404).json({ error: 'User not found.' });
  await db.from('friendships').delete().or(`and(requester_id.eq.${req.user.id},addressee_id.eq.${target.id}),and(requester_id.eq.${target.id},addressee_id.eq.${req.user.id})`);
  res.json({ success:true });
});

// ── Activity feed ───────────────────────────────────────────────────────────
// ── Feed visibility ─────────────────────────────────────────────────────────
// Trade posts reveal the same data as the CS trades tab, so other viewers only see them when
// the owner has made that tab public — and never for a trade the owner has hidden from their
// profile. Owners always see their own posts. Every feed (home
// feed, initial load, profile activity tab) goes through this one rule. Share links
// (/trade/...) are deliberately separate and keep working regardless.
const TRADE_POST_TYPES = new Set(['cs_trade', 'cs_trade_screenshot']);
const FEED_SIZE = 50;
const FEED_FETCH = 100; // over-fetch so hidden posts don't leave the feed short
// "Became friends" posts only stay on the home feed for a day (the rows are kept, just not shown). Used by both
// /api/feed and the initial load (/api/init), so a refresh never shows something the first load didn't.
const FRIEND_POST_TTL_MS = 24 * 60 * 60 * 1000;
function dropStaleFriendPosts(activity) {
  const cutoff = Date.now() - FRIEND_POST_TTL_MS;
  return activity.filter(a => a.type !== 'friend_added' || new Date(a.created_at).getTime() >= cutoff);
}
async function visibleToViewer(activity, viewerId) {
  // Posts from the removed stock portfolio are no longer shown to anyone
  activity = activity.filter(a => a.type !== 'holdings_update');
  const foreign = activity.filter(a => a.user_id !== viewerId);
  if (!foreign.length) return activity;
  const ownerIds = [...new Set(foreign.map(a => a.user_id))];
  const itemIds = [...new Set(foreign
    .filter(a => TRADE_POST_TYPES.has(a.type) && a.payload?.inventoryId != null)
    .map(a => a.payload.inventoryId))];
  const [{ data: owners }, { data: hiddenItems }] = await Promise.all([
    db.from('profiles').select('id, public_cs_trades').in('id', ownerIds),
    itemIds.length
      ? db.from('cs_inventory').select('id').in('id', itemIds).eq('hidden_from_profile', true)
      : Promise.resolve({ data: [] }),
  ]);
  const ownerMap = Object.fromEntries((owners || []).map(p => [p.id, p]));
  const hiddenIds = new Set((hiddenItems || []).map(i => String(i.id)));
  return activity.filter(a => {
    if (a.user_id === viewerId) return true;
    const owner = ownerMap[a.user_id];
    if (!owner) return false; // lookup failed — fail closed
    if (TRADE_POST_TYPES.has(a.type)) return !!owner.public_cs_trades && !hiddenIds.has(String(a.payload?.inventoryId));
    return true;
  });
}
// Shapes a feed row for the client. All prices are USD; a stray non-USD price is dropped
// rather than shown with a dollar sign.
function formatFeedItem(a, profile = {}) {
  const payload = { ...(a.payload || {}) };
  if (payload.currency && payload.currency !== 'USD') {
    delete payload.price;
    delete payload.sellPrice;
    delete payload.buyPrice;
  }
  return { ...payload, id: a.id, type: a.type, createdAt: a.created_at, username: profile.username, avatarBase64: profile.avatar_base64, role: profile.role };
}

app.get('/api/feed', requireUser, async (req, res) => {
  try {
    // Fetch all friendships involving this user, filter accepted in JS
    // (chaining .or() + .eq() in Supabase can produce unexpected results)
    const { data: friendships } = await db
      .from('friendships')
      .select('requester_id, addressee_id, status')
      .or(`requester_id.eq.${req.user.id},addressee_id.eq.${req.user.id}`);

    const friendIds = (friendships||[])
      .filter(f => f.status === 'accepted')
      .map(f => f.requester_id === req.user.id ? f.addressee_id : f.requester_id);

    const allIds = [...new Set([...friendIds, req.user.id])];
    const [{ data: activity }, { data: profiles }] = await Promise.all([
      db.from('activity').select('id, user_id, type, payload, created_at').in('user_id', allIds).order('created_at', { ascending:false }).limit(FEED_FETCH),
      db.from('profiles').select('id, username, avatar_base64, role').in('id', allIds),
    ]);
    const profileMap = {};
    (profiles||[]).forEach(p => { profileMap[p.id] = p; });

    const visible = (await visibleToViewer(dropStaleFriendPosts(activity || []), req.user.id)).slice(0, FEED_SIZE);
    res.json(visible.map(a => formatFeedItem(a, profileMap[a.user_id])));
  } catch(e) {
    log.error('feed failed', { error: e.message });
    res.status(500).json({ error: e.message });
  }
});

// Get a specific user's public activity
app.get('/api/users/:username/activity', requireUser, async (req, res) => {
  const { data: profile } = await db.from('profiles').select('id, username').eq('username', req.params.username).single();
  if (!profile) return res.status(404).json({ error: 'User not found' });
  // Privacy toggles and hidden trades are applied by the shared feed rule (visibleToViewer)
  const { data: rows } = await db.from('activity').select('*').eq('user_id', profile.id).order('created_at', { ascending:false }).limit(FEED_FETCH);
  const activities = (await visibleToViewer(rows || [], req.user.id)).slice(0, 25);
  res.json(activities.map(a => {
    const payload = a.payload || {};
    return { ...payload, id: a.id, type: a.type, created_at: a.created_at, username: profile.username };
  }));
});

app.post('/api/activity/screenshot', requireUser, largeJson, async (req, res) => {
  const { skinName, caption, imageBase64 } = req.body;
  if (imageBase64 != null && typeof imageBase64 !== 'string') return res.status(400).json({ error: 'Invalid image.' });
  if (skinName != null && (typeof skinName !== 'string' || skinName.length > 200)) return res.status(400).json({ error: 'Invalid title.' });
  // A post is text and/or an image. skinName is optional: older posts used it as a title.
  const text = typeof caption === 'string' ? caption.trim() : '';
  if (!text && !imageBase64) return res.status(400).json({ error: 'Write something or add an image.' });
  if (text.length > 500) return res.status(400).json({ error: 'Post is too long (500 characters max).' });
  if (imageBase64 && imageBase64.length > 1.5 * 1024 * 1024) return res.status(400).json({ error: 'Image too large. Maximum 1.5 MB.' });
  const ALLOWED_IMG_TYPES = ['data:image/jpeg;', 'data:image/jpg;', 'data:image/png;', 'data:image/webp;', 'data:image/gif;'];
  if (imageBase64 && !ALLOWED_IMG_TYPES.some(p => imageBase64.startsWith(p))) return res.status(400).json({ error: 'Invalid image format. JPEG, PNG, WebP or GIF only.' });
  await appendActivity(req.user.id, 'skin_screenshot', { skinName: typeof skinName === 'string' ? skinName.trim() : '', caption: text, imageBase64: imageBase64||null });
  res.json({ success:true });
});

app.delete('/api/activity/:id', requireUser, async (req, res) => {
  await db.from('activity').delete().eq('id', req.params.id).eq('user_id', req.user.id);
  res.json({ success:true });
});

app.patch('/api/activity/:id', requireUser, async (req, res) => {
  const caption = req.body.caption ?? '';
  if (typeof caption !== 'string') return res.status(400).json({ error: 'Invalid caption.' });
  if (caption.length > 500) return res.status(400).json({ error: 'Caption too long.' });
  const { data } = await db.from('activity').select('id, payload').eq('id', req.params.id).eq('user_id', req.user.id).single();
  if (!data) return res.status(404).json({ error: 'Not found' });
  // editedAt drives the "(edited)" stamp; saving the same text again doesn't count as an edit
  const changed = caption !== (data.payload?.caption ?? '');
  const editedAt = changed ? new Date().toISOString() : (data.payload?.editedAt || null);
  await db.from('activity').update({ payload: { ...data.payload, caption, ...(editedAt ? { editedAt } : {}) } }).eq('id', req.params.id);
  res.json({ success: true, editedAt });
});

// ── Announcements ───────────────────────────────────────────────────────────
app.get('/api/announcements', async (req, res) => {
  const { data } = await db.from('announcements').select('*').order('created_at', { ascending:false }).limit(10);
  res.json(data||[]);
});

// ── CS helpers ──────────────────────────────────────────────────────────────
function parseSteamTags(tags) {
  const r = {};
  for (const t of tags || []) {
    if (t.category === 'Exterior') r.exterior = t.localized_tag_name;
    else if (t.category === 'Quality') r.quality = t.localized_tag_name;
    else if (t.category === 'Rarity') { r.rarity = t.localized_tag_name; r.rarityColor = t.color ? `#${t.color}` : null; }
    else if (t.category === 'Weapon') r.weapon = t.localized_tag_name;
  }
  return r;
}

function parseSteamStickers(descriptions) {
  if (!descriptions?.length) return [];
  // Collect icon URLs from sticker_info / charm_info entries
  const stickerEntries = descriptions.filter(d =>
    d.value?.includes('sticker_info') || d.value?.includes('charm_info')
  );
  if (!stickerEntries.length) return [];
  const icons = [];
  for (const entry of stickerEntries) {
    for (const m of entry.value.matchAll(/src=["']([^"']+)["']/g)) icons.push(m[1]);
  }
  if (!icons.length) return [];

  // Find names from ANY description entry — agent patches put the "Accessories:" label
  // in a separate entry from the sticker_info icons, so we must scan all entries.
  const decodePlain = html => html
    .replace(/<br\s*\/?>/gi, ', ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, ' ').trim();

  let names = [];
  for (const entry of descriptions) {
    const plain = decodePlain(entry.value || '');
    const m = plain.match(/(?:Stickers?|Patches?|Autograph|Charm|Keychain|Accessories):\s*(.+)/i);
    if (m) {
      names = m[1].split(/,\s*/).map(n => n.replace(/\s*\*>.*$/, '').trim()).filter(Boolean);
      break;
    }
  }

  return icons.map((url, i) => ({ url, name: names[i] || '' }));
}

function fetchJSON(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers:{ 'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36' } }, (res) => {
      // Follow redirects (Steam sometimes 302s to login page)
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return reject(new Error(`Steam redirected (${res.statusCode}) — inventory may be private or rate-limited`));
      }
      if (res.statusCode === 429) return reject(new Error('Steam rate limit — try again in a few minutes'));
      if (res.statusCode === 403) return reject(new Error('Steam returned 403 — inventory is private or access denied'));
      if (res.statusCode !== 200) return reject(new Error(`Steam returned HTTP ${res.statusCode}`));
      let data=''; res.on('data',d=>data+=d); res.on('end',()=>{ try { resolve(JSON.parse(data)); } catch(e) { reject(new Error('Steam returned an unexpected response — may be rate-limited, try again shortly')); } });
    }).on('error', reject);
  });
}

// Raw Steam inventory JSON, shared for 10 minutes. Public profile views and icon resets would
// otherwise download the full inventory from Steam on every request.
const steamInvRawCache = boundedCache(500, 10 * 60 * 1000);
async function fetchSteamInventory(steamId) {
  const cached = steamInvRawCache.get(steamId);
  if (cached) return cached;
  const data = await fetchJSON(`https://steamcommunity.com/inventory/${steamId}/730/2?l=english&count=500`);
  if (data?.assets) steamInvRawCache.set(steamId, data);
  return data;
}

// ── CS routes ───────────────────────────────────────────────────────────────
app.get('/api/cs/settings', requireUser, async (req, res) => {
  const { data: profile } = await db.from('profiles').select('steam_id').eq('id', req.user.id).single();
  res.json({ steam_id:profile?.steam_id||'' });
});


// Daily automatic Steam level re-sync for linked accounts — runs 90s after boot, then every
// 24 hours. steam_level is otherwise only fetched once, at link time (see /api/steam/callback),
// so without this it goes stale forever even as the user's real Steam level keeps climbing.
// Resolve a Steam account's level. Tries the Web API first, then the public profile page
// (works without a key and when the API returns an empty response), retrying a few times.
// Returns a number (0 is a real level for brand-new accounts) or null if it couldn't be read.
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fetchSteamLevel(steamId, attempts = 3) {
  const KEY = process.env.STEAM_API_KEY;
  for (let i = 0; i < attempts; i++) {
    if (KEY) {
      try {
        const r = await fetch(`https://api.steampowered.com/IPlayerService/GetSteamLevel/v1/?key=${KEY}&steamid=${steamId}`, { signal: AbortSignal.timeout(8000) });
        const lvl = (await r.json())?.response?.player_level;
        if (Number.isFinite(lvl)) return lvl;
      } catch {}
    }
    try {
      const r = await fetch(`https://steamcommunity.com/profiles/${steamId}`, { headers: { 'Accept-Language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(8000) });
      const m = (await r.text()).match(/friendPlayerLevelNum">\s*(\d+)\s*</);
      if (m) return parseInt(m[1], 10);
    } catch {}
    if (i < attempts - 1) await sleep(i === 0 ? 1000 : 3000);
  }
  return null;
}

// After linking, if the level couldn't be read yet (Steam hiccup, privacy just changed),
// try again a couple of times in the background instead of waiting for the daily sync.
function retrySteamLevelLater(userId, steamId) {
  for (const delay of [2 * 60 * 1000, 10 * 60 * 1000]) {
    setTimeout(async () => {
      const { data: p } = await db.from('profiles').select('steam_id, steam_level').eq('id', userId).single();
      if (!p || p.steam_id !== steamId || p.steam_level > 0) return; // relinked, or already resolved
      const lvl = await fetchSteamLevel(steamId);
      if (lvl != null) await db.from('profiles').update({ steam_level: lvl }).eq('id', userId);
      else log.warn('steam level still unavailable after link', { userId });
    }, delay).unref();
  }
}

async function runSteamLevelSync() {
  try {
    const { data: profiles } = await db.from('profiles').select('id, steam_id').eq('steam_verified', true).not('steam_id', 'is', null);
    if (!profiles || profiles.length === 0) return;
    let updated = 0, failed = 0;
    for (const p of profiles) {
      if (!/^\d{17}$/.test(p.steam_id || '')) continue;
      const lvl = await fetchSteamLevel(p.steam_id);
      // Never overwrite a known level with 0 just because a lookup failed
      if (lvl == null) { failed++; continue; }
      await db.from('profiles').update({ steam_level: lvl }).eq('id', p.id);
      updated++;
    }
    log.info('steam level sync completed', { checked: profiles.length, updated, failed });
  } catch(e) {
    log.error('steam level sync failed', { error: e.message });
  }
}
setTimeout(runSteamLevelSync, 90 * 1000);
setInterval(runSteamLevelSync, 24 * 60 * 60 * 1000).unref();

// cs_price_cache is used only as the skin-name catalog behind item search — prices are no
// longer read anywhere. Refresh names weekly so newly released items become searchable.
// Checked daily; the last-sync time lives in app_settings so frequent redeploys don't re-sync.
const CATALOG_SYNC_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
async function runSkinCatalogSync() {
  try {
    const { data: last } = await db.from('app_settings').select('value').eq('key', 'skinCatalogSyncedAt').maybeSingle();
    if (last?.value && Date.now() - new Date(last.value).getTime() < CATALOG_SYNC_INTERVAL_MS) return;

    const r = await fetch('https://api.skinport.com/v1/items?app_id=730&currency=USD');
    if (!r.ok) { log.error('skin catalog sync: skinport error', { status: r.status }); return; }
    const items = await r.json();
    if (!Array.isArray(items)) { log.error('skin catalog sync: unexpected skinport response'); return; }

    const now = new Date().toISOString();
    const names = [...new Set(items.map(i => i.market_hash_name).filter(Boolean))];
    // price columns are legacy and unused; zeroed so the rows stay valid if they're NOT NULL
    const rows = names.map(skin_name => ({ skin_name, price_sek: 0, price_usd: 0, last_updated: now }));
    const CHUNK = 500;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error } = await db.from('cs_price_cache').upsert(rows.slice(i, i + CHUNK), { onConflict: 'skin_name' });
      if (error) { log.error('skin catalog sync: upsert failed', { error: error.message }); return; }
    }
    await db.from('app_settings').upsert({ key: 'skinCatalogSyncedAt', value: now }, { onConflict: 'key' });
    log.info('skin catalog sync completed', { count: rows.length });
  } catch(e) {
    log.error('skin catalog sync failed', { error: e.message });
  }
}
setTimeout(runSkinCatalogSync, 2 * 60 * 1000);
setInterval(runSkinCatalogSync, 24 * 60 * 60 * 1000).unref();

app.get('/api/cs/skins/search/:query', requireUser, async (req, res) => {
  // Normalize query: strip CS special chars, split into words for flexible matching
  const rawWords = req.params.query.replace(/[|★™®]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(w => w.length > 0);
  // "Vanilla" is a frontend-only label (no skin_name in the DB contains it) — treat it as a
  // filter for pattern-less knives/gloves instead of a literal search term. Match on any
  // prefix of "vanilla" (down to a single "v") so it activates as the user is still typing it.
  const isVanillaPrefix = w => 'vanilla'.startsWith(w.toLowerCase());
  const vanillaOnly = rawWords.some(isVanillaPrefix);
  const words = rawWords.filter(w => !isVanillaPrefix(w) && w.length > 0);
  if (words.length === 0 && !vanillaOnly) return res.json([]);
  let q = db.from('cs_price_cache').select('skin_name').limit(200);
  if (vanillaOnly) q = q.ilike('skin_name', '%★%');
  for (const word of words) q = q.ilike('skin_name', `%${word}%`);
  const { data: rawData } = await q;
  if (!rawData) return res.json([]);
  const EXTS_PRE = ['Factory New','Minimal Wear','Field-Tested','Well-Worn','Battle-Scarred'];
  let data = vanillaOnly
    ? rawData.filter(r => !r.skin_name.includes('|') && !EXTS_PRE.some(e => r.skin_name.includes(`(${e})`)))
    : rawData;
  // The ilike filters above just narrow the DB round-trip (word can appear anywhere, even
  // mid-word). Require each search word to actually prefix a whole token in the name — so
  // "a" no longer matches "Ye-a-r" or "Birthd-a-y", but "scor" still matches "Scorched" since
  // that IS a real word start.
  if (words.length > 0) {
    const wordStartsToken = (name, w) => name.toLowerCase().split(/[^a-z0-9]+/i).some(t => t.startsWith(w.toLowerCase()));
    data = data.filter(r => words.every(w => wordStartsToken(r.skin_name, w)));
  }
  // cs_price_cache has no tradable flag (it's a raw Skinport name list), so drop known
  // non-tradable entries by pattern: a bare default weapon (no skin applied, no "|") can
  // never exist as a real inventory item, and tournament coins/service medals/badges are
  // always account-bound. Leave "★"-only names alone — that's the legitimate vanilla
  // knife/glove case, not a bare default weapon.
  const BASE_WEAPONS = new Set(['AK-47','M4A4','M4A1-S','AUG','SG 553','FAMAS','Galil AR','MAC-10','MP9','MP7','MP5-SD','UMP-45','P90','PP-Bizon','Desert Eagle','Glock-18','USP-S','P250','Five-SeveN','Tec-9','CZ75-Auto','Dual Berettas','P2000','R8 Revolver','Nova','XM1014','Sawed-Off','MAG-7','Negev','M249','SSG 08','AWP','SCAR-20','G3SG1']);
  data = data.filter(r => {
    const n = r.skin_name;
    if (!n.includes('|') && !n.includes('★')) {
      const base = n.replace(/^StatTrak™\s*/i, '').replace(/^Souvenir\s*/i, '').trim();
      if (BASE_WEAPONS.has(base)) return false;
    }
    if (/\b(Coin|Medal|Badge)\b/i.test(n)) return false;
    return true;
  });
  // Deduplicate: strip exterior only → unique base names. StatTrak and Souvenir stay
  // distinct rows (like each other) so the search results themselves cover that choice.
  const EXTS = ['Factory New','Minimal Wear','Field-Tested','Well-Worn','Battle-Scarred'];
  const stripExt = n => { let r = n; for (const e of EXTS) r = r.replace(` (${e})`, ''); return r.trim(); };
  const getBase  = n => stripExt(n);
  const baseMap = {};
  for (const r of data) {
    const base = getBase(r.skin_name);
    const hadExt = EXTS.some(e => r.skin_name.includes(`(${e})`));
    if (!baseMap[base]) baseMap[base] = { skin_name: base, hasExterior: hadExt };
  }
  // Sort by the underlying item name, not the raw skin_name string: a leading "★" (knives/
  // gloves) sorts before regular letters under locale comparison and would otherwise cluster
  // all star items ahead of everything else. Strip ★/StatTrak™/Souvenir prefixes for ordering
  // purposes only. Vanilla knives/gloves are stored without a " | Vanilla" suffix (that's a
  // display-only label), so append it here too — otherwise the bare name sorts before every
  // patterned sibling as a string prefix instead of falling alphabetically among them.
  const sortName = n => {
    const isVanilla = n.includes('★') && !n.includes('|');
    const stripped = n.replace(/^★\s*/, '').replace(/^StatTrak™\s*/i, '').replace(/^Souvenir\s*/i, '').trim();
    return isVanilla ? `${stripped} | Vanilla` : stripped;
  };
  res.json(Object.values(baseMap).sort((a, b) => sortName(a.skin_name).localeCompare(sortName(b.skin_name))).slice(0, 15));
});

const steamInvCache = new Map(); // steamId → { payload, ts }
const STEAM_INV_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

app.get('/api/cs/steam/inventory/:steamId', requireUser, heavyRateLimit(60000, 'steam-inv'), async (req, res) => {
  if (!/^\d{17}$/.test(req.params.steamId)) return res.status(400).json({ error: 'Invalid Steam ID' });
  const cacheKey = `v3:${req.params.steamId}`;
  const cached = steamInvCache.get(cacheKey);

  // Serve from server-side cache if fresh (avoids hammering Steam on every tab visit)
  if (cached && Date.now() - cached.ts < STEAM_INV_CACHE_TTL_MS) {
    return res.json({ ...cached.payload, fromCache: true });
  }

  try {
    const data = await fetchJSON(`https://steamcommunity.com/inventory/${req.params.steamId}/730/2?l=english&count=500`);
    if (!data?.assets) return res.status(404).json({ error:'Inventory not found or private' });
    const descMap = {};
    (data.descriptions||[]).forEach(d=>{ descMap[`${d.classid}_${d.instanceid}`]=d; });

    const items = (data.assets||[]).map(asset => {
      const desc = descMap[`${asset.classid}_${asset.instanceid}`];
      const name = desc?.market_hash_name || desc?.name || 'Unknown';
      const tags = parseSteamTags(desc?.tags);
      const stickers = parseSteamStickers(desc?.descriptions);
      const actionLink = desc?.actions?.[0]?.link;
      const inspectLink = actionLink
        ? actionLink.replace('%owner_steamid%', req.params.steamId).replace('%assetid%', asset.assetid).replace('%d%', '0')
        : null;
      return {
        assetId: asset.assetid, name,
        iconUrl: desc?.icon_url ? `https://community.cloudflare.steamstatic.com/economy/image/${desc.icon_url}/360x360` : null,
        tradable: desc?.tradable === 1, type: desc?.type || '',
        exterior: tags.exterior || null, quality: tags.quality || null,
        rarity: tags.rarity || null, rarityColor: tags.rarityColor || null, stickers,
        inspectLink,
      };
    }).filter(i => i.name !== 'Unknown');

    const payload = { items, count: items.length };
    steamInvCache.delete(cacheKey);
    steamInvCache.set(cacheKey, { payload, ts: Date.now() });
    // Keep stale entries for the Steam-outage fallback below, but cap how many are held
    if (steamInvCache.size > 1000) steamInvCache.delete(steamInvCache.keys().next().value);
    res.json(payload);
  } catch(e) {
    // On Steam error (rate-limit, private, etc.) serve stale cache rather than a hard failure
    if (cached) {
      log.warn('steam inventory fetch failed — serving stale cache', { error: e.message, steamId: req.params.steamId });
      return res.json({ ...cached.payload, stale: true, staleReason: e.message });
    }
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/cs/inventory', requireUser, async (req, res) => {
  const { data, error } = await db.from('cs_inventory').select('*, cs_sales(*)').eq('user_id', req.user.id).order('purchase_date', { ascending:false });
  if (error) { log.error('cs_inventory GET failed', { error: error.message, userId: req.user.id }); return res.status(500).json({ error: error.message }); }
  // Prices are stored exactly as entered, in USD — nothing to convert
  res.json((data || []).map(({ cs_sales, purchase_currency, purchase_price_sek, ...item }) => ({
    ...item,
    sale_price: cs_sales?.[0]?.sale_price ?? null,
    sale_date: cs_sales?.[0]?.sale_date ?? null,
  })));
});

// Every price is a USD amount the user typed in: a finite, non-negative number, kept to cents.
// Returns null for anything else.
function parseUsd(v) {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) && n >= 0 && n < 1e9 ? Math.round(n * 100) / 100 : null;
}

// Dates are sent as YYYY-MM-DD (the date fields' format) and must be a real calendar day
function isIsoDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
// The text fields of a trade are shown in feeds and on share pages, so they're checked for type and length.
// Returns an error message to send back, or null when they're fine.
function tradeFieldsError({ skin_name, exterior, purchase_date, notes }) {
  if (typeof skin_name !== 'string' || !skin_name.trim() || skin_name.length > 200) return 'Enter an item name (200 characters max).';
  if (exterior != null && exterior !== '' && (typeof exterior !== 'string' || exterior.length > 40)) return 'Invalid wear.';
  if (!isIsoDate(purchase_date)) return 'Enter a valid buy date (YYYY-MM-DD).';
  if (notes != null && (typeof notes !== 'string' || notes.length > 2000)) return 'Notes must be text, 2000 characters max.';
  return null;
}

const STEAM_SCREENSHOT_RE =/^https:\/\/steamcommunity\.com\/sharedfiles\/filedetails\/\?id=\d+$/;
function validateScreenshotUrl(url) {
  if (!url) return null;
  if (!STEAM_SCREENSHOT_RE.test(url)) return false;
  return url;
}

// Sticker images must be served by Steam. The host is checked on the parsed URL — a regex on
// the raw string can be fooled (e.g. "https://evil.com?.steamstatic.com/" has host evil.com).
// akamaihd.net is shared by every Akamai customer, so only Steam's own host there is allowed.
const STICKER_HOST_SUFFIXES = ['.steamstatic.com', '.steamcommunity.com'];
const STICKER_HOSTS_EXACT = ['steamcdn-a.akamaihd.net'];
function isSteamImageUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  const host = u.hostname.toLowerCase();
  return STICKER_HOSTS_EXACT.includes(host) || STICKER_HOST_SUFFIXES.some(s => host.endsWith(s));
}
function safeStickerList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(s => s && typeof s.url === 'string' && isSteamImageUrl(s.url))
            .map(s => ({ url: s.url, name: typeof s.name === 'string' ? s.name.slice(0, 100) : '' }))
            .slice(0, 8);
}

app.post('/api/cs/inventory', requireUser, async (req, res) => {
  const { skin_name, exterior, float_value, pattern, purchase_price, purchase_date, notes, screenshot_url, steam_asset_id, icon_url, stickers } = req.body;
  const fieldErr = tradeFieldsError({ skin_name, exterior, purchase_date, notes });
  if (fieldErr) return res.status(400).json({ error: fieldErr });
  const price = parseUsd(purchase_price);
  if (price == null) return res.status(400).json({ error: 'Enter a valid buy price in USD.' });
  if (screenshot_url && validateScreenshotUrl(screenshot_url) === false) return res.status(400).json({ error: 'Invalid screenshot URL.' });
  const safeScreenshotUrl = validateScreenshotUrl(screenshot_url);
  const safeIconUrl = icon_url && /^https:\/\/community\.cloudflare\.steamstatic\.com\//.test(icon_url) ? icon_url : null;
  const safeFloat = float_value !== '' && float_value != null ? parseFloat(float_value) : null;
  const safePattern = pattern !== '' && pattern != null ? parseInt(pattern) : null;
  const { data, error } = await db.from('cs_inventory').insert({ user_id:req.user.id, skin_name, exterior, float_value:safeFloat, pattern:safePattern, purchase_price:price, purchase_currency:'USD', purchase_date, notes, screenshot_url:safeScreenshotUrl, steam_asset_id:steam_asset_id||null, icon_url:safeIconUrl||null, share_token:crypto.randomUUID(), stickers:safeStickerList(stickers) }).select().single();
  if (error) return res.status(500).json({ error:error.message });
  const safeStickers = safeStickerList(stickers);
  // One post per new trade: the screenshot version when there's a screenshot, otherwise the plain one
  if (!safeScreenshotUrl) {
    await appendActivity(req.user.id, 'cs_trade', { action:'buy', inventoryId: data.id, skinName:skin_name, price, currency:'USD', exterior, floatValue: safeFloat, iconUrl: safeIconUrl || null, stickers: safeStickers });
  } else {
    const idMatch = safeScreenshotUrl.match(/id=(\d+)/);
    let screenshotImgUrl = null;
    if (idMatch) {
      try { screenshotImgUrl = await fetchSteamScreenshotPreview(idMatch[1]); } catch(e) {}
    }
    await appendActivity(req.user.id, 'cs_trade_screenshot', {
      inventoryId: data.id,
      skinName: skin_name, exterior, floatValue: safeFloat,
      screenshotUrl: safeScreenshotUrl, screenshotImgUrl,
      iconUrl: safeIconUrl || null,
      action: 'buy',
      price, currency: 'USD',
      stickers: safeStickers,
    });
  }
  res.json({ id:data.id, success:true });
});

app.put('/api/cs/inventory/:id', requireUser, async (req, res) => {
  const { skin_name, exterior, float_value, pattern, purchase_price, purchase_date, notes, screenshot_url, steam_asset_id, icon_url, stickers } = req.body;
  const fieldErr = tradeFieldsError({ skin_name, exterior, purchase_date, notes });
  if (fieldErr) return res.status(400).json({ error: fieldErr });
  const price = parseUsd(purchase_price);
  if (price == null) return res.status(400).json({ error: 'Enter a valid buy price in USD.' });
  if (screenshot_url && validateScreenshotUrl(screenshot_url) === false) return res.status(400).json({ error: 'Invalid screenshot URL.' });
  const safeScreenshotUrl = validateScreenshotUrl(screenshot_url);
  const { data: existing } = await db.from('cs_inventory').select('skin_name, screenshot_url, sold, stickers, icon_url').eq('id', req.params.id).eq('user_id', req.user.id).single();
  if (!existing) return res.status(404).json({ error: 'Item not found.' });
  const safeIconUrl = icon_url && /^https:\/\/community\.cloudflare\.steamstatic\.com\//.test(icon_url) ? icon_url : null;
  const safeFloat = float_value !== '' && float_value != null ? parseFloat(float_value) : null;
  const safePattern = pattern !== '' && pattern != null ? parseInt(pattern) : null;
  const updateFields = { skin_name, exterior, float_value: safeFloat, pattern: safePattern, purchase_price: price, purchase_currency: 'USD', purchase_date, notes, screenshot_url: safeScreenshotUrl };
  // Only touch fields the client actually sent — leaving one out must keep the stored value,
  // not wipe it (an omitted icon_url used to erase the item's icon)
  if (steam_asset_id !== undefined) updateFields.steam_asset_id = steam_asset_id || null;
  if (icon_url !== undefined) updateFields.icon_url = safeIconUrl;
  if (stickers !== undefined) updateFields.stickers = safeStickerList(stickers);
  const { error } = await db.from('cs_inventory')
    .update(updateFields)
    .eq('id', req.params.id)
    .eq('user_id', req.user.id);
  if (error) return res.status(500).json({ error: error.message });
  if (safeScreenshotUrl && !existing?.screenshot_url) {
    const idMatch = safeScreenshotUrl.match(/id=(\d+)/);
    let screenshotImgUrl = null;
    if (idMatch) {
      try { screenshotImgUrl = await fetchSteamScreenshotPreview(idMatch[1]); } catch(e) {}
    }
    const isSold = existing?.sold ?? false;
    await appendActivity(req.user.id, 'cs_trade_screenshot', {
      inventoryId: req.params.id,
      skinName: skin_name, exterior, floatValue: safeFloat,
      screenshotUrl: safeScreenshotUrl, screenshotImgUrl,
      iconUrl: (icon_url !== undefined ? safeIconUrl : existing.icon_url) || null,
      action: isSold ? 'sell' : 'buy',
      price,
      currency: 'USD',
      stickers: stickers !== undefined ? safeStickerList(stickers) : (existing.stickers || []),
      isUpdate: true,
    });
  }
  res.json({ success: true });
});

app.delete('/api/cs/inventory/:id', requireUser, async (req, res) => {
  const { data: deleted, error } = await db.from('cs_inventory').delete().eq('id', req.params.id).eq('user_id', req.user.id).select('id');
  if (error) { log.error('cs_inventory delete failed', { error: error.message, userId: req.user.id }); return res.status(500).json({ error: 'Could not delete the trade. Please try again.' }); }
  if (!deleted?.length) return res.status(404).json({ error: 'Item not found.' });
  // Remove the trade's feed posts too. Posts store inventoryId as a number or a string,
  // and ->> compares as text, so one filter catches both
  const { error: actErr } = await db.from('activity').delete()
    .eq('user_id', req.user.id)
    .in('type', [...TRADE_POST_TYPES])
    .eq('payload->>inventoryId', String(req.params.id));
  if (actErr) log.warn('trade post cleanup failed', { error: actErr.message, userId: req.user.id });
  res.json({ success:true });
});

app.post('/api/cs/inventory/:id/sell', requireUser, async (req, res) => {
  const { sale_price, sale_date, notes, screenshot_url } = req.body;
  const salePrice = parseUsd(sale_price);
  if (salePrice == null) return res.status(400).json({ error: 'Enter a valid sale price in USD.' });
  if (!isIsoDate(sale_date)) return res.status(400).json({ error: 'Enter a valid sale date (YYYY-MM-DD).' });
  if (screenshot_url && validateScreenshotUrl(screenshot_url) === false) return res.status(400).json({ error: 'Invalid screenshot URL.' });
  const safeScreenshotUrl = validateScreenshotUrl(screenshot_url);
  if (notes != null && (typeof notes !== 'string' || notes.length > 2000)) return res.status(400).json({ error: 'Notes must be text, 2000 characters max.' });
  const { data: item } = await db.from('cs_inventory').select('skin_name, exterior, float_value, purchase_price, sold, icon_url, stickers').eq('id', req.params.id).eq('user_id', req.user.id).single();
  if (!item) return res.status(404).json({ error: 'Item not found.' });
  if (item.sold) return res.status(409).json({ error: 'Item already marked as sold.' });
  // Claim the item in one conditional update: only a request that flips it from unsold to sold
  // proceeds, so two quick "Confirm Sale" clicks can't both record a sale
  const { data: claimed, error: claimErr } = await db.from('cs_inventory')
    .update({ sold: true })
    .eq('id', req.params.id).eq('user_id', req.user.id).not('sold', 'is', true)
    .select('id');
  if (claimErr) return res.status(500).json({ error: claimErr.message });
  if (!claimed?.length) return res.status(409).json({ error: 'Item already marked as sold.' });
  const { data, error: saleErr } = await db.from('cs_sales').insert({ inventory_id:req.params.id, user_id:req.user.id, sale_price:salePrice, sale_currency:'USD', sale_date, notes, screenshot_url:safeScreenshotUrl }).select().single();
  if (saleErr) {
    // Undo the claim so the item isn't left "sold" with no sale recorded
    await db.from('cs_inventory').update({ sold: false }).eq('id', req.params.id).eq('user_id', req.user.id);
    return res.status(500).json({ error: 'Could not save the sale. Please try again.' });
  }
  await appendActivity(req.user.id, 'cs_trade', { action:'sell', inventoryId: req.params.id, skinName:item.skin_name, exterior: item.exterior, floatValue: item.float_value, buyPrice:item.purchase_price, sellPrice:salePrice, currency:'USD', iconUrl: item.icon_url || null, stickers: item.stickers || [] });
  res.json({ id:data?.id, success:true });
});

// Full-resolution image for a Steam screenshot. Only `file_url` is the real image —
// `preview_url` is a ~200px thumbnail that looks blurry at post size, so it's never used.
// Returns { url, notPublic }: notPublic is true only when Steam answered but exposes no image
// (screenshot private, friends-only or deleted — result 9), never on a network failure.
async function steamScreenshotInfo(id) {
  const STEAM_KEY = process.env.STEAM_API_KEY;
  let answered = false;
  if (STEAM_KEY) {
    try {
      const r = await fetch(
        `https://api.steampowered.com/IPublishedFileService/GetDetails/v1/?key=${STEAM_KEY}&publishedfileids[0]=${id}`,
        { signal: AbortSignal.timeout(8000) }
      );
      const detail = (await r.json())?.response?.publishedfiledetails?.[0];
      if (detail?.file_url) return { url: detail.file_url, notPublic: false };
      if (detail) answered = true;
    } catch {}
  }
  try {
    const r = await fetch('https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `itemcount=1&publishedfileids[0]=${id}`,
      signal: AbortSignal.timeout(8000),
    });
    const detail = (await r.json())?.response?.publishedfiledetails?.[0];
    if (detail?.file_url) return { url: detail.file_url, notPublic: false };
    if (detail) answered = true;
  } catch {}
  return { url: null, notPublic: answered };
}
// Every feed post and every public /trade page view asks for its screenshot, so answers are
// cached. Only definite answers (an image, or "not public") — network failures are retried.
const screenshotCache = boundedCache(5000, 6 * 60 * 60 * 1000);
async function cachedScreenshotInfo(id) {
  const cached = screenshotCache.get(id);
  if (cached) return cached;
  const info = await steamScreenshotInfo(id);
  if (info.url || info.notPublic) screenshotCache.set(id, info);
  return info;
}
const fetchSteamScreenshotPreview = async id => (await cachedScreenshotInfo(id)).url;

app.get('/api/cs/steam/screenshot/:id', requireUser, async (req, res) => {
  const { id } = req.params;
  if (!/^\d+$/.test(id)) return res.status(400).json({ error: 'Invalid screenshot ID' });
  try {
    const { url, notPublic } = await cachedScreenshotInfo(id);
    if (url) return res.json({ previewUrl: url });
    if (notPublic) return res.json({ previewUrl: null, notPublic: true });
    res.status(502).json({ error: 'Steam is unavailable right now' });
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/cs/pnl', requireUser, async (req, res) => {
  const [{ data: sold }, { data: holding }] = await Promise.all([
    db.from('cs_inventory').select('purchase_price, cs_sales(sale_price)').eq('user_id', req.user.id).eq('sold', true),
    // Unsold means "not true": rows saved before `sold` had a default have it empty, and still count as held
    db.from('cs_inventory').select('purchase_price').eq('user_id', req.user.id).not('sold', 'is', true),
  ]);
  const usd = n => Number(n) || 0;
  const realised = (sold || []).reduce((s, r) => s + usd(r.cs_sales?.[0]?.sale_price) - usd(r.purchase_price), 0);
  const invested = (holding || []).reduce((s, r) => s + usd(r.purchase_price), 0);
  res.json({
    realised: parseFloat(realised.toFixed(2)),
    totalInvested: parseFloat(invested.toFixed(2)),
    soldCount: (sold || []).length, holdingCount: (holding || []).length,
  });
});

// ── Admin routes ─────────────────────────────────────────────────────────────

// Email preview — open in browser; accepts token as query param for convenience
app.get('/api/admin/email-templates', requireAdmin, (req, res) => {
  res.json(Object.entries(EMAIL_TEMPLATES).map(([type, t]) => ({ type, label: t.label })));
});

// Sample values for previews and test sends. Links point at harmless preview tokens, so a test email can't
// reset a password or verify an address.
const sampleEmailVars = (type, username) => ({
  username,
  newEmail: 'new.address@example.com',
  url: type === 'checkin-reminder' ? `${APP_URL}/finance/assets?checkin=1` : `${APP_URL}/?${type.includes('reset') ? 'reset_token' : 'email_token'}=preview`,
  month: new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), pending: 3, total: 5,
  unsubscribeUrl: `${APP_URL}/api/capital/reminders/unsubscribe?preview=1`,
});

// Renders a template exactly as it's sent, filled with sample values
app.get('/api/admin/preview-email', requireAdmin, (req, res) => {
  const type = EMAIL_TEMPLATES[req.query.type] ? req.query.type : 'welcome';
  const { html } = renderEmail(type, sampleEmailVars(type, req.username));
  res.setHeader('Content-Type', 'text/html');
  res.send(html);
});

// Test send: delivers a template with the same sample values to a real address, subject marked [Test].
// Limited to 5 per 10 minutes per admin, and every send goes to the moderation log.
app.post('/api/admin/test-email', requireAdmin, async (req, res) => {
  if (!resend) return res.status(500).json({ error: 'Email service is not configured (RESEND_API_KEY).' });
  const type = String(req.body?.type || '');
  const to = typeof req.body?.to === 'string' ? req.body.to.trim().toLowerCase() : '';
  if (!EMAIL_TEMPLATES[type]) return res.status(400).json({ error: 'Pick an email template.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 254) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (hitLimit(`test-email:${req.user.id}`, 5, 10 * 60 * 1000)) return res.status(429).json({ error: 'Too many test emails. Wait a few minutes and try again.' });
  const { subject, html } = renderEmail(type, sampleEmailVars(type, req.username));
  const { error } = await resend.emails.send({ from: 'Verumen <noreply@verumen.com>', to, subject: `[Test] ${subject}`, html });
  if (error) { log.error('test email failed', { type, error: error.message }); return res.status(502).json({ error: `Resend refused the email: ${error.message}` }); }
  await appendModLog(req.username, 'test-email', '-', `${EMAIL_TEMPLATES[type].label} → ${to}`);
  res.json({ success: true });
});

app.get('/api/admin/stats', requireAdmin, async (req, res) => {
  try {
    const [{ data: profiles }, { count: totalTrades }, { data: pendingTokens }] = await Promise.all([
      db.from('profiles').select('id, username, role, created_at, public_inventory, avatar_base64, email, email_verified'),
      db.from('cs_inventory').select('*', { count:'exact', head:true }),
      db.from('email_verification_tokens').select('username, email, expires_at').eq('used', false).gt('expires_at', new Date().toISOString()),
    ]);

    // Latest active pending verification token per user
    const pendingEmailMap = {};
    (pendingTokens || []).forEach(t => { pendingEmailMap[t.username] = { email: t.email, expiresAt: t.expires_at }; });

    const usersStats = (profiles || []).map(p => ({
      username: p.username, role: p.role, createdAt: p.created_at,
      isRoot: isRootAdmin(p.id),
      publicInventory: p.public_inventory,
      avatarBase64: p.avatar_base64 || null,
      email: p.email || null,
      emailVerified: p.email_verified || false,
      pendingEmail: pendingEmailMap[p.username] || null,
    }));

    const mem = process.memoryUsage();
    res.json({
      system: { uptime: Math.floor(process.uptime()), nodeVersion: process.version, memoryMB: Math.round(mem.rss/1024/1024), heapUsedMB: Math.round(mem.heapUsed/1024/1024), platform: process.platform },
      users: usersStats,
      // Lets the admin panel show only the actions the server will actually allow
      viewer: { isRoot: isRootAdmin(req.user.id), isRecovery: isRecoveryAdmin(req.user.id) },
      totals: { userCount: (profiles||[]).length, totalTrades: totalTrades||0 },
    });
  } catch(e) {
    log.error('admin/stats failed', { error: e.message });
    res.status(500).json({ error: e.message });
  }
});

// Staff (admins/mods) may only change credentials of regular users — never of each other.
// Sole exception: the recovery account may reset the root admin's password.
// `target` must include its `id`.
function credentialChangeBlocked(actorId, target, { passwordReset = false } = {}) {
  if (isRootAdmin(target.id)) {
    return passwordReset && isRecoveryAdmin(actorId)
      ? null
      : "You don't have permission to change the root admin account's credentials.";
  }
  if (isStaffRole(target.role)) return "Staff accounts' credentials can't be changed by other staff.";
  return null;
}

app.delete('/api/admin/users/:username', requireAdmin, async (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'Password required' });
  const email = `${req.username.toLowerCase()}@statera.local`;
  const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
  if (authError) return res.status(401).json({ error: 'Incorrect password' });
  const { data: profile } = await db.from('profiles').select('id, role').eq('username', req.params.username).single();
  if (!profile) return res.status(404).json({ error:'User not found.' });
  if (isRootAdmin(profile.id)) return res.status(400).json({ error:'Cannot delete admin account.' });
  if (profile.id === req.user.id) return res.status(400).json({ error:'You cannot delete your own account.' });
  // Same rule as credential changes: staff can't remove each other — only the root admin can.
  // That includes developer accounts: the root admin may delete one, other admins and developers may not.
  if (isStaffRole(profile.role) && !isRootAdmin(req.user.id))
    return res.status(403).json({ error: 'Only the root admin can delete staff accounts.' });
  await removeUserDocuments(profile.id);
  const { error: delError } = await supabase.auth.admin.deleteUser(profile.id);
  if (delError) return res.status(500).json({ error: 'Failed to delete user: ' + delError.message });
  await appendModLog(req.username, 'delete-user', req.params.username);
  res.json({ success:true });
});

app.post('/api/admin/users/:username/reset-password', requireAdmin, async (req, res) => {
  const { newPassword } = req.body;
  if (!newPassword||newPassword.length<6) return res.status(400).json({ error:'Password must be at least 6 characters.' });
  const { data: profile } = await db.from('profiles').select('id, username, role').eq('username', req.params.username).single();
  if (!profile) return res.status(404).json({ error:'User not found.' });
  const blocked = credentialChangeBlocked(req.user.id, profile, { passwordReset: true });
  if (blocked) return res.status(403).json({ error: blocked });
  await supabase.auth.admin.updateUserById(profile.id, { password:newPassword });
  await markPasswordChanged(profile.id);
  await appendModLog(req.username, 'reset-password', req.params.username);
  res.json({ success:true });
});

app.post('/api/admin/users/:username/set-email', requireAdmin, async (req, res) => {
  const { username } = req.params;
  const { email } = req.body;
  const { data: profile } = await db.from('profiles').select('id, username, role').eq('username', username).single();
  if (!profile) return res.status(404).json({ error: 'User not found.' });
  const blocked = credentialChangeBlocked(req.user.id, profile);
  if (blocked) return res.status(403).json({ error: blocked });
  if (email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Invalid email format.' });
    const { data: existing } = await db.from('profiles').select('username').ilike('email', escapeLike(email)).single();
    if (existing && existing.username !== username) return res.status(400).json({ error: 'Email already in use by another user.' });
  }
  // If clearing email, update profiles immediately. Otherwise, don't commit until user verifies —
  // so if the link expires unused, profiles.email stays unchanged.
  if (!email) {
    await db.from('profiles').update({ email: null, email_verified: false }).eq('username', username);
    await appendModLog(req.username, 'set-email', username, 'cleared');
    return res.json({ success: true, emailSent: false });
  }
  // Invalidate any prior pending tokens for this user
  await db.from('email_verification_tokens').update({ used: true }).eq('username', username).eq('used', false);
  let emailSent = false;
  if (resend) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24 hours
    const { error: insertErr } = await db.from('email_verification_tokens').insert({ username, email, token, expires_at: expiresAt });
    if (insertErr) {
      log.error('Failed to insert verification token', { error: insertErr.message, username, email });
      return res.status(500).json({ error: 'Failed to create verification token: ' + insertErr.message });
    }
    const verifyUrl = `${APP_URL}/?email_token=${token}`;
    await resend.emails.send({
      from: 'Verumen <noreply@verumen.com>',
      to: email,
      ...renderEmail('admin-verify', { username, url: verifyUrl }),
    }).then(() => { emailSent = true; }).catch(e => log.error('verify email send failed', { error: e.message }));
  }
  // The address itself isn't logged — moderators can read this log but not users' emails
  await appendModLog(req.username, 'set-email', username, emailSent ? 'verification link sent' : 'verification email not sent');
  res.json({ success: true, emailSent });
});

app.post('/api/auth/verify-email', async (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'Token required.' });
  if (typeof token !== 'string') return res.status(400).json({ error: 'Invalid or expired verification link.' });
  const { data: record } = await db.from('email_verification_tokens').select('*').eq('token', token).single();
  if (!record) return res.status(400).json({ error: 'Invalid or expired verification link.' });
  if (record.used) return res.status(400).json({ error: 'This link has already been used.' });
  if (new Date(record.expires_at) < new Date()) return res.status(400).json({ error: 'Verification link has expired.' });
  // Claim the link in one conditional update, so two clicks can't both use it
  const { data: claimed } = await db.from('email_verification_tokens').update({ used: true }).eq('token', token).eq('used', false).select('token');
  if (!claimed?.length) return res.status(400).json({ error: 'This link has already been used.' });
  // Another account may have confirmed the same address since this link was sent
  const { data: owner } = await db.from('profiles').select('username').ilike('email', escapeLike(record.email)).neq('username', record.username).limit(1);
  if (owner?.length) return res.status(400).json({ error: 'That email address is already in use by another account.' });
  // Commit the email to profiles now that the user confirmed ownership
  const { data: updatedRows, error: updateErr } = await db
    .from('profiles')
    .update({ email: record.email, email_verified: true })
    .eq('username', record.username)
    .select('id');
  if (updateErr) {
    log.error('Failed to commit verified email to profile', { error: updateErr.message, username: record.username, email: record.email });
    return res.status(500).json({ error: 'Failed to save email: ' + updateErr.message });
  }
  if (!updatedRows || updatedRows.length === 0) {
    log.error('verify-email: update matched 0 rows', { username: record.username, email: record.email });
    return res.status(500).json({ error: `No profile found for username "${record.username}" — email not saved.` });
  }
  res.json({ success: true, username: record.username });
});

app.post('/api/admin/users/:username/send-reset-email', requireAdmin, async (req, res) => {
  const { data: profile } = await db.from('profiles').select('id, email, username, role').eq('username', req.params.username).single();
  if (!profile) return res.status(404).json({ error: 'User not found.' });
  const blocked = credentialChangeBlocked(req.user.id, profile, { passwordReset: true });
  if (blocked) return res.status(403).json({ error: blocked });
  if (!profile.email) return res.status(400).json({ error: 'This user has no email address on file.' });
  if (!resend) return res.status(500).json({ error: 'Email service not configured.' });
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 minutes
  await db.from('password_reset_tokens').insert({ username: req.params.username, token, expires_at: expiresAt });
  const resetUrl = `${APP_URL}/?reset_token=${token}`;
  await resend.emails.send({
    from: 'Verumen <noreply@verumen.com>',
    to: profile.email,
    ...renderEmail('admin-reset', { url: resetUrl }),
  }).catch(e => log.error('resend admin reset failed', { error: e.message }));
  await appendModLog(req.username, 'send-reset-email', req.params.username);
  res.json({ success: true });
});

app.post('/api/admin/users/:username/set-role', requireAdmin, async (req, res) => {
  const { role } = req.body;
  if (!['user','moderator'].includes(role)) return res.status(400).json({ error:'Invalid role.' });
  // Admin roles are only changed via set-role-admin (root admin only), so this route can't demote an admin
  const { data: target } = await db.from('profiles').select('id, role').eq('username', req.params.username).single();
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (isRootAdmin(target.id)) return res.status(400).json({ error: 'Cannot change the root admin role.' });
  if (target.role === 'developer') return res.status(403).json({ error: 'The developer role can only be changed in the database.' });
  if (target.role === 'admin') return res.status(403).json({ error: 'Only the root admin account can manage admin roles.' });
  await db.from('profiles').update({ role }).eq('username', req.params.username);
  await appendModLog(req.username, `set-role:${role}`, req.params.username);
  res.json({ success:true });
});

app.post('/api/admin/users/:username/set-role-admin', requireAdmin, async (req, res) => {
  // Only the root admin account can grant or revoke admin role
  if (!isRootAdmin(req.user.id)) return res.status(403).json({ error: 'Only the root admin account can manage admin roles.' });
  const { role } = req.body;
  if (!['user','moderator','admin'].includes(role)) return res.status(400).json({ error: 'Invalid role.' });
  const { data: target } = await db.from('profiles').select('id, role').eq('username', req.params.username).single();
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'developer') return res.status(403).json({ error: 'The developer role can only be changed in the database.' });
  // Protect the root admin account from being demoted
  if (isRootAdmin(target.id)) return res.status(400).json({ error: 'Cannot change the root admin role.' });
  await db.from('profiles').update({ role }).eq('id', target.id);
  await appendModLog(req.username, `set-role-admin:${role}`, req.params.username);
  res.json({ success: true });
});

app.post('/api/admin/users/:username/clear-bio', requireAdmin, async (req, res) => {
  const { data: target } = await db.from('profiles').select('id, role').eq('username', req.params.username).single();
  if (!target) return res.status(404).json({ error: 'User not found.' });
  // Same rule as deleting: staff (including developers and the root admin) can't edit each other's
  // profiles — only the root admin can. Clearing your own bio is fine.
  if (isStaffRole(target.role) && target.id !== req.user.id && !isRootAdmin(req.user.id))
    return res.status(403).json({ error: "Only the root admin can edit other staff members' profiles." });
  await db.from('profiles').update({ bio:'' }).eq('id', target.id);
  await appendModLog(req.username, 'clear-bio', req.params.username);
  res.json({ success:true });
});

app.post('/api/admin/announcements', requireAdmin, async (req, res) => {
  const { title, message, type } = req.body;
  if (!title||!message) return res.status(400).json({ error:'title and message required.' });
  const { data, error } = await db.from('announcements').insert({ title, message, type:type||'info', posted_by:req.username }).select().single();
  if (error) return res.status(500).json({ error:error.message });
  await appendModLog(req.username, 'post-announcement', '-', title);
  res.json({ success:true, announcement:data });
});

app.delete('/api/admin/announcements/:id', requireAdmin, async (req, res) => {
  await db.from('announcements').delete().eq('id', req.params.id);
  await appendModLog(req.username, 'delete-announcement', '-', req.params.id);
  res.json({ success:true });
});

// ── Moderator routes ─────────────────────────────────────────────────────────
// Read-only overview for the moderator panel: system health, registration settings and totals.
// Nothing here can change state; the settings are only changed through the admin endpoints.
app.get('/api/mod/overview', requireModerator, async (req, res) => {
  try {
    const [{ count: userCount }, { count: totalTrades }, { data: settings }, { data: dbSize }] = await Promise.all([
      db.from('profiles').select('*', { count: 'exact', head: true }),
      db.from('cs_inventory').select('*', { count: 'exact', head: true }),
      db.from('app_settings').select('key, value').in('key', ['allowRegistration', 'userLimit']),
      db.rpc('get_db_size_stats'),
    ]);
    const s = {};
    (settings || []).forEach(r => { s[r.key] = r.value; });
    const mem = process.memoryUsage();
    res.json({
      system: { uptime: Math.floor(process.uptime()), nodeVersion: process.version, memoryMB: Math.round(mem.rss/1024/1024), heapUsedMB: Math.round(mem.heapUsed/1024/1024) },
      registration: { allowRegistration: s.allowRegistration !== 'false', userLimit: parseInt(s.userLimit || '0', 10) },
      totals: { userCount: userCount || 0, totalTrades: totalTrades || 0 },
      dbSize: dbSize ? { dbSizeBytes: dbSize.dbSizeBytes, dbSizePretty: dbSize.dbSizePretty } : null,
    });
  } catch(e) {
    log.error('mod/overview failed', { error: e.message });
    res.status(500).json({ error: e.message });
  }
});

// Staff action log for the admin and moderator panels, newest first
app.get('/api/mod/log', requireModerator, async (req, res) => {
  const { data, error } = await db.from('moderation_log').select('*').order('created_at', { ascending:false }).limit(200);
  if (error) return res.status(500).json({ error: error.message });
  res.json((data || []).map(r => ({
    id: r.id ?? null,
    createdAt: r.created_at,
    moderator: r.moderator,
    action: r.action,
    targetUser: r.target_user,
    details: r.details || '',
  })));
});

app.post('/api/mod/users/:username/reset-password', requireModerator, async (req, res) => {
  const { newPassword } = req.body;
  if (!newPassword || newPassword.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  const { data: profile } = await db.from('profiles').select('id, username, role').eq('username', req.params.username).single();
  if (!profile) return res.status(404).json({ error:'User not found.' });
  const blocked = credentialChangeBlocked(req.user.id, profile);
  if (blocked) return res.status(403).json({ error: blocked });
  await supabase.auth.admin.updateUserById(profile.id, { password:newPassword });
  await markPasswordChanged(profile.id);
  await appendModLog(req.username, 'reset-password', req.params.username);
  res.json({ success:true });
});

app.post('/api/mod/users/:username/clear-bio', requireModerator, async (req, res) => {
  const { data: target } = await db.from('profiles').select('id, role').eq('username', req.params.username).single();
  if (!target) return res.status(404).json({ error: 'User not found.' });
  // Same rule as the admin route, so an admin can't use this one to get around it
  if (isStaffRole(target.role) && target.id !== req.user.id && !isRootAdmin(req.user.id))
    return res.status(403).json({ error: "Only the root admin can edit other staff members' profiles." });
  await db.from('profiles').update({ bio:'' }).eq('id', target.id);
  await appendModLog(req.username, 'clear-bio', req.params.username);
  res.json({ success:true });
});

app.post('/api/mod/announcements', requireModerator, async (req, res) => {
  const { title, message, type } = req.body;
  if (!title||!message) return res.status(400).json({ error:'title and message required.' });
  const { data } = await db.from('announcements').insert({ title, message, type:type||'info', posted_by:req.username }).select().single();
  await appendModLog(req.username, 'post-announcement', '-', title);
  res.json({ success:true, announcement:data });
});

app.delete('/api/mod/announcements/:id', requireModerator, async (req, res) => {
  await db.from('announcements').delete().eq('id', req.params.id);
  await appendModLog(req.username, 'delete-announcement', '-', req.params.id);
  res.json({ success:true });
});

// ── Steam OpenID verification ───────────────────────────────────────────────
const STEAM_OPENID_URL = 'https://steamcommunity.com/openid/login';
const BASE_URL = process.env.BASE_URL || (process.env.NODE_ENV === 'production' ? 'https://verumen.com' : 'http://localhost:5173');

// Short-lived opaque state tokens: code → { userId, expiresAt }
const steamLinkTokens = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of steamLinkTokens) if (now > v.expiresAt) steamLinkTokens.delete(k); }, 60 * 1000).unref();

// Step 1: Redirect user to Steam login
app.get('/api/steam/auth', requireUser, (req, res) => {
  const state = crypto.randomBytes(24).toString('hex');
  steamLinkTokens.set(state, { userId: req.user.id, expiresAt: Date.now() + 5 * 60 * 1000 });
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': `${BASE_URL}/api/steam/callback?state=${state}`,
    'openid.realm': BASE_URL,
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
  });
  res.json({ url: `${STEAM_OPENID_URL}?${params.toString()}` });
});

// Step 2: Steam redirects back here after login
app.get('/api/steam/callback', async (req, res) => {
  const { state, ...openidParams } = req.query;

  // Consume the state token — single use, reject if missing/expired
  const pending = steamLinkTokens.get(state);
  steamLinkTokens.delete(state);
  if (!pending || Date.now() > pending.expiresAt) {
    return res.redirect(`${BASE_URL}/profile/edit?steam_error=session`);
  }
  const userId = pending.userId;

  // Before asking Steam, make sure this response was issued for *this* login: by Steam, back
  // to this exact callback + state, with those fields covered by the signature. Steam's
  // signature check alone only proves the response is genuine — a login made on another site
  // that uses Steam sign-in is genuine too, and could otherwise be replayed here to link
  // someone else's Steam account.
  const signedFields = typeof openidParams['openid.signed'] === 'string' ? openidParams['openid.signed'].split(',') : [];
  const responseIsForUs =
    Object.values(openidParams).every(v => typeof v === 'string') &&
    openidParams['openid.mode'] === 'id_res' &&
    openidParams['openid.op_endpoint'] === STEAM_OPENID_URL &&
    openidParams['openid.return_to'] === `${BASE_URL}/api/steam/callback?state=${state}` &&
    openidParams['openid.claimed_id'] === openidParams['openid.identity'] &&
    ['op_endpoint', 'return_to', 'claimed_id', 'identity', 'response_nonce'].every(f => signedFields.includes(f));
  if (!responseIsForUs) return res.redirect(`${BASE_URL}/profile/edit?steam_error=invalid`);

  // Verify the OpenID response with Steam
  try {
    const verifyParams = new URLSearchParams({ ...openidParams, 'openid.mode': 'check_authentication' });
    const verifyRes = await fetch(`${STEAM_OPENID_URL}?${verifyParams.toString()}`, { signal: AbortSignal.timeout(10000) });
    const verifyText = await verifyRes.text();
    if (!verifyText.includes('is_valid:true')) {
      return res.redirect(`${BASE_URL}/profile/edit?steam_error=invalid`);
    }

    // Extract SteamID from claimed_id (format: https://steamcommunity.com/openid/id/STEAMID64)
    const claimedId = openidParams['openid.claimed_id'] || '';
    const steamIdMatch = claimedId.match(/^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/);
    if (!steamIdMatch) return res.redirect(`${BASE_URL}/profile/edit?steam_error=invalid`);
    const steamId = steamIdMatch[1];

    // Get Steam profile info and level
    const STEAM_KEY = process.env.STEAM_API_KEY;
    let steamName = '', steamAvatar = '', steamLevel = 0;
    if (STEAM_KEY) {
      try {
        // Fetch player summary
        const data = await fetchJSON(`https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/?key=${STEAM_KEY}&steamids=${steamId}`);
        const player = data?.response?.players?.[0];
        if (player) { steamName = player.personaname; steamAvatar = player.avatarmedium; }

      } catch(e) {
        log.error('Steam player summary fetch failed', { error: e.message });
      }
    }
    // Level is looked up separately (with retries + a public-page fallback) so a failed
    // name lookup can't leave the account stuck at level 0
    const resolvedLevel = await fetchSteamLevel(steamId);
    if (resolvedLevel != null) steamLevel = resolvedLevel;
    else { log.warn('steam level unavailable at link time', { userId }); retrySteamLevelLater(userId, steamId); }

    // Save verified Steam ID and level
    await db.from('profiles').update({
      steam_id: steamId,
      steam_verified: true,
      steam_level: steamLevel
    }).eq('id', userId);

    // Redirect back to profile with success
    res.redirect(`${BASE_URL}/profile/edit?steam_success=1&steam_name=${encodeURIComponent(steamName)}`);
  } catch(e) {
    log.error('steam/callback failed', { error: e.message });
    res.redirect(`${BASE_URL}/profile/edit?steam_error=failed`);
  }
});

// Step 3: Unlink Steam
app.delete('/api/steam/unlink', requireUser, async (req, res) => {
  await db.from('profiles').update({ steam_id: '', steam_verified: false }).eq('id', req.user.id);
  res.json({ success: true });
});



// ── App settings ────────────────────────────────────────────────────────────
app.get('/api/admin/settings', requireAdmin, async (req, res) => {
  const { data } = await db.from('app_settings').select('key, value');
  const settings = {};
  (data || []).forEach(s => { settings[s.key] = s.value; });
  res.setHeader('Cache-Control', 'no-store');
  res.json(settings);
});

const ADMIN_SETTING_KEYS = ['allowRegistration', 'userLimit'];
app.post('/api/admin/settings', requireAdmin, async (req, res) => {
  const { key, value } = req.body;
  if (!key) return res.status(400).json({ error: 'key required' });
  if (!ADMIN_SETTING_KEYS.includes(key)) return res.status(400).json({ error: 'Unknown setting.' });
  const { data: existing, error: selError } = await db.from('app_settings').select('key').eq('key', key).single();
  if (selError && selError.code !== 'PGRST116') {
    return res.status(500).json({ error: 'Settings table not found. Run: CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);' });
  }
  if (existing) {
    const { error } = await db.from('app_settings').update({ value: String(value) }).eq('key', key);
    if (error) return res.status(500).json({ error: error.message });
  } else {
    const { error } = await db.from('app_settings').insert({ key, value: String(value) });
    if (error) return res.status(500).json({ error: error.message });
  }
  if (key === 'allowRegistration') _allowRegistrationCached = String(value) !== 'false';
  await appendModLog(req.username, 'update-setting', '-', `${key} = ${String(value)}`);
  res.json({ success: true });
});

// ── Documents ───────────────────────────────────────────────────────────────
// Private file vault (Finance → Documents): receipts, statements, contracts. Files live in the private
// Supabase Storage bucket "documents" under <user id>/<random id>; the documents table holds the metadata. Only
// the server touches either (service role); users get a short-lived signed link to open or download a file.
const DOCS_BUCKET = 'documents';
const DOC_MAX_BYTES = 10 * 1024 * 1024;        // per file
const DOC_QUOTA_BYTES = 100 * 1024 * 1024;     // per user
const DOC_MAX_COUNT = 500;                     // per user
// Accepted types, picked by the file's extension and then checked against its contents (an extension or a
// declared type alone can be faked). Never accepted: anything a browser could run (HTML, SVG, JS), executables,
// macro-enabled Office files and legacy .doc/.xls. Files are only ever visible to the person who uploaded them.
const OOXML = {
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'word/document.xml'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xl/workbook.xml'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'ppt/presentation.xml'],
};
// Plain text: no NUL or other binary control bytes (tab, newlines, form feed and escape are fine). Allows UTF-8
// as well as older single-byte encodings, so a Windows-saved .txt with å/ä/ö still passes.
const isPlainText = b => { for (const x of b) if (x < 0x09 || (x > 0x0d && x < 0x20 && x !== 0x1b)) return false; return true; };
// Office files are ZIP archives; the part names sit uncompressed in the archive, so they can be checked directly.
// Macros (vbaProject.bin / vbaData.xml) and ActiveX controls are refused even when the file is named .docx/.xlsx.
const isOoxml = (b, mainPart) => {
  if (!b.slice(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) return false;
  const names = b.toString('latin1');
  if (!names.includes('[Content_Types].xml') || !names.includes(mainPart)) return false;
  return !/vbaProject\.bin|vbaData\.xml|activeX/i.test(names);
};
const DOC_TYPES = {
  pdf:  { mime: 'application/pdf', check: b => b.slice(0, 5).toString('latin1') === '%PDF-' },
  png:  { mime: 'image/png',  check: b => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg:  { mime: 'image/jpeg', check: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  webp: { mime: 'image/webp', check: b => b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP' },
  txt:  { mime: 'text/plain', check: isPlainText },
  csv:  { mime: 'text/csv',   check: isPlainText },
  ...Object.fromEntries(Object.entries(OOXML).map(([ext, [mime, part]]) => [ext, { mime, check: b => isOoxml(b, part) }])),
};
DOC_TYPES.jpeg = DOC_TYPES.jpg;
// File extension to put back on downloads (names are stored without one)
const DOC_EXT = Object.fromEntries(Object.entries(DOC_TYPES).filter(([ext]) => ext !== 'jpeg').map(([ext, t]) => [t.mime, ext]));
const DOC_TYPES_ERROR = 'Allowed files: PDF, PNG, JPEG, WebP, TXT, CSV, Word (.docx), Excel (.xlsx) and PowerPoint (.pptx).';
const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v));
const cleanDocName = v => String(v || '').replace(/[\u0000-\u001f\u007f/\\]/g, '').trim().slice(0, 120);
// Columns the API returns. Text and CSV files can be edited in the viewer. Each save keeps the version before it
// (prev_storage_path / prev_size_bytes), and that copy counts towards the storage quota.
const DOC_COLS = 'id, name, mime, size_bytes, note, created_at, updated_at, prev_size_bytes, prev_storage_path';
const DOC_EDITABLE = new Set(['text/plain', 'text/csv']);
const formatDoc = d => ({
  id: d.id, name: d.name, mime: d.mime, size: d.size_bytes, note: d.note || '', createdAt: d.created_at,
  updatedAt: d.updated_at || null, prevSize: d.prev_storage_path ? (d.prev_size_bytes || 0) : 0, hasPrevious: !!d.prev_storage_path,
});
const docBytes = rows => (rows || []).reduce((n, r) => n + (r.size_bytes || 0) + (r.prev_size_bytes || 0), 0);
async function removeUserDocuments(userId) {
  try {
    const { data: rows } = await db.from('documents').select('storage_path, prev_storage_path').eq('user_id', userId);
    const paths = (rows || []).flatMap(r => [r.storage_path, r.prev_storage_path]).filter(Boolean);
    for (let i = 0; i < paths.length; i += 100) await db.storage.from(DOCS_BUCKET).remove(paths.slice(i, i + 100));
  } catch (e) { log.warn('document cleanup failed', { userId, error: e.message }); }
}

app.get('/api/documents', requireUser, async (req, res) => {
  const { data, error } = await db.from('documents')
    .select(DOC_COLS)
    .eq('user_id', req.user.id).order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: 'Could not load your documents.' });
  const docs = (data || []).map(formatDoc);
  res.json({ documents: docs, usedBytes: docs.reduce((n, d) => n + d.size + d.prevSize, 0), quotaBytes: DOC_QUOTA_BYTES, maxFileBytes: DOC_MAX_BYTES });
});

app.post('/api/documents', requireUser, userRateLimit(20, 60 * 1000, 'doc-upload'), largeJson, async (req, res) => {
  const { name, fileName, data: dataUrl, note } = req.body || {};
  if (typeof dataUrl !== 'string') return res.status(400).json({ error: 'Choose a file to upload.' });
  // The type comes from the file's extension (browsers report .csv and Office types inconsistently)
  const ext = String(fileName || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const type = ext && Object.hasOwn(DOC_TYPES, ext) ? DOC_TYPES[ext] : null;
  if (!type) return res.status(400).json({ error: DOC_TYPES_ERROR });
  const m = dataUrl.match(/^data:[^;,]*;base64,/i);
  if (!m) return res.status(400).json({ error: 'Choose a file to upload.' });
  const buf = Buffer.from(dataUrl.slice(m[0].length), 'base64');
  if (!buf.length) return res.status(400).json({ error: 'The file is empty.' });
  if (buf.length > DOC_MAX_BYTES) return res.status(400).json({ error: 'Files can be at most 10 MB.' });
  if (!type.check(buf)) return res.status(400).json({ error: OOXML[ext] ? "This file isn't a plain Office document, or it contains macros. Save it as a normal .docx/.xlsx/.pptx and try again." : "The file's contents don't match its type." });
  const mime = type.mime;
  const docName = cleanDocName(name);
  if (!docName) return res.status(400).json({ error: 'Give the document a name.' });
  if (note !== undefined && (typeof note !== 'string' || note.length > 500)) return res.status(400).json({ error: 'Notes can be at most 500 characters.' });

  const { data: existing, error: usageErr } = await db.from('documents').select('size_bytes, prev_size_bytes').eq('user_id', req.user.id);
  if (usageErr) return res.status(500).json({ error: 'Could not check your storage. Is the documents table set up?' });
  if ((existing || []).length >= DOC_MAX_COUNT) return res.status(400).json({ error: `You can keep up to ${DOC_MAX_COUNT} documents.` });
  const used = docBytes(existing);
  if (used + buf.length > DOC_QUOTA_BYTES) return res.status(400).json({ error: 'Not enough storage left (100 MB per account). Delete some documents first.' });

  const storagePath = `${req.user.id}/${crypto.randomUUID()}`;
  const { error: upErr } = await db.storage.from(DOCS_BUCKET).upload(storagePath, buf, { contentType: mime, upsert: false });
  if (upErr) { log.error('document upload failed', { error: upErr.message }); return res.status(500).json({ error: 'Could not store the file. Please try again.' }); }
  const { data: row, error: insErr } = await db.from('documents')
    .insert({ user_id: req.user.id, name: docName, mime, size_bytes: buf.length, storage_path: storagePath, note: (note || '').trim() })
    .select(DOC_COLS).single();
  if (insErr) {
    await db.storage.from(DOCS_BUCKET).remove([storagePath]).catch(() => {});
    return res.status(500).json({ error: 'Could not save the document. Please try again.' });
  }
  res.json({ document: formatDoc(row) });
});

// Short-lived link to open (or, with ?download=1, download) one of your own documents
app.get('/api/documents/:id/url', requireUser, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
  const { data: doc } = await db.from('documents').select('name, mime, storage_path').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  // Only PDFs, images and plain text open in the browser; everything else is always a download
  const viewable = doc.mime === 'application/pdf' || doc.mime === 'text/plain' || doc.mime.startsWith('image/');
  const ext = DOC_EXT[doc.mime];
  const opts = req.query.download === '1' || !viewable ? { download: ext ? `${doc.name}.${ext}` : doc.name } : undefined;
  const { data, error } = await db.storage.from(DOCS_BUCKET).createSignedUrl(doc.storage_path, 60, opts);
  if (error || !data?.signedUrl) return res.status(500).json({ error: 'Could not open the document.' });
  res.json({ url: data.signedUrl });
});

app.patch('/api/documents/:id', requireUser, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
  const { name, note } = req.body || {};
  const update = {};
  if (name !== undefined) { const n = cleanDocName(name); if (!n) return res.status(400).json({ error: 'Give the document a name.' }); update.name = n; }
  if (note !== undefined) { if (typeof note !== 'string' || note.length > 500) return res.status(400).json({ error: 'Notes can be at most 500 characters.' }); update.note = note.trim(); }
  if (!Object.keys(update).length) return res.status(400).json({ error: 'Nothing to change.' });
  const { data, error } = await db.from('documents').update(update).eq('id', req.params.id).eq('user_id', req.user.id)
    .select(DOC_COLS).maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not save the changes.' });
  if (!data) return res.status(404).json({ error: 'Document not found.' });
  res.json({ document: formatDoc(data) });
});

// Save edited contents of a text or CSV document. The new text goes to a fresh storage object; the version
// before it is kept as the previous version (replacing the older one), so a bad save can be undone.
app.put('/api/documents/:id/content', requireUser, userRateLimit(30, 60 * 1000, 'doc-edit'), largeJson, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
  const { text } = req.body || {};
  if (typeof text !== 'string') return res.status(400).json({ error: 'Nothing to save.' });
  const { data: doc } = await db.from('documents').select('id, mime, size_bytes, storage_path, prev_storage_path, prev_size_bytes')
    .eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  if (!DOC_EDITABLE.has(doc.mime)) return res.status(400).json({ error: 'Only text and CSV documents can be edited.' });
  // Saved as UTF-8; CSV gets a byte-order mark so Excel reads å/ä/ö correctly
  const body = doc.mime === 'text/csv' && !text.startsWith('\uFEFF') ? `\uFEFF${text}` : text;
  const buf = Buffer.from(body, 'utf8');
  if (buf.length > DOC_MAX_BYTES) return res.status(400).json({ error: 'Files can be at most 10 MB.' });
  if (!isPlainText(buf)) return res.status(400).json({ error: "The text contains control characters that can't be saved." });

  // Quota after the save: the current version becomes the previous one, the older previous one is dropped
  const { data: all, error: usageErr } = await db.from('documents').select('size_bytes, prev_size_bytes').eq('user_id', req.user.id);
  if (usageErr) return res.status(500).json({ error: 'Could not check your storage.' });
  if (docBytes(all) - (doc.prev_storage_path ? doc.prev_size_bytes || 0 : 0) + buf.length > DOC_QUOTA_BYTES) {
    return res.status(400).json({ error: 'Not enough storage left (100 MB per account). Delete some documents first.' });
  }

  const newPath = `${req.user.id}/${crypto.randomUUID()}`;
  const { error: upErr } = await db.storage.from(DOCS_BUCKET).upload(newPath, buf, { contentType: doc.mime, upsert: false });
  if (upErr) { log.error('document save failed', { error: upErr.message }); return res.status(500).json({ error: 'Could not save the file. Please try again.' }); }
  // Only applies if nobody saved in between (storage_path unchanged), so two quick saves can't lose a version
  const { data: row, error: updErr } = await db.from('documents')
    .update({ storage_path: newPath, size_bytes: buf.length, prev_storage_path: doc.storage_path, prev_size_bytes: doc.size_bytes, updated_at: new Date().toISOString() })
    .eq('id', doc.id).eq('user_id', req.user.id).eq('storage_path', doc.storage_path)
    .select(DOC_COLS).maybeSingle();
  if (updErr || !row) {
    await db.storage.from(DOCS_BUCKET).remove([newPath]).catch(() => {});
    return res.status(updErr ? 500 : 409).json({ error: updErr ? 'Could not save the file. Please try again.' : 'The document changed while you were editing. Reopen it and try again.' });
  }
  if (doc.prev_storage_path) {
    const { error: rmErr } = await db.storage.from(DOCS_BUCKET).remove([doc.prev_storage_path]);
    if (rmErr) log.warn('old document version not removed', { path: doc.prev_storage_path, error: rmErr.message });
  }
  res.json({ document: formatDoc(row) });
});

// Swap the current and previous versions (so restoring twice switches back)
app.post('/api/documents/:id/restore', requireUser, userRateLimit(30, 60 * 1000, 'doc-edit'), async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
  const { data: doc } = await db.from('documents').select('id, size_bytes, storage_path, prev_storage_path, prev_size_bytes')
    .eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  if (!doc.prev_storage_path) return res.status(400).json({ error: 'There is no previous version.' });
  const { data: row, error } = await db.from('documents')
    .update({ storage_path: doc.prev_storage_path, size_bytes: doc.prev_size_bytes, prev_storage_path: doc.storage_path, prev_size_bytes: doc.size_bytes, updated_at: new Date().toISOString() })
    .eq('id', doc.id).eq('user_id', req.user.id).eq('storage_path', doc.storage_path)
    .select(DOC_COLS).maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not restore the previous version.' });
  if (!row) return res.status(409).json({ error: 'The document changed in the meantime. Reopen it and try again.' });
  res.json({ document: formatDoc(row) });
});

app.delete('/api/documents/:id', requireUser, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Document not found.' });
  const { data: doc } = await db.from('documents').select('id, storage_path, prev_storage_path').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  const { error: rmErr } = await db.storage.from(DOCS_BUCKET).remove([doc.storage_path, doc.prev_storage_path].filter(Boolean));
  if (rmErr) return res.status(500).json({ error: 'Could not delete the file. Please try again.' });
  await db.from('documents').delete().eq('id', doc.id);
  res.json({ success: true });
});

// ── Capital ─────────────────────────────────────────────────────────────────
// Finance → Capital: a private net-worth tracker. You list your accounts (bank, savings, investments, pension,
// crypto, property, loans) and once a month type in each balance. Four tables, all reachable only through the
// server (RLS on, no policies) and never through the admin database browser:
//   capital_groups    named groups of accounts (e.g. all accounts at one broker), for a separate overview of each
//   capital_accounts  one row per account, in its own currency, optionally in a group (deleting the group keeps the
//                     account, ungrouped); closed_month stops it counting from that month
//   capital_balances  one balance per account per month (month = first day of the month); a month without a row
//                     carries the previous balance forward
//   capital_settings  the currency totals are shown in
// Totals are converted with the ECB reference rate at the end of each month (Frankfurter, free, no key).
const CAP_KINDS = new Set(['cash', 'savings', 'investment', 'pension', 'crypto', 'property', 'other', 'loan', 'debt']);
const CAP_CURRENCIES = new Set(['AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EUR', 'GBP', 'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'ISK',
  'JPY', 'KRW', 'MXN', 'MYR', 'NOK', 'NZD', 'PHP', 'PLN', 'RON', 'SEK', 'SGD', 'THB', 'TRY', 'USD', 'ZAR']);
const CAP_DEFAULT_CURRENCY = 'SEK';
const CAP_MAX_ACCOUNTS = 100;
const CAP_MAX_GROUPS = 50;
const CAP_MAX_AMOUNT = 1e13;
const CAP_FIRST_MONTH = '2000-01';
const capMonthNow = () => new Date().toISOString().slice(0, 7);
const isCapMonth = v => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) && v >= CAP_FIRST_MONTH && v <= capMonthNow();
const cleanCapText = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
const capAmount = v => {
  const n = typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && Math.abs(n) < CAP_MAX_AMOUNT ? Math.round(n * 100) / 100 : null;
};
const formatCapAccount = a => ({
  id: a.id, name: a.name, kind: a.kind, currency: a.currency, note: a.note || '',
  closedMonth: a.closed_month ? String(a.closed_month).slice(0, 7) : null, createdAt: a.created_at, groupId: a.group_id || null,
});
const CAP_ACCOUNT_COLS = 'id, name, kind, currency, note, closed_month, created_at, group_id';
const formatCapGroup = g => ({ id: g.id, name: g.name, createdAt: g.created_at });
// A group id from a request: null (no group), or the id of one of this user's groups. Returns undefined if it's
// neither, so the caller can refuse it.
async function capGroupId(uid, v) {
  if (v === null || v === '') return null;
  if (!isUuid(v)) return undefined;
  const { data } = await db.from('capital_groups').select('id').eq('id', v).eq('user_id', uid).maybeSingle();
  return data ? data.id : undefined;
}
const capSetupError = res => res.status(500).json({ error: 'Could not load Asset management. Are the capital tables set up?' });

// Month-end exchange rates per EUR: { 'YYYY-MM': { SEK: 11.1, USD: 1.09, ... } }. A finished month never changes, so
// it's kept for good; the current month is refreshed every 6 hours. One request covers every missing month.
const capFx = new Map();
let capFxInflight = null;
const CAP_FX_TTL = 6 * 60 * 60 * 1000;
function capMonthsBetween(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}
async function capRates(fromMonth) {
  const now = capMonthNow();
  const months = capMonthsBetween(fromMonth, now);
  const fresh = k => { const e = capFx.get(k); return e && (k < now || Date.now() - e.at < CAP_FX_TTL); };
  const missing = months.filter(k => !fresh(k));
  if (missing.length) {
    if (!capFxInflight) {
      // Start a week early, so a month that begins on a weekend still has a rate from just before it
      const start = new Date(`${missing[0]}-01T00:00:00Z`);
      start.setUTCDate(start.getUTCDate() - 7);
      capFxInflight = (async () => {
        const r = await fetch(`https://api.frankfurter.dev/v1/${start.toISOString().slice(0, 10)}..?base=EUR`, { signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error(`Frankfurter HTTP ${r.status}`);
        const { rates } = await r.json();
        // The last published day of each month is that month's rate
        const byMonth = {};
        for (const day of Object.keys(rates || {}).sort()) byMonth[day.slice(0, 7)] = { EUR: 1, ...rates[day] };
        let last = null;
        for (const k of capMonthsBetween(missing[0], now)) {
          if (byMonth[k]) last = byMonth[k];
          if (last) capFx.set(k, { rates: last, at: Date.now() });
        }
      })().finally(() => { capFxInflight = null; });
    }
    await capFxInflight;
  }
  return Object.fromEntries(months.filter(k => capFx.has(k)).map(k => [k, capFx.get(k).rates]));
}

app.get('/api/capital', requireUser, async (req, res) => {
  const uid = req.user.id;
  const [acc, bal, set, grp] = await Promise.all([
    db.from('capital_accounts').select(CAP_ACCOUNT_COLS).eq('user_id', uid).order('created_at'),
    db.from('capital_balances').select('account_id, month, amount, updated_at').eq('user_id', uid).order('month'),
    db.from('capital_settings').select('display_currency').eq('user_id', uid).maybeSingle(),
    db.from('capital_groups').select('id, name, created_at').eq('user_id', uid).order('created_at'),
  ]);
  if (acc.error || bal.error || set.error || grp.error) return capSetupError(res);
  const balances = (bal.data || []).map(b => ({ accountId: b.account_id, month: String(b.month).slice(0, 7), amount: Number(b.amount) }));
  const displayCurrency = set.data?.display_currency || CAP_DEFAULT_CURRENCY;
  let rates = {}, ratesError = null;
  const first = balances[0]?.month;
  const needsFx = (acc.data || []).some(a => a.currency !== displayCurrency);
  if (first && needsFx) {
    try { rates = await capRates(first); } catch (e) {
      log.warn('capital fx failed', { error: e.message });
      ratesError = 'Exchange rates are unavailable right now, so accounts in other currencies are left out of the totals.';
    }
  }
  const lastCheckIn = (bal.data || []).reduce((m, b) => (b.updated_at > m ? b.updated_at : m), '') || null;
  res.json({ accounts: (acc.data || []).map(formatCapAccount), groups: (grp.data || []).map(formatCapGroup), balances, displayCurrency, rates, ratesError, lastCheckIn, currencies: [...CAP_CURRENCIES] });
});

app.put('/api/capital/settings', requireUser, userRateLimit(30, 60 * 1000, 'capital'), async (req, res) => {
  const cur = String(req.body?.displayCurrency || '').toUpperCase();
  if (!CAP_CURRENCIES.has(cur)) return res.status(400).json({ error: 'Pick a supported currency.' });
  const { error } = await db.from('capital_settings').upsert({ user_id: req.user.id, display_currency: cur, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) return capSetupError(res);
  res.json({ displayCurrency: cur });
});

app.post('/api/capital/accounts', requireUser, userRateLimit(60, 60 * 1000, 'capital'), async (req, res) => {
  const { name, kind, currency, note, groupId } = req.body || {};
  const n = cleanCapText(name, 80), cur = String(currency || '').toUpperCase();
  if (!n) return res.status(400).json({ error: 'Give the account a name.' });
  if (!CAP_KINDS.has(kind)) return res.status(400).json({ error: 'Pick an account type.' });
  if (!CAP_CURRENCIES.has(cur)) return res.status(400).json({ error: 'Pick a supported currency.' });
  const group = await capGroupId(req.user.id, groupId ?? null);
  if (group === undefined) return res.status(400).json({ error: 'That group no longer exists.' });
  const { count, error: cErr } = await db.from('capital_accounts').select('id', { count: 'exact', head: true }).eq('user_id', req.user.id);
  if (cErr) return capSetupError(res);
  if (count >= CAP_MAX_ACCOUNTS) return res.status(400).json({ error: `You can have up to ${CAP_MAX_ACCOUNTS} accounts.` });
  const { data, error } = await db.from('capital_accounts')
    .insert({ user_id: req.user.id, name: n, kind, currency: cur, note: cleanCapText(note, 200), group_id: group })
    .select(CAP_ACCOUNT_COLS).single();
  if (error) return res.status(500).json({ error: 'Could not add the account. Please try again.' });
  res.json({ account: formatCapAccount(data) });
});

// Rename, retype, add a note, or close/reopen (closedMonth: 'YYYY-MM' or null). The currency can only change while
// the account has no balances, since changing it would silently reinterpret every amount already entered.
app.patch('/api/capital/accounts/:id', requireUser, userRateLimit(60, 60 * 1000, 'capital'), async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Account not found.' });
  const { data: acc } = await db.from('capital_accounts').select('id, currency').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
  if (!acc) return res.status(404).json({ error: 'Account not found.' });
  const b = req.body || {}, update = {};
  if (b.name !== undefined) { update.name = cleanCapText(b.name, 80); if (!update.name) return res.status(400).json({ error: 'Give the account a name.' }); }
  if (b.kind !== undefined) { if (!CAP_KINDS.has(b.kind)) return res.status(400).json({ error: 'Pick an account type.' }); update.kind = b.kind; }
  if (b.note !== undefined) update.note = cleanCapText(b.note, 200);
  if (b.groupId !== undefined) {
    const group = await capGroupId(req.user.id, b.groupId);
    if (group === undefined) return res.status(400).json({ error: 'That group no longer exists.' });
    update.group_id = group;
  }
  if (b.closedMonth !== undefined) {
    if (b.closedMonth !== null && !isCapMonth(b.closedMonth)) return res.status(400).json({ error: 'Pick a month that has started.' });
    update.closed_month = b.closedMonth ? `${b.closedMonth}-01` : null;
  }
  if (b.currency !== undefined) {
    const cur = String(b.currency).toUpperCase();
    if (!CAP_CURRENCIES.has(cur)) return res.status(400).json({ error: 'Pick a supported currency.' });
    if (cur !== acc.currency) {
      const { count } = await db.from('capital_balances').select('month', { count: 'exact', head: true }).eq('account_id', acc.id);
      if (count) return res.status(400).json({ error: "The currency can't change once balances are entered. Close this account and add a new one instead." });
      update.currency = cur;
    }
  }
  if (!Object.keys(update).length) return res.status(400).json({ error: 'Nothing to change.' });
  const { data, error } = await db.from('capital_accounts').update(update).eq('id', acc.id).eq('user_id', req.user.id).select(CAP_ACCOUNT_COLS).single();
  if (error) return res.status(500).json({ error: 'Could not save the account. Please try again.' });
  res.json({ account: formatCapAccount(data) });
});

app.delete('/api/capital/accounts/:id', requireUser, userRateLimit(60, 60 * 1000, 'capital'), async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Account not found.' });
  const { data, error } = await db.from('capital_accounts').delete().eq('id', req.params.id).eq('user_id', req.user.id).select('id');
  if (error) return res.status(500).json({ error: 'Could not delete the account. Please try again.' });
  if (!data?.length) return res.status(404).json({ error: 'Account not found.' });
  res.json({ success: true });   // its balances go with it (on delete cascade)
});

// Groups: create, rename, delete. Names are unique per person (ignoring case). Deleting a group leaves its accounts
// and their history as they are, just without a group (on delete set null).
const capGroupName = async (uid, name, exceptId = null) => {
  const n = cleanCapText(name, 60);
  if (!n) return { error: 'Give the group a name.' };
  const { data, error } = await db.from('capital_groups').select('id, name').eq('user_id', uid);
  if (error) return { error: 'setup' };
  if ((data || []).some(g => g.id !== exceptId && g.name.toLowerCase() === n.toLowerCase())) return { error: 'You already have a group with that name.' };
  return { name: n, count: (data || []).length };
};
app.post('/api/capital/groups', requireUser, userRateLimit(60, 60 * 1000, 'capital'), async (req, res) => {
  const r = await capGroupName(req.user.id, req.body?.name);
  if (r.error === 'setup') return capSetupError(res);
  if (r.error) return res.status(400).json({ error: r.error });
  if (r.count >= CAP_MAX_GROUPS) return res.status(400).json({ error: `You can have up to ${CAP_MAX_GROUPS} groups.` });
  const { data, error } = await db.from('capital_groups').insert({ user_id: req.user.id, name: r.name }).select('id, name, created_at').single();
  if (error) return res.status(500).json({ error: 'Could not create the group. Please try again.' });
  res.json({ group: formatCapGroup(data) });
});
app.patch('/api/capital/groups/:id', requireUser, userRateLimit(60, 60 * 1000, 'capital'), async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Group not found.' });
  const r = await capGroupName(req.user.id, req.body?.name, req.params.id);
  if (r.error === 'setup') return capSetupError(res);
  if (r.error) return res.status(400).json({ error: r.error });
  const { data, error } = await db.from('capital_groups').update({ name: r.name }).eq('id', req.params.id).eq('user_id', req.user.id).select('id, name, created_at');
  if (error) return res.status(500).json({ error: 'Could not rename the group. Please try again.' });
  if (!data?.length) return res.status(404).json({ error: 'Group not found.' });
  res.json({ group: formatCapGroup(data[0]) });
});
app.delete('/api/capital/groups/:id', requireUser, userRateLimit(60, 60 * 1000, 'capital'), async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Group not found.' });
  const { data, error } = await db.from('capital_groups').delete().eq('id', req.params.id).eq('user_id', req.user.id).select('id');
  if (error) return res.status(500).json({ error: 'Could not delete the group. Please try again.' });
  if (!data?.length) return res.status(404).json({ error: 'Group not found.' });
  res.json({ success: true });
});

// Monthly check-in: { month: 'YYYY-MM', entries: [{ accountId, amount }] }. A number sets that month's balance;
// null removes it, so the month falls back to the balance before it.
app.put('/api/capital/balances', requireUser, userRateLimit(30, 60 * 1000, 'capital'), async (req, res) => {
  const { month, entries } = req.body || {};
  if (!isCapMonth(month)) return res.status(400).json({ error: "Pick a month that has started (from 2000 on)." });
  if (!Array.isArray(entries) || !entries.length || entries.length > CAP_MAX_ACCOUNTS) return res.status(400).json({ error: 'Nothing to save.' });
  const ids = entries.map(e => e?.accountId);
  if (!ids.every(isUuid) || new Set(ids).size !== ids.length) return res.status(400).json({ error: 'Unknown account.' });
  const { data: own, error: oErr } = await db.from('capital_accounts').select('id').eq('user_id', req.user.id).in('id', ids);
  if (oErr) return capSetupError(res);
  if ((own || []).length !== ids.length) return res.status(400).json({ error: 'Unknown account.' });
  const set = [], clear = [];
  for (const e of entries) {
    if (e.amount === null) { clear.push(e.accountId); continue; }
    const amount = capAmount(e.amount);
    if (amount === null) return res.status(400).json({ error: 'Balances must be numbers.' });
    set.push({ account_id: e.accountId, user_id: req.user.id, month: `${month}-01`, amount, updated_at: new Date().toISOString() });
  }
  if (set.length) {
    const { error } = await db.from('capital_balances').upsert(set, { onConflict: 'account_id,month' });
    if (error) return res.status(500).json({ error: 'Could not save the balances. Please try again.' });
  }
  if (clear.length) {
    const { error } = await db.from('capital_balances').delete().eq('user_id', req.user.id).eq('month', `${month}-01`).in('account_id', clear);
    if (error) return res.status(500).json({ error: 'Could not save the balances. Please try again.' });
  }
  res.json({ success: true });
});

// ── Check-in reminders ──────────────────────────────────────────────────────
// An opt-in email on the 25th of each month (from 09:00 Swedish time), about a week before the month ends,
// reminding people to update their balances in Asset management. Off by default; switched on or off under
// Settings, or with the one-click link in each email. Needs a verified email address.
// Stored in capital_settings: reminder_enabled, and reminder_sent_month ('YYYY-MM') so nobody gets more than one
// per month. A month where every open account already has a balance is skipped.
// If the server is down on the 25th, the reminder goes out on the next run that month instead.
const REMINDER_DAY = 25, REMINDER_HOUR = 9, REMINDER_TZ = 'Europe/Stockholm';
const reminderSecret = process.env.REMINDER_SECRET || process.env.SUPABASE_SERVICE_KEY || '';
const reminderSig = uid => crypto.createHmac('sha256', reminderSecret).update(`checkin-reminder:${uid}`).digest('hex').slice(0, 32);
const reminderUnsubUrl = uid => `${APP_URL}/api/capital/reminders/unsubscribe?u=${uid}&t=${reminderSig(uid)}`;
// Today's date and hour in Sweden, whatever timezone the server runs in
function swedishNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: REMINDER_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map(p => [p.type, p.value]));
  return { month: `${parts.year}-${parts.month}`, day: Number(parts.day), hour: Number(parts.hour) };
}

app.get('/api/capital/reminders', requireUser, async (req, res) => {
  const [{ data: set, error }, { data: me }] = await Promise.all([
    db.from('capital_settings').select('reminder_enabled').eq('user_id', req.user.id).maybeSingle(),
    db.from('profiles').select('email, email_verified').eq('id', req.user.id).maybeSingle(),
  ]);
  if (error) return res.status(500).json({ error: 'Could not load your reminder setting. Are the reminder columns set up?' });
  res.json({ enabled: !!set?.reminder_enabled, email: me?.email || null, emailVerified: !!me?.email_verified, day: REMINDER_DAY });
});

app.put('/api/capital/reminders', requireUser, userRateLimit(20, 60 * 1000, 'capital'), async (req, res) => {
  const enabled = req.body?.enabled;
  if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false.' });
  if (enabled) {
    const { data: me } = await db.from('profiles').select('email, email_verified').eq('id', req.user.id).maybeSingle();
    if (!me?.email || !me.email_verified) return res.status(400).json({ error: 'Add and verify an email address first.' });
  }
  const { error } = await db.from('capital_settings').upsert({ user_id: req.user.id, reminder_enabled: enabled, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) return res.status(500).json({ error: 'Could not save your reminder setting. Please try again.' });
  res.json({ enabled });
});

// One-click unsubscribe from the link in the email (GET, opened in a browser) and from mail apps' own unsubscribe
// button (POST, RFC 8058). The signed link works without signing in.
async function reminderUnsubscribe(req, res) {
  const uid = String(req.query.u || ''), sig = String(req.query.t || '');
  const valid = isUuid(uid) && sig.length === 32 && reminderSecret &&
    crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(reminderSig(uid)));
  if (valid) await db.from('capital_settings').update({ reminder_enabled: false, updated_at: new Date().toISOString() }).eq('user_id', uid);
  if (req.method === 'POST') return res.status(valid ? 200 : 400).end();
  const msg = req.query.preview ? 'This is a preview link, so nothing was changed.'
    : valid ? "Monthly check-in reminders are now off. You can turn them back on under Settings on Verumen."
    : 'This link is not valid. You can turn reminders off under Settings on Verumen.';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Reminders</title></head>
<body style="margin:0;background:#09090b;color:#e4e4e7;font-family:${EMAIL_SANS}">
<div style="max-width:440px;margin:80px auto;padding:28px;background:#111113;border:1px solid #27272a;border-radius:12px">
<p style="margin:0 0 6px;font-family:${EMAIL_MONO};font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#71717a">Verumen</p>
<p style="margin:0 0 18px;font-size:15px;line-height:1.6">${escHtml(msg)}</p>
<a href="${APP_URL}/settings" style="font-family:${EMAIL_MONO};font-size:12px;color:#6ee7b7;text-decoration:none">Go to Settings &rarr;</a>
</div></body></html>`);
}
app.get('/api/capital/reminders/unsubscribe', publicRateLimit, reminderUnsubscribe);
app.post('/api/capital/reminders/unsubscribe', publicRateLimit, reminderUnsubscribe);

// This month's tally for the admin panel, kept in app_settings as JSON: { month, sent, skipped, failed, lastRunAt }.
// A new month starts from zero.
const REMINDER_STATS_KEY = 'checkinReminderStats';
async function readReminderStats() {
  const { data } = await db.from('app_settings').select('value').eq('key', REMINDER_STATS_KEY).maybeSingle();
  try { return data?.value ? JSON.parse(data.value) : null; } catch { return null; }
}
async function recordReminderRun(month, add) {
  try {
    const prev = await readReminderStats();
    const base = prev?.month === month ? prev : { month, sent: 0, skipped: 0, failed: 0 };
    const next = { month, sent: base.sent + add.sent, skipped: base.skipped + add.skipped, failed: (base.failed || 0) + add.failed, lastRunAt: new Date().toISOString() };
    await db.from('app_settings').upsert({ key: REMINDER_STATS_KEY, value: JSON.stringify(next) }, { onConflict: 'key' });
  } catch (e) { log.warn('could not record reminder stats', { error: e.message }); }
}
// The next 25th at 09:00 Swedish time that hasn't passed yet, as 'YYYY-MM-DD'
function nextReminderDate() {
  const { month, day, hour } = swedishNow();
  if (day < REMINDER_DAY || (day === REMINDER_DAY && hour < REMINDER_HOUR)) return `${month}-${REMINDER_DAY}`;
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-${REMINDER_DAY}` : `${y}-${String(m + 1).padStart(2, '0')}-${REMINDER_DAY}`;
}

// Admin overview: how many people have reminders on, what this month's runs did, and when the next one goes out
app.get('/api/admin/reminders', requireAdmin, async (req, res) => {
  const { data: on, error } = await db.from('capital_settings').select('user_id, reminder_sent_month').eq('reminder_enabled', true);
  if (error) return res.status(500).json({ error: 'Reminder columns are missing. Run the reminder SQL in Supabase.' });
  const ids = (on || []).map(r => r.user_id);
  const { data: profiles } = ids.length ? await db.from('profiles').select('id, email, email_verified').in('id', ids) : { data: [] };
  const noEmail = ids.length - (profiles || []).filter(p => p.email && p.email_verified).length;
  const { month, day, hour } = swedishNow();
  const stats = await readReminderStats();
  const started = day > REMINDER_DAY || (day === REMINDER_DAY && hour >= REMINDER_HOUR);
  res.json({
    enabled: ids.length, noEmail,
    month, thisMonth: stats?.month === month ? stats : { month, sent: 0, skipped: 0, failed: 0 },
    lastRunAt: stats?.lastRunAt || null,
    // People with reminders on that this month's run hasn't handled yet (only meaningful once the 25th has passed)
    waiting: started ? (on || []).filter(r => r.reminder_sent_month !== month).length : null,
    nextSend: nextReminderDate(), sendHour: REMINDER_HOUR, timeZone: REMINDER_TZ,
    emailConfigured: !!resend,
  });
});

async function runCheckinReminders() {
  if (!resend) return;
  const { month, day, hour } = swedishNow();
  if (day < REMINDER_DAY || (day === REMINDER_DAY && hour < REMINDER_HOUR)) return;
  try {
    const { data: due, error } = await db.from('capital_settings').select('user_id, reminder_sent_month')
      .eq('reminder_enabled', true).or(`reminder_sent_month.is.null,reminder_sent_month.neq.${month}`);
    if (error) { log.warn('checkin reminders: could not load settings', { error: error.message }); return; }
    if (!due?.length) return;
    const monthLabel = new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    let sent = 0, skipped = 0, failed = 0;
    for (const row of due) {
      const uid = row.user_id;
      // Claim this month first, so a second run (or a second server) can't send it again
      const { data: claimed } = await db.from('capital_settings').update({ reminder_sent_month: month })
        .eq('user_id', uid).eq('reminder_enabled', true).or(`reminder_sent_month.is.null,reminder_sent_month.neq.${month}`).select('user_id');
      if (!claimed?.length) continue;
      const [{ data: me }, { data: accounts }] = await Promise.all([
        db.from('profiles').select('username, email, email_verified').eq('id', uid).maybeSingle(),
        db.from('capital_accounts').select('id, closed_month').eq('user_id', uid),
      ]);
      const open = (accounts || []).filter(a => !a.closed_month || String(a.closed_month).slice(0, 7) > month);
      if (!me?.email || !me.email_verified || !open.length) { skipped++; continue; }
      const { data: bal } = await db.from('capital_balances').select('account_id').eq('user_id', uid).eq('month', `${month}-01`);
      const updated = new Set((bal || []).map(b => b.account_id));
      const pending = open.filter(a => !updated.has(a.id)).length;
      if (!pending) { skipped++; continue; }   // everything is already up to date this month
      const unsubscribeUrl = reminderUnsubUrl(uid);
      try {
        const { error: sendErr } = await resend.emails.send({
          from: 'Verumen <noreply@verumen.com>',
          to: me.email,
          ...renderEmail('checkin-reminder', { username: me.username, url: `${APP_URL}/finance/assets?checkin=1`, month: monthLabel, pending, total: open.length, unsubscribeUrl }),
          headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        });
        if (sendErr) throw new Error(sendErr.message || 'send failed');   // the SDK reports errors instead of throwing
        sent++;
      } catch (e) {
        // Give the month back so the next run tries again
        await db.from('capital_settings').update({ reminder_sent_month: row.reminder_sent_month || null }).eq('user_id', uid);
        log.error('checkin reminder failed', { error: e.message });
        failed++;
      }
      await new Promise(r => setTimeout(r, 600));   // stay under Resend's rate limit
    }
    if (sent || skipped || failed) {
      log.info('checkin reminders run', { month, sent, skipped, failed });
      await recordReminderRun(month, { sent, skipped, failed });
    }
  } catch (e) {
    log.error('checkin reminders failed', { error: e.message });
  }
}
setTimeout(runCheckinReminders, 3 * 60 * 1000).unref();
setInterval(runCheckinReminders, 60 * 60 * 1000).unref();

// ── Developer routes ───────────────────────────────────────────────────────────
async function requireDeveloper(req, res, next) {
  await requireUser(req, res, () => {
    if (req.role !== 'developer') return res.status(403).json({ error: 'Developer access required' });
    next();
  });
}

app.get('/api/dev/lockdown', requireDeveloper, (req, res) => {
  res.json(_lockdown);
});

// Lock or unlock the site. Always needs the developer's password again, so a hijacked session alone can't do it.
app.post('/api/dev/lockdown', requireDeveloper, async (req, res) => {
  const { locked, password, message } = req.body || {};
  if (typeof locked !== 'boolean') return res.status(400).json({ error: 'locked must be true or false.' });
  if (!password) return res.status(400).json({ error: 'Password required.' });
  // Wrong passwords are limited per account (5 per 15 minutes), so a hijacked developer session can't be
  // used to guess the password here
  const pwKey = `dev-lockdown-pw:${req.user.id}`;
  if (isLimited(pwKey, 5)) return res.status(429).json({ error: 'Too many incorrect passwords. Please wait 15 minutes and try again.' });
  const { error: pwErr } = await supabase.auth.signInWithPassword({ email: `${req.username.toLowerCase()}@statera.local`, password });
  if (pwErr) {
    hitLimit(pwKey, 5, 15 * 60 * 1000);
    return res.status(401).json({ error: 'Incorrect password.' });
  }
  rateLimitMap.delete(pwKey);
  const row = locked
    ? { id: 1, shutdown: true, message: String(message || '').trim().slice(0, 300), locked_at: new Date().toISOString(), locked_by: req.username, updated_at: new Date().toISOString() }
    : { id: 1, shutdown: false, message: '', locked_at: null, locked_by: null, updated_at: new Date().toISOString() };
  const { error } = await db.from('site_shutdown').upsert(row, { onConflict: 'id' });
  if (error) return res.status(500).json({ error: `Could not save the lock: ${error.message}` });
  const next = lockdownFromRow(row);
  _lockdown = next;
  log.warn(locked ? 'site locked' : 'site unlocked', { by: req.username });
  await appendModLog(req.username, locked ? 'site-lock' : 'site-unlock', '-', next.message || '');
  res.json(_lockdown);
});

// ── Catch-all ────────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  const fs = require('fs');
  const indexPath = FRONTEND_DIST ? require('path').join(FRONTEND_DIST,'index.html') : require('path').join(__dirname,'frontend','dist','index.html');
  if (!fs.existsSync(indexPath)) return next();
  const html = fs.readFileSync(indexPath, 'utf8');
  const injected = html.replace('<head>', `<head><script>window.__VERUMEN_CONFIG=${JSON.stringify({ allowRegistration: _allowRegistrationCached })}</script>`);
  res.setHeader('Content-Type', 'text/html');
  res.send(injected);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Statera server running on http://localhost:${PORT}`));