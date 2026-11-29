/** YouTube's play-button mark: a red rounded rectangle with a white play triangle (brand red #FF0000). */
export const YT_RED = "#FF0000";

export function YouTubeLogo({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="YouTube">
      <path
        fill={YT_RED}
        d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8Z"
      />
      <path fill="#FFFFFF" d="M9.6 15.6 15.8 12 9.6 8.4v7.2Z" />
    </svg>
  );
}
