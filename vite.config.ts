import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

function getTopLevelPackageName(id: string) {
  const nodeModulesToken = `${path.sep}node_modules${path.sep}`;
  const nodeModulesIndex = id.lastIndexOf(nodeModulesToken);

  if (nodeModulesIndex === -1) {
    return null;
  }

  const packagePath = id.slice(nodeModulesIndex + nodeModulesToken.length);
  const packageSegments = packagePath.split(/[\\/]/).filter(Boolean);
  if (packageSegments.length === 0) {
    return null;
  }

  if (packageSegments[0].startsWith("@") && packageSegments.length > 1) {
    return `${packageSegments[0]}-${packageSegments[1]}`;
  }

  return packageSegments[0];
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) {
            return undefined;
          }

          if (id.includes("react-pdf")) {
            return "vendor-react-pdf";
          }

          if (id.includes("recharts")) {
            return "vendor-charts";
          }

          if (id.includes("@radix-ui") || id.includes("vaul") || id.includes("embla-carousel")) {
            return "vendor-ui";
          }

          if (id.includes("lucide-react")) {
            return "vendor-icons";
          }

          if (id.includes("react-hook-form") || id.includes("@hookform") || id.includes("zod")) {
            return "vendor-forms";
          }

          if (id.includes("date-fns")) {
            return "vendor-dates";
          }

          if (id.includes("@supabase")) {
            return "vendor-supabase";
          }

          if (id.includes("react-router") || id.includes("@tanstack/react-query")) {
            return "vendor-routing";
          }

          if (id.includes("framer-motion")) {
            return "vendor-motion";
          }

          if (id.includes("react") || id.includes("scheduler")) {
            return "vendor-react";
          }

            const packageName = getTopLevelPackageName(id);
            if (!packageName) {
              return "vendor-misc";
            }

            return `vendor-${packageName.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
        },
      },
    },
  },
}));
