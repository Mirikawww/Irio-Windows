import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "icons", test: /node_modules[\\/]@lobehub[\\/]icons[\\/]/, maxSize: 400_000 },
            { name: "editor", test: /node_modules[\\/](@mdxeditor|@lexical|lexical|@codemirror|@lezer|@radix-ui|@floating-ui|@internationalized|@react-aria|@react-stately)[\\/]/, maxSize: 400_000 },
            { name: "markdown", test: /node_modules[\\/](katex|react-markdown|remark-|rehype-|unified|micromark|mdast|hast|vfile|unist|@shikijs|shiki|lowlight)[\\/]/, maxSize: 400_000 },
          ],
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
