import { auth } from "@/auth";
import { redirect } from "next/navigation";

/** Sales call notes are admin-only (Marcel and team members). */
export default async function SalesCallsLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (session?.user?.role !== "admin") redirect("/dashboard");
  return <>{children}</>;
}
