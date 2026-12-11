/**
 * Firm Foundation tier — shared constants.
 *
 * The Foundation tier was the $497/mo self-serve product (website + branded
 * client portal). Retired: nexli.net stopped selling it on Nov 19 2026, and
 * on Dec 11 2026 the portal stopped making Foundation firms and agreements
 * (Marcel: "Delete the firm foundation"). FOUNDATION_TIER stays so any
 * Foundation account and its signed agreement still work; the other helpers
 * here (portal URL, admin email) are shared by every firm.
 */

export const FOUNDATION_TIER = "foundation" as const;

/** Nexli admin account that owns Foundation agreements (role = admin). */
export const NEXLI_ADMIN_EMAIL =
  process.env.NEXLI_ADMIN_EMAIL || "mail@nexli.net";

/** Public portal origin (no trailing slash). */
export function getPortalUrl(): string {
  return (process.env.NEXT_PUBLIC_PORTAL_URL || "https://portal.nexli.net").replace(
    /\/+$/,
    ""
  );
}

/**
 * Public origin of the marketing app (no trailing slash). Firm websites are
 * served from there at /sites/<slug> and on custom domains.
 */
export function getMarketingSiteUrl(): string {
  return (process.env.MARKETING_SITE_URL || "https://www.nexli.net").replace(
    /\/+$/,
    ""
  );
}

export const PASSWORD_SETUP_TTL_DAYS = 7;
