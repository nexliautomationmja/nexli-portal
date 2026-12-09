"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { useTheme } from "@/components/theme-provider";
import { cn } from "@/lib/utils";
import {
  LayoutIcon,
  UsersIcon,
  KanbanIcon,
  CalendarIcon,
  MessageIcon,
  SendIcon,
  FileIcon,
  PenLineIcon,
  InvoiceIcon,
  FormIcon,
  GearIcon,
  ChartIcon,
  ShieldIcon,
  RocketIcon,
  ScanIcon,
  SunIcon,
  MoonIcon,
  LogOutIcon,
  HamburgerIcon,
  XIcon,
  HandshakeIcon,
} from "@/components/ui/icons";
import { NotificationBell } from "@/components/dashboard/notification-bell";
import { MetaLogo } from "@/components/creative-studio/meta";
import { YouTubeLogo } from "@/components/youtube-studio/youtube-logo";
import { NexliMark } from "@/components/sales-calls/nexli-mark";
import { ShimmerPill } from "@/components/ui/shimmer-pill";
import type { Tier } from "@/lib/tier-access";

// Opened from the home screen (lib/home-screen-app.ts): no browser bar, so the top bar carries Back and Refresh.
const STANDALONE = "(display-mode: standalone)";
function subscribeStandalone(onChange: () => void) {
  const m = window.matchMedia(STANDALONE);
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
}
const isStandalone = () => window.matchMedia(STANDALONE).matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

interface SidebarProps {
  isAdmin: boolean;
  /** Commercial tier; Foundation firms only see the firm-facing nav. */
  tier?: Tier;
  userName?: string | null;
  /** Count pills per nav href, e.g. weekly updates due on the Client Tracker. */
  badges?: Partial<Record<string, number>>;
  /** DRS/Foundation firms get a "Nexli Team" thread (weekly updates + messages with Nexli). */
  showNexliMessages?: boolean;
}

function ChevronLeftIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

function ChevronRightIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

type NavAccent =
  | "blue"
  | "cyan"
  | "teal"
  | "violet"
  | "emerald"
  | "amber"
  | "neutral"
  | "meta"
  | "youtube";

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutIcon;
  accent: NavAccent;
  /** Attention count shown next to the label (hidden when 0/undefined). */
  badge?: number;
  /** Word after the count in tooltips ("due", "unread"). */
  badgeNoun?: string;
  /** Show the count on the icon's corner instead of after the label (keeps a long label whole). */
  badgeOnIcon?: boolean;
  /** A rotating blue/violet ring around the icon, like the Digital Rainmaker badge. */
  shimmer?: boolean;
}

/** The Digital Rainmaker shimmer in its cool colors (blue / violet / cyan). */
const RING_CONIC = "conic-gradient(from 0deg at 50% 50%, #3B82F6, #8B5CF6, #06B6D4, #8B5CF6, #3B82F6)";

/** An icon chip's ring drawn by the rotating shimmer (covers the chip's 1px border so the size matches its neighbours). */
function ShimmerRing({ children }: { children: React.ReactNode }) {
  return (
    <span className="absolute -inset-px overflow-hidden rounded-[0.625rem] p-[1.5px]">
      <span className="absolute inset-[-100%] animate-[shimmer_8s_linear_infinite] opacity-90 motion-reduce:animate-none" style={{ background: RING_CONIC }} />
      <span className="absolute inset-[-100%] animate-[shimmer_8s_linear_infinite] blur-md opacity-40 motion-reduce:animate-none" style={{ background: RING_CONIC }} />
      <span
        className="relative z-10 flex h-full w-full items-center justify-center rounded-[8.5px]"
        style={{ background: "linear-gradient(135deg, rgba(59,130,246,0.12), rgba(139,92,246,0.12)), var(--nav-bg)" }}
      >
        {children}
      </span>
    </span>
  );
}

