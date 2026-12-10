import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In production the API lives on Render; VITE_API_URL points at it.
// In dev, /api is proxied to the local server on :8787.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": "http://localhost:8787",
    },
  },
});
