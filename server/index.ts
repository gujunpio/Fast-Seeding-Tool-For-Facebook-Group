import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { openAppDatabase } from "./db";

const port = Number.parseInt(process.env.PORT ?? "3000", 10) || 3000;
const dataDir = resolve(process.cwd(), process.env.DATA_DIR ?? ".data");
const distDir = resolve(process.cwd(), "dist");

const db = openAppDatabase(dataDir);
const app = createApp({ db, dataDir, distDir });

function getLanUrls(listenPort: number): string[] {
  const nets = networkInterfaces();
  const urls: string[] = [];
  for (const list of Object.values(nets)) {
    for (const net of list ?? []) {
      if (net.family === "IPv4" && !net.internal) {
        urls.push(`http://${net.address}:${listenPort}`);
      }
    }
  }
  return urls;
}

serve(
  {
    fetch: app.fetch,
    port,
    hostname: "0.0.0.0",
  },
  () => {
    const lanUrls = getLanUrls(port);
    console.log("====================================================");
    console.log("  Trợ lý đăng tin tuyển dụng — Team WebApp Server");
    console.log(`  Truy cập trên máy này : http://localhost:${port}`);
    for (const url of lanUrls) {
      console.log(`  Truy cập trong mạng LAN: ${url}`);
    }
    console.log("  Tài khoản Admin mặc định: admin / admin123");
    console.log("====================================================");
  },
);