/** Firm-side thread with the Nexli team; inserted right after Overview. */
const nexliMessagesItem: NavItem = {
  href: "/dashboard/nexli-messages",
  label: "Nexli Team",
  icon: MessageIcon,
  accent: "cyan",
  badgeNoun: "unread",
};

// Icon chips follow the Digital Rainmaker color language:
// blue = website/core, violet = AI/automation, cyan = portal/centerpiece,
// amber = reviews/analysis, emerald = money, teal = misc.

/**
 * Firm-facing tools every tier gets: the client portal, documents, billing
 * and tax workflow. Listed in the order the full nav shows them.
 */
const firmNav: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutIcon, accent: "blue" },
  { href: "/dashboard/clients", label: "Clients", icon: UsersIcon, accent: "cyan" },
  { href: "/dashboard/portal-messages", label: "Client Messages", icon: SendIcon, accent: "cyan" },
  { href: "/dashboard/documents", label: "Documents", icon: FileIcon, accent: "emerald" },
  { href: "/dashboard/engagements", label: "Engagements", icon: PenLineIcon, accent: "violet" },
  { href: "/dashboard/invoices", label: "Invoices", icon: InvoiceIcon, accent: "emerald" },
  { href: "/dashboard/tax-returns", label: "Tax Returns", icon: KanbanIcon, accent: "blue" },
  { href: "/dashboard/tax-organizers", label: "Tax Organizers", icon: FormIcon, accent: "violet" },
  { href: "/dashboard/tax-forms", label: "Tax Center", icon: FormIcon, accent: "amber" },
  { href: "/dashboard/settings", label: "Settings", icon: GearIcon, accent: "neutral" },
];

/**
 * Agency tooling backed by GHL / ad platforms / DRS onboarding. Only the
 * full Digital Rainmaker System tier (and admins) see these. Keep in sync
 * with AGENCY_ROUTE_PREFIXES in src/lib/tier-access.ts.
 */
const agencyNav: NavItem[] = [
  { href: "/dashboard/contacts", label: "Contacts", icon: UsersIcon, accent: "teal" },
  { href: "/dashboard/pipeline", label: "Pipeline", icon: KanbanIcon, accent: "violet" },
  { href: "/dashboard/calendar", label: "Calendar", icon: CalendarIcon, accent: "amber" },
  { href: "/dashboard/messages", label: "Messages", icon: MessageIcon, accent: "blue" },
  { href: "/dashboard/onboarding", label: "Onboarding", icon: RocketIcon, accent: "cyan" },
  { href: "/dashboard/contract-analyzer", label: "Contract Analyzer", icon: ScanIcon, accent: "amber" },
  { href: "/dashboard/client-tracker", label: "Client Tracker", icon: ChartIcon, accent: "cyan" },
];

/** The historical full-nav ordering, interleaving agency items among firm ones. */
const fullNavOrder = [
  "/dashboard",
  "/dashboard/clients",
  "/dashboard/contacts",
  "/dashboard/pipeline",
  "/dashboard/calendar",
  "/dashboard/messages",
  "/dashboard/portal-messages",
  "/dashboard/documents",
  "/dashboard/engagements",
  "/dashboard/onboarding",
  "/dashboard/contract-analyzer",
  "/dashboard/invoices",
  "/dashboard/tax-returns",
  "/dashboard/tax-organizers",
  "/dashboard/tax-forms",
  "/dashboard/client-tracker",
  "/dashboard/settings",
];

const fullNav: NavItem[] = fullNavOrder
  .map((href) => [...firmNav, ...agencyNav].find((n) => n.href === href))
  .filter((n): n is NavItem => !!n);

