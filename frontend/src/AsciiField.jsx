import { useEffect, useRef } from 'react';

// An ASCII-art background: a grid of monospace characters whose density follows a slowly flowing noise field
// (dense characters where the field is high, blank where it's low). Text near the cursor gets a little brighter.
// Pure canvas, no dependencies. With prefers-reduced-motion it draws one still frame.

const RAMP = ' .:-;+*x%#@';        // light → dense
const CELL_W = 9, CELL_H = 15;      // px per character cell
const FONT = '12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const FPS = 120;                     // ASCII reads fine at a low frame rate
const SPEED = 0.00006;              // how fast the field flows
const SCALE = 0.045;                // spatial frequency of the noise, per cell

// ── 3D value noise with two octaves ─────────────────────────────────────────
const perm = new Uint8Array(512);
{
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
const fade = t => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const h = (x, y, z) => perm[perm[perm[x & 255] + (y & 255)] + (z & 255)] / 255;
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = fade(xf), v = fade(yf), w = fade(zf);
  return lerp(
    lerp(lerp(h(xi, yi, zi), h(xi + 1, yi, zi), u), lerp(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    lerp(lerp(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), lerp(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}
const field = (x, y, t) => noise3(x, y, t) * 0.65 + noise3(x * 2.1 + 17, y * 2.1 + 31, t * 1.6) * 0.35;

// Options (defaults = the login backdrop): fps caps the frame rate, intensity scales the characters' brightness,
// reactive turns the cursor lift on/off.
export default function AsciiField({ fps = FPS, intensity = 1, reactive = true }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    // No 2D canvas (very old browser, blocked canvas, GPU failure): draw nothing, so the page's own
    // background (#0e0e10 in the app) shows instead of the error crashing the page
    if (!ctx) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let W = 0, H = 0, cols = 0, rows = 0, raf = 0, lastDraw = -1e9;
    // Cursor reveal: a gentle lift around the pointer. It fades out while the pointer is over the login card
    // (any element marked data-ascii-quiet), so the field stays calm where the user is typing.
    const CURSOR_RADIUS = 220;     // px
    const CURSOR_STRENGTH = 0.3;   // how much the field rises under the cursor (originally 0.35; 0.2 was too faint to notice)
    const mouse = { x: -1e4, y: -1e4, k: 0, kt: 0 }; // k eases toward kt: 1 = full effect, 0 = none

    // Characters are bucketed by ramp index so each bucket is drawn with one fillStyle
    const buckets = RAMP.split('').map(() => []);

    const resize = () => {
      W = window.innerWidth; H = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(W / CELL_W) + 1; rows = Math.ceil(H / CELL_H) + 1;
      if (reduceMotion) draw(0); // the still frame has no loop to redraw it
    };

    const draw = ts => {
      const t = ts * SPEED;
      for (const b of buckets) b.length = 0;
      const mcx = mouse.x / CELL_W, mcy = mouse.y / CELL_H;
      mouse.k += (mouse.kt - mouse.k) * 0.15; // smooth fade in/out instead of popping
      const lift = CURSOR_STRENGTH * mouse.k;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          let v = field(c * SCALE, r * SCALE * (CELL_H / CELL_W), t);
          v = (v - 0.42) / 0.4;                      // stretch: leaves gaps of empty space, like the reference
          const dx = (c - mcx) * CELL_W, dy = (r - mcy) * CELL_H;
          const md = dx * dx + dy * dy;
          if (lift > 0.002 && md < CURSOR_RADIUS * CURSOR_RADIUS) v += (1 - Math.sqrt(md) / CURSOR_RADIUS) * lift; // cursor reveal
          if (v <= 0) continue;
          const i = Math.min(RAMP.length - 1, Math.floor(v * RAMP.length));
          if (i > 0) buckets[i].push(c * CELL_W, r * CELL_H);
        }
      }

      ctx.clearRect(0, 0, W, H);
      ctx.font = FONT;
      ctx.textBaseline = 'top';
      for (let i = 1; i < RAMP.length; i++) {
        const b = buckets[i];
        if (!b.length) continue;
        // Denser characters are also brighter, which gives the field its depth
        const a = (0.12 + (i / (RAMP.length - 1)) * 0.5) * intensity;
        ctx.fillStyle = `rgba(212,212,216,${a})`; // zinc-300
        const ch = RAMP[i];
        for (let k = 0; k < b.length; k += 2) ctx.fillText(ch, b[k], b[k + 1]);
      }
    };

    const frame = ts => {
      if (ts - lastDraw >= 1000 / fps) { lastDraw = ts; draw(ts); }
      raf = requestAnimationFrame(frame);
    };
    const onMove = e => {
      // Keep the last position while fading out over the card, so the glow dims in place rather than jumping away
      const quiet = !!e.target?.closest?.('[data-ascii-quiet]');
      mouse.kt = quiet ? 0 : 1;
      if (!quiet) { mouse.x = e.clientX; mouse.y = e.clientY; }
    };
    const onLeave = () => { mouse.kt = 0; };

    resize();
    window.addEventListener('resize', resize);
    if (reduceMotion) {
      draw(0);
    } else {
      if (reactive) {
        window.addEventListener('pointermove', onMove);
        document.addEventListener('pointerleave', onLeave);
      }
      raf = requestAnimationFrame(frame);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
    };
  }, [fps, intensity, reactive]);

  return <canvas ref={ref} className="absolute inset-0 w-full h-full" />;
}
