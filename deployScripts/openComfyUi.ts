import { homedir } from "node:os";
import { join } from "node:path";

const localUrl = "http://127.0.0.1:18190/";
const tunnel = Bun.spawn([
  "ssh", "-N", "-T",
  "-i", join(homedir(), ".ssh", "vastAi"),
  "-o", "IdentitiesOnly=yes",
  "-o", "BatchMode=yes",
  "-o", "ExitOnForwardFailure=yes",
  "-o", "ServerAliveInterval=30",
  "-L", "127.0.0.1:18190:127.0.0.1:18188",
  "-p", "54701", "root@183.89.209.74",
], { stderr: "inherit" });

process.on("SIGINT", () => tunnel.kill());
console.log(`正在连接 ${localUrl}，按 Ctrl+C 停止转发`);
for (let attempt = 0; attempt < 30 && tunnel.exitCode === null; attempt++) {
  await Bun.sleep(500);
  try {
    const response = await fetch(localUrl, { method: "HEAD", signal: AbortSignal.timeout(2000) });
    if (response.ok && tunnel.exitCode === null) {
      Bun.spawn(["explorer.exe", localUrl]);
      break;
    }
  } catch {
    // SSH 认证完成前，本地端口尚未开始监听。
  }
}
process.exitCode = await tunnel.exited;
