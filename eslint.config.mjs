import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The Claude API was removed on 2026-12-06 (US-2, #7). Bringing AI back
    // needs a team decision (docs/architecture.md D18), not a stray import.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@anthropic-ai/*", "@/server/ai", "@/server/ai/*"],
              message: "The Claude API was removed (US-2, #7). Adding AI needs a team decision (docs/architecture.md D18).",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated Vitest coverage report (npm run test:coverage).
    "coverage/**",
    // Generated Prisma client
    "src/generated/**",
  ]),
]);

export default eslintConfig;