/** Admin-only tools (Marcel and team members), shown right after Engagements. */
const adminNav: NavItem[] = [
  // Dec 8 2026: sales call notes (Apple Pencil) → the prospect's Bottleneck Analysis; right under Engagements, with Nexli's mark.
  { href: "/dashboard/sales-calls", label: "Sales Calls", icon: NexliMark, accent: "cyan" },
  // Dec 9 2026: the Partner Program — partners' links, referrals and the payouts to send.
  { href: "/dashboard/partners", label: "Partners", icon: HandshakeIcon, accent: "emerald", badgeNoun: "to pay" },
  { href: "/dashboard/creative-studio", label: "Creative Studio", icon: MetaLogo, accent: "meta" },
  { href: "/dashboard/youtube-studio", label: "YouTube Studio", icon: YouTubeLogo, accent: "youtube" },
  { href: "/dashboard/ads", label: "Ads Command Center", icon: MetaLogo, accent: "meta", badgeNoun: "to review", badgeOnIcon: true, shimmer: true },
];

function withAdminTools(nav: NavItem[]): NavItem[] {
  const at = nav.findIndex((n) => n.href === "/dashboard/engagements");
  return at < 0 ? [...nav, ...adminNav] : [...nav.slice(0, at + 1), ...adminNav, ...nav.slice(at + 1)];
}

