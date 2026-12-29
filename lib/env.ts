/** Lets command-line scripts read .env.local. Next.js does this by itself. */

import { existsSync } from "node:fs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
