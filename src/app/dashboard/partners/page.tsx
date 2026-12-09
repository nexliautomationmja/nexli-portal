import type { Metadata } from "next";
import { PartnersClient } from "./partners-client";

export const metadata: Metadata = { title: "Partners | Nexli Portal" };

export default function PartnersPage() {
  return <PartnersClient />;
}
