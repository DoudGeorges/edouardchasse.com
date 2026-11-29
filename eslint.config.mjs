import astro from "eslint-plugin-astro";
import ts from "typescript-eslint";

export default [
  {
    ignores: [
      "dist/**",
      ".astro/**",
      ".cache/**",
      "public/**",
      ".wrangler/**",
      "test-results/**",
      "playwright-report/**",
    ],
  },
  ...ts.configs.recommended,
  ...astro.configs["flat/recommended"],
  {
    files: ["**/*.astro"],
    languageOptions: {
      parserOptions: { parser: ts.parser, extraFileExtensions: [".astro"] },
    },
  },
  {
    files: ["**/*.{ts,astro}"],
    rules: { "@typescript-eslint/consistent-type-imports": "error" },
  },
];