export function Sidebar({ isAdmin, tier = "drs", userName, badges, showNexliMessages = false }: SidebarProps) {
  const pathname = usePathname();
  const standalone = useSyncExternalStore(subscribeStandalone, isStandalone, () => false);
  const { theme, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Admin → everything; Foundation → firm tools only; DRS → the full list.
  const baseNav = isAdmin
    ? withAdminTools(fullNav)
    : tier === "foundation"
      ? firmNav
      : fullNav;
  const withNexli =
    showNexliMessages && !baseNav.some((n) => n.href === nexliMessagesItem.href)
      ? [...baseNav.slice(0, 1), nexliMessagesItem, ...baseNav.slice(1)]
      : baseNav;
  const navItems: NavItem[] = withNexli.map((item) => {
    const count = badges?.[item.href];
    return count && count > 0 ? { ...item, badge: count } : item;
  });

  const initials = userName
    ? userName
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "?";

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // The page scrolls on <html> (body clips overflow-x), so lock that while the drawer is open.
  useEffect(() => {
    const root = document.documentElement;
    root.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      root.style.overflow = "";
    };
  }, [mobileOpen]);

  useEffect(() => {
    document.documentElement.setAttribute(
      "data-sidebar",
      collapsed ? "collapsed" : "expanded"
    );
    return () => {
      document.documentElement.removeAttribute("data-sidebar");
    };
  }, [collapsed]);

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className={cn("flex items-center h-16 px-4", collapsed ? "justify-center" : "gap-3")}>
        <Link href="/dashboard" className="flex items-center no-underline shrink-0">
          {collapsed ? (
            <img
              src={theme === "dark" ? "/logos/nexli-logo-white-wordmark@2x.png" : "/logos/nexli-logo-dark-wordmark@2x.png"}
              alt="Nexli"
              className="h-6 w-auto shrink-0"
            />
          ) : (
            <img
              src={theme === "dark" ? "/logos/nexli-logo-white-wordmark@2x.png" : "/logos/nexli-logo-dark-wordmark@2x.png"}
              alt="Nexli"
              className="h-7 w-auto shrink-0"
            />
          )}
        </Link>
      </div>

      {/* Rainmaker shimmer badge */}
      {!collapsed && (
        <div className="px-4 mb-2">
          <Link href="/dashboard/onboarding" className="no-underline">
            <ShimmerPill>
              <RocketIcon className="w-3 h-3 text-blue-400" />
              <span
                className="text-[9px] font-black tracking-[0.2em] uppercase"
                style={{ color: "var(--text-main)" }}
              >
                Digital Rainmaker
              </span>
            </ShimmerPill>
          </Link>
        </div>
      )}

      {/* Collapse toggle — desktop only */}
      <div className="hidden md:flex px-3 mb-2">
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="w-full flex items-center justify-center h-8 rounded-lg border border-[var(--card-border)] hover:bg-[var(--input-bg)] transition-colors"
          style={{ color: "var(--text-muted)" }}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? (
            <ChevronRightIcon className="w-4 h-4" />
          ) : (
            <ChevronLeftIcon className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Navigation — clean like Nextdoor */}
      <nav className="flex-1 overflow-y-auto px-3 space-y-0.5 no-scrollbar">
        {navItems.map((item, index) => {
          const isActive =
            item.href === "/dashboard"
              ? pathname === "/dashboard"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "group flex items-center gap-3 rounded-lg text-sm font-medium transition-colors no-underline",
                collapsed ? "justify-center px-2 py-1.5" : "px-2.5 py-1.5",
                isActive
                  ? "sidebar-nav-active sidebar-active-text"
                  : "hover:bg-[var(--input-bg)]"
              )}
              style={{
                color: isActive ? undefined : "var(--text-muted)",
              }}
              title={
                collapsed
                  ? item.badge
                    ? `${item.label} · ${item.badge} ${item.badgeNoun ?? "due"}`
                    : item.label
                  : undefined
              }
            >
              <span
                className={cn("relative icon-chip icon-chip-float w-8 h-8", item.shimmer ? "icon-chip-shimmer" : `icon-chip-${item.accent}`)}
                style={{ animationDelay: `${(index % 8) * 0.4}s` }}
              >
                {item.shimmer ? (
                  <ShimmerRing>
                    <item.icon className="w-4 h-4" />
                  </ShimmerRing>
                ) : (
                  <item.icon className="w-4 h-4" />
                )}
                {collapsed && item.badge ? (
                  <span
                    className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-[var(--bg-main)]"
                    style={{ background: "#f59e0b" }}
                    aria-label={`${item.badge} ${item.badgeNoun ?? "due"}`}
                  />
                ) : null}
                {!collapsed && item.badge && item.badgeOnIcon ? (
                  <span
                    className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none ring-2 ring-[var(--bg-main)]"
                    style={{ background: "#fbbf24", color: "#451a03" }}
                    title={`${item.badge} ${item.badgeNoun ?? "due"}`}
                    aria-label={`${item.badge} ${item.badgeNoun ?? "due"}`}
                  >
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                ) : null}
              </span>
              {!collapsed && (
                <>
                  <span className="flex-1 min-w-0 truncate">{item.label}</span>
                  {item.badge && !item.badgeOnIcon ? (
                    <span
                      className="badge badge-amber shrink-0 px-1.5 text-[10px] leading-4"
                      title={`${item.badge} ${item.badgeNoun ?? "due"}`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Bottom section */}
      <div className="px-3 pb-4 space-y-0.5 border-t border-[var(--card-border)] pt-3 mt-2">
        {/* Notifications */}
        <NotificationBell collapsed={collapsed} />

        {/* Theme toggle */}
        <button
          onClick={toggleTheme}
          className={cn(
            "w-full flex items-center gap-3 rounded-lg text-sm font-medium transition-colors hover:bg-[var(--input-bg)]",
            collapsed ? "justify-center px-2 py-2.5" : "px-3 py-2.5"
          )}
          style={{ color: "var(--text-muted)" }}
          title={theme === "dark" ? "Light mode" : "Dark mode"}
        >
          {theme === "dark" ? (
            <SunIcon className="w-5 h-5 shrink-0" />
          ) : (
            <MoonIcon className="w-5 h-5 shrink-0" />
          )}
          {!collapsed && (
            <span>{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>
          )}
        </button>

        {/* User section */}
        <div
          className={cn(
            "flex items-center gap-3 rounded-lg",
            collapsed ? "justify-center px-2 py-2" : "px-3 py-2"
          )}
        >
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
            style={{
              background: "linear-gradient(135deg, #2563EB, #06B6D4)",
              color: "white",
            }}
          >
            {initials}
          </div>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              {userName && (
                <p
                  className="text-sm font-medium truncate"
                  style={{ color: "var(--text-main)" }}
                >
                  {userName}
                </p>
              )}
              {isAdmin && (
                <span className="text-[9px] font-bold uppercase tracking-wider text-blue-400">
                  Admin
                </span>
              )}
            </div>
          )}
        </div>

        {/* Sign out */}
        <button
          onClick={() => signOut({ callbackUrl: "/login" })}
          className={cn(
            "w-full flex items-center gap-3 rounded-lg text-sm font-medium text-red-400 hover:bg-red-500/10 transition-colors",
            collapsed ? "justify-center px-2 py-2.5" : "px-3 py-2.5"
          )}
          title={collapsed ? "Sign Out" : undefined}
        >
          <LogOutIcon className="w-5 h-5 shrink-0" />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile top bar: menu + logo (fixed, glass) */}
      <div
        className="md:hidden fixed inset-x-0 top-0 z-50 border-b border-[var(--card-border)] backdrop-blur-xl"
        style={{ background: "color-mix(in srgb, var(--bg-main) 84%, transparent)", paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="flex h-14 items-center gap-2 px-2">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            className="flex h-11 w-11 items-center justify-center rounded-xl transition-colors hover:bg-[var(--input-bg)]"
            style={{ color: "var(--text-muted)" }}
          >
            <HamburgerIcon className="w-5 h-5" />
          </button>
          <Link href="/dashboard" className="flex items-center no-underline">
            <img
              src={theme === "dark" ? "/logos/nexli-logo-white-wordmark@2x.png" : "/logos/nexli-logo-dark-wordmark@2x.png"}
              alt="Nexli"
              className="h-6 w-auto"
            />
          </Link>
          {standalone && (
            <div className="ml-auto flex items-center gap-1">
              {pathname !== "/dashboard" && (
                <button
                  type="button"
                  onClick={() => window.history.back()}
                  aria-label="Back"
                  className="flex h-11 w-11 items-center justify-center rounded-xl transition-colors hover:bg-[var(--input-bg)]"
                  style={{ color: "var(--text-muted)" }}
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M15 18l-6-6 6-6" />
                  </svg>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                aria-label="Refresh"
                className="flex h-11 w-11 items-center justify-center rounded-xl transition-colors hover:bg-[var(--input-bg)]"
                style={{ color: "var(--text-muted)" }}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <path d="M21 3v6h-6" />
                </svg>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* iPad and up, opened from the home screen (Dec 8 2026, Marcel: no refresh on the iPad app): the phone top bar
          is hidden at this width, so Back and Refresh float at the top right instead. */}
      {standalone && (
        <div
          className="fixed right-3 z-50 hidden items-center gap-1 rounded-full border border-[var(--card-border)] p-1 shadow-lg shadow-black/30 backdrop-blur-xl md:flex"
          style={{ top: "calc(env(safe-area-inset-top) + 0.75rem)", background: "var(--glass-bg, rgba(10,14,30,0.72))" }}
        >
          {pathname !== "/dashboard" && (
            <button
              type="button"
              onClick={() => window.history.back()}
              aria-label="Back"
              className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-[var(--input-bg)]"
              style={{ color: "var(--text-muted)" }}
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            aria-label="Refresh"
            className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-[var(--input-bg)]"
            style={{ color: "var(--text-muted)" }}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>
        </div>
      )}

      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="md:hidden fixed inset-0 z-[60] bg-black/50"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Mobile drawer */}
      <aside
        className={cn(
          "md:hidden fixed top-0 left-0 z-[70] h-full w-[260px] glass-sidebar transition-transform duration-300 ease-in-out",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
          className="absolute top-3 right-3 w-10 h-10 rounded-xl flex items-center justify-center hover:bg-[var(--input-bg)] transition-colors"
          style={{ color: "var(--text-muted)", marginTop: "env(safe-area-inset-top)" }}
        >
          <XIcon className="w-4 h-4" />
        </button>
        {sidebarContent}
      </aside>

      {/* Desktop sidebar */}
      <aside
        className={cn(
          "hidden md:flex fixed top-0 left-0 h-full z-40 glass-sidebar transition-all duration-300 ease-in-out flex-col",
          collapsed ? "w-[64px]" : "w-[240px]"
        )}
      >
        {sidebarContent}
      </aside>
    </>
  );
}
