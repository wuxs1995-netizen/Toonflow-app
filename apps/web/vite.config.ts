import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { basename } from "node:path";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { defineConfig } from "vite";
import type { UserConfig } from "vite";

const require = createRequire(import.meta.url);
const sfcCompiler = require("vue/compiler-sfc");
const ts = require("typescript");
sfcCompiler.registerTS(() => ts);
import vue from "@vitejs/plugin-vue";
import components from "unplugin-vue-components/vite";
import { ElementPlusResolver } from "unplugin-vue-components/resolvers";
import desktopConfig from "../../electrobun.config.ts";
import postcssConfig from "../../postcss.config.ts";
import { i18nPlugin } from "../../packages/i18n/src/vite.ts";

const serverOrigin = `http://127.0.0.1:${process.env.TOONFLOW_SERVER_PORT || 3000}`;

function canListen(port: number, host: string, ignoreUnsupported = false) {
  return new Promise<boolean>(resolve => {
    const server = createServer();
    server.unref();
    server.once("error", (error: NodeJS.ErrnoException) => {
      resolve(ignoreUnsupported && (error.code === "EAFNOSUPPORT" || error.code === "EADDRNOTAVAIL"));
    });
    server.listen(port, host, () => server.close(() => resolve(true)));
  });
}

async function resolveDevPort() {
  const configured = process.env.TOONFLOW_WEB_PORT;
  if (configured) {
    const port = Number(configured);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("TOONFLOW_WEB_PORT 必须是 1–65535 之间的整数");
    return port;
  }
  // ACT: Windows 动态端口保留段常覆盖 5173，Vite 仅在 EADDRINUSE 时换端口，遇到 EACCES 会直接退出；顺序扫描 5173–6173，均不可用时回退 0 由系统分配。
  for (let port = 5173; port <= 6173; port++) {
    if (await canListen(port, "0.0.0.0") && await canListen(port, "::", true)) return port;
  }
  return 0;
}

export default defineConfig(async ({ command }): Promise<UserConfig> => ({
  css: { postcss: postcssConfig },
  define: {
    "import.meta.env.appVersion": JSON.stringify(desktopConfig.app.version),
  },
  server: {
    ...(command === "serve" ? { port: await resolveDevPort() } : {}),
    proxy: {
      "/mcp": { target: serverOrigin, changeOrigin: false },
      "/a2a": { target: serverOrigin, changeOrigin: false },
      "/api": {
        target: serverOrigin,
        changeOrigin: false,
        configure(proxy) {
          proxy.on("proxyReq", (request, incoming) => {
            request.setHeader("x-toonflow-local-client", ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(incoming.socket.remoteAddress ?? "") ? "1" : "0");
          });
        },
      },
    },
  },
  resolve: {
    alias: [
      { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
      { find: /^shiki$/, replacement: fileURLToPath(new URL("./src/lib/shiki.ts", import.meta.url)) },
    ],
  },
  build: {
    outDir: "../../build/web",
    emptyOutDir: true,
  },
  plugins: [
    {
      name: "externalDependencySourcemaps",
      apply: "serve",
      enforce: "post",
      transform(code, id) {
        if (this.environment.mode !== "dev" || this.environment.config.consumer !== "client"
          || !this.environment.depsOptimizer?.isOptimizedDepFile(id)) return;
        // ACT: Vite 8 的大型内联映射会卡死 Edge DevTools；复用现有 .map 路由，上游修复后移除。
        return { code: `${code}\n//# sourceMappingURL=${basename(id.split("?")[0])}.map`, map: { mappings: "" } };
      },
    },
    i18nPlugin(),
    vue({
      compiler: sfcCompiler,
      script: {
        fs: {
          fileExists: file => existsSync(file) && statSync(file).isFile(),
          readFile: file => readFileSync(file, "utf8"),
          realpath: realpathSync,
        },
      },
    }),
    components({
      globsExclude: ["src/components/settings/panels/**/*Dialog.vue"],
      // ACT: 声明由开发服务生成，避免 dev 与 build 并行抢写同一源码文件。
      dts: command === "serve" ? "src/types/components.d.ts" : false,
      resolvers: [
        ElementPlusResolver(),
        (name) => {
          if (name.startsWith("Icon")) return { name, from: "@tabler/icons-vue" };
        },
      ],
    }),
  ],
}));
