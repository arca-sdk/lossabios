import { defineConfig } from "nitro";

export default defineConfig({
  $development: {
    routeRules: {
      "/": {
        redirect: "/menu",
      },
    },
  },
});
