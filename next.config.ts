import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  // Creative Studio auto-cut runs ffmpeg on the server: ship the Linux
  // binary from @ffmpeg-installer with the cut routes.
  outputFileTracingIncludes: {
    "/api/dashboard/creative-studio/projects/[projectId]/cut/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    // Your own video added as a clip: its clean copy (clips/[clipId]/prepare).
    "/api/dashboard/creative-studio/projects/[projectId]/clips/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    "/api/dashboard/creative-studio/projects/[projectId]/edit/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    // Reaction videos: stills and the light copy of the video she reacts to.
    "/api/dashboard/creative-studio/projects/[projectId]/source/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    // Your own video's screen recording: when you're writing on it (samples twice a second).
    "/api/dashboard/creative-studio/projects/[projectId]/screen/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    "/api/dashboard/creative-studio/ad-copy/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    // Hook Tester: watches a dropped-in video (stills at chosen seconds).
    "/api/dashboard/creative-studio/hook-tests/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    // Ads grader: watches past ads and new creatives (stills at chosen seconds); the cron carries it on.
    "/api/dashboard/ads/grader/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    "/api/cron/ads": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    // YouTube Studio: stock B-roll shots are cut to length (and the join reads the chapters).
    "/api/dashboard/youtube-studio/**": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    // Background Kling checks and render saves (reads a finished render's specs).
    "/api/cron/creative-studio": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    // Auto-cuts on the server (cut-runner.ts): each worker cuts clips and joins them.
    "/api/cron/cut-worker": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    // Sales calls: Daniela's voice-note voice is learned from the sound of her clips.
    "/api/dashboard/sales-calls/voice": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
    "/api/dashboard/sales-calls/[callId]/voice": ["./node_modules/@ffmpeg-installer/linux-x64/**"],
  },
};

export default nextConfig;
