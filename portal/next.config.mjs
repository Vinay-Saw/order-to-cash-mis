/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  experimental: { serverActions: { bodySizeLimit: "3mb" } }, // bulk import uploads (files are capped at 2 MB)
};
export default nextConfig;
