import { defineConfig } from "cypress";

export default defineConfig({
  projectId: 'biyitc',
  allowCypressEnv: false,

  e2e: {
    // Front servi par `vite preview` (CI) ou `npm run dev` ; autre port : CYPRESS_APP_URL
    baseUrl: process.env.CYPRESS_APP_URL || "http://localhost:5173",
    setupNodeEvents() {
      // implement node event listeners here
    },
  },
});
