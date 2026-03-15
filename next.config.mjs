/** @type {import('next').NextConfig} */
const nextConfig = {
  // Allow the /api/debate SSE route to run up to 5 minutes on Vercel
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
  },
};

export default nextConfig;
