import { defineConfig, type Plugin } from "vite";

function haloUiPluginManifest(): Plugin {
  return {
    name: "halo-ui-plugin-manifest",
    generateBundle(_options, bundle) {
      let entry: string | undefined;
      let style: string | undefined;

      for (const output of Object.values(bundle)) {
        if (output.type === "chunk" && output.isEntry) {
          entry = `./${output.fileName}`;
        } else if (output.type === "asset" && output.fileName.endsWith(".css") && !style) {
          style = `./${output.fileName}`;
        }
      }

      if (!entry) {
        throw new Error("halo-ui-plugin-manifest: 未找到入口 JS 产物");
      }

      const manifest: Record<string, string> = { format: "esm", entry };
      if (style) {
        manifest.style = style;
      }

      this.emitFile({
        type: "asset",
        fileName: "ui-plugin.json",
        source: `${JSON.stringify(manifest, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig({
  base: "./",
  define: {
    "process.env.NODE_ENV": "'production'",
  },
  plugins: [haloUiPluginManifest()],
  build: {
    outDir: "ui-plugin/dist",
    emptyOutDir: true,
    cssCodeSplit: true,
    rolldownOptions: {
      input: "src/console/settings.js",
      external: ["vue", "@formkit/core"],
      preserveEntrySignatures: "allow-extension",
      output: {
        format: "es",
        entryFileNames: "main.[hash].js",
        chunkFileNames: "chunks/[name].[hash].js",
        assetFileNames: "assets/[name].[hash][extname]",
      },
    },
  },
});
