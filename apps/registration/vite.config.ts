import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

export default defineConfig({
  base: "/",
  build: { assetsDir: "pocket-setup-assets" },
  plugins: [reactRouter()],
});
