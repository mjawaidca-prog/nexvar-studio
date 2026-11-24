/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The Brain pack (brain/*.md) is read from disk at runtime by
  // lib/agents/brain-pack.ts; without this, Vercel's function bundle omits
  // the markdown files and the pack shows as "missing" in production.
  outputFileTracingIncludes: {
    "/agents": ["./brain/**/*.md"],
  },
};

export default nextConfig;
