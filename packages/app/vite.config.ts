import { defineConfig } from "vite";
import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";

const staticBuild = process.env["MESSENGER_STATIC"] === "1";
export default defineConfig({
  plugins: [
    tailwind(),
    tanstackStart({
      prerender: { enabled: staticBuild, crawlLinks: false },
      pages: [{ path: "/" }],
    }),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  resolve: { tsconfigPaths: true },
  ...(staticBuild && { preview: { host: "127.0.0.1" } }),
  worker: { format: "es" },
  optimizeDeps: { include: ["livekit-client"], exclude: ["@sqlite.org/sqlite-wasm"] },
});
