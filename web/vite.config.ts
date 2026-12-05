import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [
    tailwindcss(),
    {
      name: "load-workspace-settings",
      apply: "build",
      transformIndexHtml(_html, { path, bundle }) {
        if (path !== "/index.html" || !bundle) return [];
        // Register the complete Settings module graph while this release still serves it.
        // The existing import URL also stays valid for tabs opened before this change.
        const settings = Object.values(bundle).find(
          (item) => item.type === "chunk" && item.facadeModuleId?.endsWith("/web/settings.tsx"),
        );
        if (!settings) throw Error("Cannot find the Settings entry in the workspace build");
        return [
          {
            tag: "script",
            attrs: { type: "module", crossorigin: true, src: "/" + settings.fileName },
            injectTo: "head-prepend",
          },
        ];
      },
    },
  ],
  environments: {
    client: {
      build: { rolldownOptions: { input: { app: "index.html", protected: "protected.html" } } },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "framework",
              test: /\/node_modules\/(?:react|react-dom|scheduler|@tanstack)\//,
            },
          ],
        },
      },
      onLog(level, log, handler) {
        // React Server Component directives have no effect in a browser-only bundle.
        if (log.code !== "MODULE_LEVEL_DIRECTIVE") handler(level, log);
      },
    },
  },
});
