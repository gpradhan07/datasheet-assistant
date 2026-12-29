import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite loads its own WebAssembly files, so it must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector"],
  // The list of known chips is read while the site runs, so it has to come along online.
  outputFileTracingIncludes: { "/api/name": ["./parts.json"] },
  poweredByHeader: false,
  devIndicators: false,
  // The name of this folder changes with its files, so browsers can keep them.
  headers: async () => [{ source: "/reader/:version/:file", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }],
};

export default config;
