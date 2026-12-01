import type { Metadata } from "next";

/**
 * The portal as a home-screen app (Dec 1 2026, Marcel: "make this portal into
 * a personal app only I can use on my phone … just build the free version
 * first"). Safari → Share → Add to Home Screen opens it full screen at
 * /dashboard with the Nexli icon. Only the dashboard and its sign-in page carry
 * it, so a firm's client adding the client portal to a home screen keeps a
 * plain bookmark of that page.
 */
export const HOME_SCREEN_APP = {
  manifest: "/app.webmanifest",
  // The navy app icon (the root layout's transparent logo turns black on a home screen).
  icons: { icon: "/logos/nexli-icon-gradient.png", apple: "/app-icons/apple-icon.png" },
  appleWebApp: { capable: true, title: "Nexli", statusBarStyle: "black" },
} satisfies Metadata;
