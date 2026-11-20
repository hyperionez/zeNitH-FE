import { defineConfig, globalIgnores } from "eslint/config";
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import pluginQuery from "@tanstack/eslint-plugin-query";
import pluginRouter from "@tanstack/eslint-plugin-router";
import jsxA11y from "eslint-plugin-jsx-a11y";
import prettier from "eslint-config-prettier";

const bindingsOutsideApi = {
  regex: "(^|/)bindings$",
  message:
    "Call IPC commands only from src/app/api.ts or src/features/*/api.ts.",
};

const crossFeature = {
  group: ["@/features/*"],
  message:
    "Features must not import each other; use relative imports inside a feature.",
};

export default defineConfig(
  globalIgnores([
    "dist",
    "src-tauri",
    "src/bindings.ts",
    "src/routeTree.gen.ts",
  ]),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  reactHooks.configs.flat.recommended,
  pluginQuery.configs["flat/recommended"],
  pluginRouter.configs["flat/recommended"],
  jsxA11y.flatConfigs.recommended,
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ["src/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [bindingsOutsideApi] }],
      "jsx-a11y/no-noninteractive-tabindex": [
        "error",
        {
          tags: [],
          roles: ["tabpanel", "region"],
          allowExpressionValues: true,
        },
      ],
      "@typescript-eslint/only-throw-error": [
        "error",
        {
          allow: [
            {
              from: "package",
              package: "@tanstack/router-core",
              name: "NotFoundError",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/features/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [bindingsOutsideApi, crossFeature] },
      ],
    },
  },
  {
    files: ["src/app/api.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: ["src/features/*/api.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [crossFeature] }],
    },
  },
  prettier,
);
