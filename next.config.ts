import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The skill route reads this file at runtime.
  outputFileTracingIncludes: {
    "/api/skill": ["./skills/plsfix/SKILL.md"],
  },
};

export default nextConfig;
