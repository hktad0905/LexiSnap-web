import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/LexiSnap-web/",
  plugins: [react()],
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
