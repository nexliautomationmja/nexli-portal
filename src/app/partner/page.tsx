import type { Metadata } from "next";
import { currentPartner } from "@/lib/partners/auth";
import { partnerDashboard } from "@/lib/partners/service";
import { PartnerHome, PartnerSignIn } from "./partner-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Partner Program | Nexli",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ error?: string | string[] }> };

/**
 * A partner's own page (Dec 9 2026): their link, everyone who came through
 * it, and every payout. Signed out, it asks for their email and sends a
 * one-time sign-in link.
 */
export default async function PartnerPage({ searchParams }: Props) {
  const partner = await currentPartner();
  if (!partner) {
    const { error } = await searchParams;
    return <PartnerSignIn error={typeof error === "string" ? error : null} />;
  }
  return <PartnerHome data={await partnerDashboard(partner)} />;
}
