/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  allowedDevOrigins: ['**.run.app', '**.google.com', '**.googleusercontent.com'],
};

export default nextConfig;
