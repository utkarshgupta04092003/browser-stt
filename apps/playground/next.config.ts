import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  distDir: "dist",
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
