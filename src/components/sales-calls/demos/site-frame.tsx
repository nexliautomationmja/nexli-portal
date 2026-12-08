import { ExternalLink, Lock, RotateCw } from "lucide-react";

/**
 * The demo firm's website in a browser window (Dec 8 2026), like the one on
 * nexli.net/booking-confirmed-b. nexli.net won't load inside another site
 * (X-Frame-Options: SAMEORIGIN), so the window scrolls a full-page capture of
 * nexli.net/sites/evergreen (public/sales-calls/evergreen-site.webp, 1280 ×
 * 5618) and the button opens the live site. Re-capture it when that site
 * changes.
 */

export const DEMO_SITE_URL = "https://www.nexli.net/sites/evergreen?theme=dark";

export function SiteFrame() {
  return (
    <div>
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0f172a] shadow-[0_40px_100px_-40px_rgba(0,0,0,0.8)]">
        <div className="flex h-11 items-center gap-3 border-b border-white/[0.08] bg-[#111827] px-4">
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
        <div className="h-[420px] overflow-y-auto overscroll-contain sm:h-[520px]" style={{ scrollbarWidth: "thin" }} tabIndex={0} aria-label="Example firm website (scroll it)">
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
