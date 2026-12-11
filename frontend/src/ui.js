// Shared page layout: the top nav bar's height (used as an inline offset by every page shell)
// and the centered content column that both the bar and wide pages align to.
export const TOPBAR_H = 64;
export const contentColumn = 'max-w-[1400px] mx-auto';
// Pages with a section list on the left (Skins, Finance, Admin, Moderator, Developer tools). The list and the
// content together span the same centred column as the top bar, so the list lines up with the logo and the
// content's right edge with the icons on the right. From 1024px the list is on the left and the content fills
// the rest; on phones the list sits above the content. The grid is .side-nav-layout in index.css.
// Use sideNavLayout on the wrapper, sideNavAside on the list (works whether it comes before or after the content
// in the markup) and sideNavMain on the content.
export const sideNavLayout = `side-nav-layout ${contentColumn} w-full px-6 py-8`;
export const sideNavAside = 'order-first w-full lg:col-start-1 lg:row-start-1';
export const sideNavMain = 'min-w-0 lg:col-start-2 lg:row-start-1';
export const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60';
