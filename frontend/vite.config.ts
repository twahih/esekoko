import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import brand from "../esekoko-brand/brand.json";

const apiTarget = process.env.ISOKO_PREVIEW_API_TARGET ?? "http://127.0.0.1:8000";

const manifest = JSON.stringify({
  name: brand.name,
  short_name: brand.name,
  start_url: "/",
  display: "standalone",
  background_color: "#FFFFFF",
  theme_color: brand.themeColor,
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
});

function appManifest(): Plugin {
  return {
    name: "esekoko-manifest",
    transformIndexHtml(html) {
      return html.replace("<html>", `<html lang="${brand.defaultLocale}">`);
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url !== "/manifest.webmanifest") {
          next();
          return;
        }
        response.setHeader("Content-Type", "application/manifest+json");
        response.end(manifest);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: manifest });
    },
  };
}

export default defineConfig({
  plugins: [react(), appManifest()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@esekoko-brand": fileURLToPath(new URL("../esekoko-brand", import.meta.url)),
    },
  },
  publicDir: "../esekoko-brand/logo",
  server: {
    fs: { allow: [fileURLToPath(new URL("..", import.meta.url))] },
    proxy: {
      "/api": { target: apiTarget, changeOrigin: true },
      "/legacy": {
        target: apiTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/legacy/, "") || "/",
      },
      "/static": { target: apiTarget, changeOrigin: true },
      "/brand-logo": { target: apiTarget, changeOrigin: true },
      "/brand-assets": { target: apiTarget, changeOrigin: true },
    },
  },
});
