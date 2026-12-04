import React from "react";
import type { CreatorIcon } from "./plan";

/** The cards' and slides' icons: one stroke set, drawn in `color` on a 24×24 grid. */
export const CreatorGlyph: React.FC<{ icon: CreatorIcon; size: number; color?: string }> = ({ icon, size, color = "#fff" }) => {
  const s = { stroke: color, strokeWidth: 2.1, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const body: Record<CreatorIcon, React.ReactNode> = {
    doc: (
      <>
        <path d="M6 2.5h8l4.5 4.5v13a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5z" fill={color} stroke="none" opacity={0.95} />
        <path d="M8 12h8M8 15.5h8M8 19h5" stroke="#0F766E" strokeWidth={1.8} strokeLinecap="round" />
      </>
    ),
    money: (
      <>
        <circle cx="12" cy="12" r="9" {...s} />
        <path d="M14.8 8.6c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2.1 0 3 5.8 1.6 5.8 4.7 0 1.3-1.3 2.2-3 2.2-1.3 0-2.5-.6-3-1.6M12 5.5v1.7M12 16.8v1.7" {...s} />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" {...s} />
        <path d="M12 7v5l3.2 2" {...s} />
      </>
    ),
    moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" fill="#FDE68A" stroke="none" />,
    people: (
      <>
        <circle cx="9" cy="8.5" r="3.2" {...s} />
        <path d="M3 19.5c.6-3.3 3-5 6-5s5.4 1.7 6 5" {...s} />
        <circle cx="17" cy="9.5" r="2.5" {...s} />
        <path d="M16.5 14.6c2.3.2 3.9 1.7 4.4 4.4" {...s} />
      </>
    ),
    chart: <path d="M4 20h16M7 16v-4M12 16V7M17 16v-7" {...s} />,
    calendar: (
      <>
        <rect x="3.5" y="5" width="17" height="15" rx="3" {...s} />
        <path d="M3.5 10h17M8 3v4M16 3v4" {...s} />
      </>
    ),
    check: <path d="M5 12.5l4.5 4.5L19 7.5" {...s} strokeWidth={3} />,
    alert: (
      <>
        <path d="M12 3.5l9.5 16.5h-19z" {...s} />
        <path d="M12 10v4.5M12 17.5v.1" {...s} />
      </>
    ),
    phone: <path d="M6.5 3.5h3l1.5 4.5-2 1.5a12 12 0 0 0 5.5 5.5l1.5-2 4.5 1.5v3a2 2 0 0 1-2 2A16.5 16.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2z" {...s} />,
    play: <path d="M8 5.5v13l10-6.5z" fill={color} stroke="none" />,
    star: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" fill={color} stroke="none" />,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      {body[icon] ?? body.doc}
    </svg>
  );
};
