import { defineConfig, type Plugin } from "vite-plus";
import manifest from "./manifest.ts";
import { renderBar } from "./src/build/manifest.ts";

function barArtifact(): Plugin {
  return {
    name: "bar-artifact",
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((item) => item.type === "chunk");
      const entry = chunks[0];
      if (chunks.length !== 1 || !entry?.isEntry) {
        this.error("Build the dashboard as one Worker chunk.");
      }
      const source = renderBar(manifest, entry.code);
      delete bundle[entry.fileName];
      this.emitFile({ type: "asset", fileName: `${manifest.id}.bar`, source });
    },
  };
}

export default defineConfig({
  plugins: [barArtifact()],
  build: {
    target: "es2022",
    minify: false,
    rolldownOptions: {
      external: ["destr", "es-toolkit", "pretty-bytes", "ufo", "vue"],
      output: {
        paths: {
          destr: "https://esm.sh/destr@2.0.5?bundle&target=es2022",
          "es-toolkit": "https://esm.sh/es-toolkit@1.53.1?bundle&target=es2022",
          "pretty-bytes": "https://esm.sh/pretty-bytes@7.2.0?bundle&target=es2022",
          ufo: "https://esm.sh/ufo@1.6.4?bundle&target=es2022",
          vue: "https://esm.sh/vue@3.5.46?bundle&target=es2022",
        },
      },
    },
    lib: { entry: "src/index.ts", formats: ["es"], fileName: "worker" },
  },
  fmt: {
    sortImports: { newlinesBetween: false },
    sortTailwindcss: {},
    ignorePatterns: ["dist/**", "AGENTS.md", "LICENSE"],
  },
  lint: {
    plugins: ["unicorn", "typescript", "oxc", "react", "promise", "import", "jsx-a11y", "vitest"],
    categories: { correctness: "error" },
    rules: { "import/no-cycle": "error", "typescript/return-await": "error" },
    options: {
      typeAware: true,
      typeCheck: true,
      denyWarnings: true,
      reportUnusedDisableDirectives: "error",
    },
    ignorePatterns: ["dist/**"],
  },
  test: {
    include: ["tests/**/*.test.ts"],
    restoreMocks: true,
  },
});
