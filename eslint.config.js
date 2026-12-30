import js from "@eslint/js";
import globals from "globals";

export default [
  // the SDK's own browser build, kept unchanged, and packed output
  { ignores: ["assets/guard-test/stellar-sdk.min.js", "npm/dist/", "data/", "track-seed/"] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: "module" },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-implied-eval": "error",
      "no-eval": "error",
      "no-new-func": "error",
      "no-throw-literal": "error",
      "no-unused-vars": ["error", { ignoreRestSiblings: true }],
      "no-var": "error",
      "prefer-const": "error",
      // off on purpose: a failed signing command holds its key, so an error is never passed on whole
      "preserve-caught-error": "off",
    },
  },
  { files: ["assets/**/*.js"], languageOptions: { globals: globals.browser } },
  { files: ["scripts/**/*.mjs", "mirror/**/*.js", "npm/**/*.js", "npm/**/*.mjs", "eslint.config.js"], languageOptions: { globals: globals.node } },
];
