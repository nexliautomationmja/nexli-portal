import type { Metadata } from "next";
import { SalesCallsClient } from "./sales-calls-client";

export const metadata: Metadata = { title: "Sales Calls | Nexli Portal" };

export default function SalesCallsPage() {
  return <SalesCallsClient />;
}
