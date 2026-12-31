import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { apiPlugin } from "./server/api";
export default defineConfig({
  plugins: [react(), apiPlugin()],
  server: {
    host: "127.0.0.1",
    strictPort: false,
    // Serve only the shared bot mail types and validators from the sibling plugin.
    fs: { allow: [".", "../rendering", "../plugins/bot-mail/shared"] },
    allowedHosts: ["localhost"],
  },
  preview: {
    host: "127.0.0.1",
    strictPort: false,
    allowedHosts: ["localhost"],
  },
  // ES module workers: the GitHub tab's diff highlighter (@pierre/diffs) loads its languages on demand.
  worker: { format: "es" },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      // The app at /, its landing page at /landing/, the macOS app's screen capture send panel at /capture.html.
      input: {
        app: fileURLToPath(new URL("index.html", import.meta.url)),
        capture: fileURLToPath(new URL("capture.html", import.meta.url)),
        landing: fileURLToPath(new URL("landing/index.html", import.meta.url)),
      },
      output: {
        // Keep the compiled program cacheable across unrelated React edits.
        manualChunks(id) {
          if (id.endsWith("/.blood/engine.ts") || id.endsWith("/src/engine/bridge.ts")) return "kiteford-engine";
        },
        // Interface sounds (src/sounds.ts) keep their set in the name:
        // assets/sounds/galaxy-select-<hash>.wav.
        assetFileNames: (asset) => {
          const source = asset.originalFileNames?.[0] ?? "";
          const sound = source.match(/art\/audio\/(\w+)\/([\w-]+)\.wav$/);
          return sound
            ? `assets/sounds/${sound[1]}-${sound[2]}-[hash][extname]`
            : "assets/[name]-[hash][extname]";
        },
      },
    },
  },
});
