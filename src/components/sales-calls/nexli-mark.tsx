"use client";

import { useId } from "react";

/** Nexli's mark (the three chevrons of public/logos/icon-*.svg) in Nexli blue → cyan, for the Sales Calls sidebar item. */
export function NexliMark({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg className={className} viewBox="3 11 42 26" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Nexli">
      <defs>
        <linearGradient id={id} x1="4" y1="24" x2="44" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2563EB" />
          <stop offset="1" stopColor="#22D3EE" />
        </linearGradient>
      </defs>
      <path d="M4 36L20 24L4 12L4 20L12 24L4 28L4 36Z" fill={`url(#${id})`} fillOpacity="0.5" />
      <path d="M12 36L28 24L12 12L12 18L18 24L12 30L12 36Z" fill={`url(#${id})`} fillOpacity="0.75" />
      <path d="M20 36L44 24L20 12L20 18L32 24L20 30L20 36Z" fill={`url(#${id})`} />
    </svg>
  );
}
