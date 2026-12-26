import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite is the built-in Postgres used when DATABASE_URL is not set.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  devIndicators: false,
};

export default config;
