// Animated browser-tab icon: an emerald monospace "V" on a dark tile. Every few seconds it scrambles through
// ASCII characters and settles back into the "V". It redraws only during the scramble, and not at all while
// the tab is hidden. With prefers-reduced-motion it shows the still "V".

const SIZE = 64;                 // drawn at 64px; browsers scale it down to 16/32px
const GLYPHS = '@#%*+=-:.';
const FINAL = 'V';
const SCRAMBLE_FRAMES = 9;
const FRAME_MS = 70;
const IDLE_MS = 1000;           // pause between scrambles

let started = false;

export function startAsciiFavicon() {
  if (started || typeof document === 'undefined') return;
  started = true;

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let link = document.querySelector('link[rel="icon"]');
  if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
  link.type = 'image/png';

  const draw = (ch, glow) => {
    ctx.clearRect(0, 0, SIZE, SIZE);
    // Rounded dark tile
    const r = 14;
    ctx.beginPath();
    ctx.moveTo(r, 0); ctx.arcTo(SIZE, 0, SIZE, SIZE, r); ctx.arcTo(SIZE, SIZE, 0, SIZE, r);
    ctx.arcTo(0, SIZE, 0, 0, r); ctx.arcTo(0, 0, SIZE, 0, r); ctx.closePath();
    ctx.fillStyle = '#09090b';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#27272a';
    ctx.stroke();
    // Glyph
    ctx.font = 'bold 46px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(16,185,129,0.9)';
    ctx.shadowBlur = glow ? 14 : 6;
    ctx.fillStyle = glow ? '#6ee7b7' : '#10b981';
    ctx.fillText(ch, SIZE / 2, SIZE / 2 + 3);
    ctx.shadowBlur = 0;
    link.href = canvas.toDataURL('image/png');
  };

  draw(FINAL, false);
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const scramble = () => {
    if (document.hidden) { setTimeout(scramble, IDLE_MS); return; }
    let frame = 0;
    const step = () => {
      if (frame < SCRAMBLE_FRAMES) {
        draw(GLYPHS[(Math.random() * GLYPHS.length) | 0], true);
        frame++;
        setTimeout(step, FRAME_MS);
      } else {
        draw(FINAL, false);
        setTimeout(scramble, IDLE_MS);
      }
    };
    step();
  };
  setTimeout(scramble, 1500);
}
