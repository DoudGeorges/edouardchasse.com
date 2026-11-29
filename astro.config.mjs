import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://edouardchasse.com",
  output: "static",
  trailingSlash: "always",
  prefetch: { prefetchAll: false, defaultStrategy: "hover" },
  devToolbar: { enabled: false },
  build: { format: "directory" },
  vite: { build: { chunkSizeWarningLimit: 850 } },
});
