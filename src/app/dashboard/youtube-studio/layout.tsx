import { auth } from "@/auth";
import { redirect } from "next/navigation";

/** YouTube Studio is admin-only (Marcel and team members), like Creative Studio. */
export default async function YoutubeStudioLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (session?.user?.role !== "admin") redirect("/dashboard");
  return <>{children}</>;
}
