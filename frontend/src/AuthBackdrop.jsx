import AsciiField from './AsciiField';

// Set to false to turn the in-app background off everywhere (pages then show the plain zinc background)
export const APP_BACKDROP_ENABLED = true;

// Backdrop for the logged-in app: the same field, but about a third as bright, slower to redraw (24 fps), with no
// cursor reaction, and faded out towards the middle of the screen so content stays calm while the margins
// and the area under the top bar come alive.
export function AppBackdrop() {
  if (!APP_BACKDROP_ENABLED) return null;
  const fadeToCenter = 'linear-gradient(to right, #000 0%, rgba(0,0,0,0.45) 26%, rgba(0,0,0,0.15) 50%, rgba(0,0,0,0.45) 74%, #000 100%)';
  return (
    // -z-10 inside the app's fixed root (its own stacking context): drawn behind all page content, which
    // keeps its normal stacking, so dialogs still cover the top bar
    <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden="true"
      style={{ maskImage: fadeToCenter, WebkitMaskImage: fadeToCenter }}>
      <AsciiField fps={24} intensity={0.4} reactive={false} />
    </div>
  );
}

// Backdrop for the logged-out screens: the animated ASCII field, with a grain layer and a vignette on top.
export default function AuthBackdrop() {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
      <AsciiField />
      <svg className="absolute inset-0 w-full h-full" style={{ opacity: 0.045 }}>
        <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="4" stitchTiles="stitch" /><feColorMatrix type="saturate" values="0" /></filter>
        <rect width="100%" height="100%" filter="url(#grain)" />
      </svg>
      <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at 50% 50%, transparent 35%, rgba(0,0,0,0.8) 100%)' }} />
    </div>
  );
}
