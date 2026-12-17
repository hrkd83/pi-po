import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/.expo/**",
      "**/.react-router/**",
      "**/android/**",
      "**/ios/**",
      "**/build/**",
      "**/dist/**",
      "**/schema.d.ts",
    ],
  },
  ...tseslint.configs.recommended.map((configuration) => ({
    ...configuration,
    files: ["**/*.ts", "**/*.tsx"],
  })),
);
