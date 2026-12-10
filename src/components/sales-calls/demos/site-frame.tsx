import { ExternalLink, Lock, RotateCw } from "lucide-react";

/**
 * The demo firm's website in a browser window (Dec 8 2026), like the one on
 * nexli.net/booking-confirmed-b. nexli.net won't load inside another site
 * (X-Frame-Options: SAMEORIGIN), so the window scrolls a full-page capture of
 * nexli.net/sites/evergreen (public/sales-calls/evergreen-site.webp, 1280 ×
 * 5618) and the button opens the live site. Re-capture it when that site
 * changes.
 *
 * On a touch screen (Dec 10 2026, Marcel: "scrolling down causes scrolling on
 * the demo website rather than the actual page … I don't want them to miss
 * anything") the window doesn't scroll by itself: the whole site shows in the
 * same frame and the page scrolls through it, the browser bar pinned under the
 * page's chip bar until the site ends. A swipe always moves the page. With a
 * mouse it's the scrolling window as before.
 */

export const DEMO_SITE_URL = "https://www.nexli.net/sites/evergreen?theme=dark";

/** The page's chip bar on screens under 1280px (doc-nav.tsx: py-2 around 30px chips), which the pinned browser bar sits under. */
const CHIP_BAR = 46;

const CSS = `
.sf-frame { overflow: hidden; overflow: clip; }
.sf-view { height: 420px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
@media (min-width: 640px) { .sf-view { height: 520px; } }
@media (pointer: coarse) {
  .sf-view { height: auto; overflow: visible; }
  .sf-bar { position: sticky; top: ${CHIP_BAR}px; z-index: 10; }
}
@media (pointer: coarse) and (min-width: 1280px) { .sf-bar { top: 3px; } }
`;

export function SiteFrame() {
  return (
    <div>
      <style>{CSS}</style>
      <div className="sf-frame rounded-2xl border border-white/10 bg-[#0f172a] shadow-[0_40px_100px_-40px_rgba(0,0,0,0.8)]">
        <div className="sf-bar flex h-11 items-center gap-3 border-b border-white/[0.08] bg-[#111827] px-4">
          <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
            <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
            <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
            <span className="h-3 w-3 rounded-full bg-[#28c840]" />
          </div>
          <div className="mx-auto flex h-7 min-w-0 max-w-[520px] flex-1 items-center gap-2 truncate rounded-lg border border-white/[0.08] bg-white/[0.06] px-3 text-xs text-white/70">
            <Lock className="h-[11px] w-[11px] shrink-0 text-emerald-400" aria-hidden="true" />
            <span className="truncate">
              <span className="text-white/40">https://</span>evergreentax.com
            </span>
          </div>
          <RotateCw className="h-[13px] w-[13px] shrink-0 text-white/35" aria-hidden="true" />
        </div>
        <div className="sf-view" tabIndex={0} aria-label="Example firm website">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/sales-calls/evergreen-site.webp" alt="An example firm website Nexli built: Evergreen Tax & Advisory" width={1280} height={5618} loading="lazy" className="block h-auto w-full" />
        </div>
      </div>
      <a
        href={DEMO_SITE_URL}
        target="_blank"
        rel="noreferrer"
        className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-cyan-600 px-5 text-sm font-bold text-white shadow-lg shadow-cyan-500/20 transition hover:brightness-110"
      >
        Open the live website and click through it <ExternalLink className="h-4 w-4" aria-hidden="true" />
      </a>
    </div>
  );
}
