import AsciiField from './AsciiField';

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
