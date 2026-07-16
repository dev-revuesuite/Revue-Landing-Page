/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    // Serve remote images directly — avoids Vercel /_next/image 402 on Hobby quota.
    unoptimized: true,
    remotePatterns: [
      { protocol: 'https', hostname: '**.supabase.co' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
    ],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'framer-motion'],
    serverActions: {
      // Default is 1MB — large featured images silently fail without this.
      bodySizeLimit: '4mb',
    },
  },
};

export default nextConfig;
