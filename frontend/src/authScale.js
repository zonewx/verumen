import { useEffect, useState } from 'react';

// The logged-out screens are designed at 1920×1080, where the root font size is 16px. This returns a CSS
// zoom for the auth card column that keeps those proportions on every screen: the card's rem size is
// rescaled to what 16px would be at this viewport (by width or height, whichever is tighter), never below
// 13px (the site's normal minimum) so it stays readable on laptops and phones, and growing past 16px on
// screens larger than 1920×1080.
const REF_W = 1920, REF_H = 1080, REF_ROOT = 16, MIN_ROOT = 13;

function computeZoom() {
  if (typeof window === 'undefined') return 1;
  const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || REF_ROOT;
  const target = Math.max(MIN_ROOT, REF_ROOT * Math.min(window.innerWidth / REF_W, window.innerHeight / REF_H));
  return +(target / rootPx).toFixed(3);
}

export function useAuthZoom() {
  const [zoom, setZoom] = useState(computeZoom);
  useEffect(() => {
    const update = () => setZoom(computeZoom());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return zoom;
}
