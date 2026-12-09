import type { Metadata } from "next";
import { auth } from "@/auth";
import { HOME_SCREEN_APP } from "@/lib/home-screen-app";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureCoreSchema } from "@/lib/schema-bootstrap";
import { Sidebar } from "@/components/dashboard/sidebar";
import { activeDrsClients, latestUpdateStatus } from "@/lib/client-success";
import { getNexliAdminId } from "@/lib/foundation-project";
import { countUnread } from "@/lib/portal-messages";
import { owedPayoutCount } from "@/lib/partners/service";
import { adsBadgeCount } from "@/lib/ads/badge";
import { NotificationProvider } from "@/components/dashboard/notification-provider";
import { UpgradeBanner } from "@/components/dashboard/upgrade-banner";
import { PhoneAppNudge } from "@/components/dashboard/phone-app-nudge";
import {
  BILLING_PAUSED_PATH,
  isAgencyRoute,
  isSubscriptionActive,
  normalizeTier,
} from "@/lib/tier-access";

/** Add to Home Screen → the Nexli app (lib/home-screen-app.ts). */
export const metadata: Metadata = { ...HOME_SCREEN_APP };

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  // Tier and billing state come from the DB, not the JWT: the JWT lives 30
  // days and would otherwise let a paused firm keep using the dashboard.
  //
  // Defensive: an error thrown in a layout is NOT caught by this segment's
  // error.tsx — it escapes to the root and takes the whole dashboard down
  // with Next's raw "Application error" page. If the lookup fails (DB blip,
  // or a column that a pending migration hasn't added yet), fall back to the
  // session's role/tier and let the page render; a paused Foundation firm
  // is still gated again at next sign-in.
  let account:
    | {
        role: "admin" | "client";
        tier: string | null;
        subscriptionStatus: string | null;
      }
    | undefined;
  let accountLookupFailed = false;
  try {
    await ensureCoreSchema();
    [account] = await db
      .select({
        role: users.role,
        tier: users.tier,
        subscriptionStatus: users.subscriptionStatus,
      })
      .from(users)
      .where(eq(users.id, session.user.id))
      .limit(1);
  } catch (err) {
    accountLookupFailed = true;
    console.error("[dashboard layout] account lookup failed:", err);
  }

  const role = account?.role ?? session.user.role;
  const isAdmin = role === "admin";
  const tier = normalizeTier(account?.tier ?? session.user.tier);
  const isFoundationClient = !isAdmin && tier === "foundation";

  // Admin only: how many active DRS clients are waiting on a weekly update
  // (due / overdue / never sent) — shown as a pill on the Client Tracker nav
  // item. Same defensive rule as above: a layout must never throw.
  let updatesDue = 0;
  if (isAdmin) {
    try {
      const { clients } = await activeDrsClients();
      if (clients.length > 0) {
        const clientSince = new Map<string, Date | null>(
          clients.map((c) => [c.clientUserId, c.startDate ? new Date(c.startDate) : null])
        );
        const statuses = await latestUpdateStatus(
          clients.map((c) => c.clientUserId),
          { clientSince }
        );
        for (const st of statuses.values()) {
          if (st.state === "due" || st.state === "overdue" || st.state === "never") updatesDue++;
        }
      }
    } catch (err) {
      console.error("[dashboard layout] updates-due count failed:", err);
      updatesDue = 0;
    }
  }

  // Admin only: the Ads tab's "to review" count (new analysis, Manus waiting,
  // check-backs due). One query; 0 on any error, including before its tables exist.
  let adsDue = 0;
  let partnerPayoutsOwed = 0;
  if (isAdmin) {
    try {
      adsDue = await adsBadgeCount(session.user.id);
    } catch {
      adsDue = 0;
    }
    // Partner payouts waiting to be sent (Dec 9 2026). Never throws.
    partnerPayoutsOwed = await owedPayoutCount(session.user.id);
  }

  // Clients only: unread messages from Nexli in their thread (sidebar pill
  // on Messages). Same rule: never throw from the layout.
  let nexliUnread = 0;
  let isNexliClient = false;
  if (!isAdmin) {
    try {
      const nexliAdminId = await getNexliAdminId();
      const email = session.user.email?.toLowerCase().trim();
      if (nexliAdminId) {
        isNexliClient = true;
        if (email) nexliUnread = await countUnread(nexliAdminId, email, "cpa");
      }
    } catch (err) {
      console.error("[dashboard layout] nexli unread count failed:", err);
      nexliUnread = 0;
    }
  }

  // Current pathname is forwarded by middleware as a request header.
  const pathname = (await headers()).get("x-pathname") ?? "";
  const onBillingPausedPage = pathname === BILLING_PAUSED_PATH;

  // Paused Foundation firms only get the billing-paused page (which never
  // redirects itself, so there is no loop). Admin and DRS bypass.
  if (
    isFoundationClient &&
    !accountLookupFailed &&
    !isSubscriptionActive(account?.subscriptionStatus)
  ) {
    if (!onBillingPausedPage) redirect(BILLING_PAUSED_PATH);
    // Render without the sidebar so the paused page stands alone.
    return <>{children}</>;
  }

  // Active (or non-Foundation) users never need the paused page.
  if (onBillingPausedPage) redirect("/dashboard");

  // Foundation firms don't have the agency tooling; bounce to Overview.
  if (isFoundationClient && isAgencyRoute(pathname)) {
    redirect("/dashboard");
  }

  return (
    <div
      className="min-h-screen dashboard-bg"
      style={{ backgroundColor: "var(--bg-main)" }}
    >
      <NotificationProvider>
        <Sidebar
          isAdmin={isAdmin}
          tier={tier}
          userName={session.user.name}
          badges={{
            "/dashboard/client-tracker": updatesDue,
            "/dashboard/nexli-messages": nexliUnread,
            "/dashboard/ads": adsDue,
            "/dashboard/partners": partnerPayoutsOwed,
          }}
          showNexliMessages={isNexliClient}
        />
        <main className="sidebar-content relative px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[calc(4.25rem+env(safe-area-inset-top))] md:px-6 md:py-6 lg:px-8">
          {isFoundationClient && <UpgradeBanner />}
          {isAdmin && !session.user.memberId && <PhoneAppNudge />}
          {children}
        </main>
      </NotificationProvider>
    </div>
  );
}
