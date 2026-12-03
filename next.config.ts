import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // CDN negocia el formato según Accept; nunca convertir SVG/animaciones.
    formats: ['image/avif', 'image/webp'],
    qualities: [65, 72, 75],
    remotePatterns: [
      { protocol: 'https', hostname: '**.supabase.co', pathname: '/storage/v1/object/public/**' },
      { protocol: 'https', hostname: 'www.bookly.uy', pathname: '/uploads/**' },
      // Meta sirve miniaturas firmadas; limitar al CDN y a sus rutas de medios.
      { protocol: 'https', hostname: '*.cdninstagram.com', pathname: '/v/**' },
    ],
  },
  allowedDevOrigins: ['*'],
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
