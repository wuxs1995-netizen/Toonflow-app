import { createServer, ServerResponse } from "node:http";
import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import type { Duplex } from "node:stream";

const hostname = "chargers-shares-worth-flights.trycloudflare.com";
const token = process.env.COMFY_PROXY_TOKEN;
const localHosts = new Set(["127.0.0.1:18190", "localhost:18190"]);

function forward(req: IncomingMessage, res: ServerResponse, socket?: Duplex, head?: Buffer) {
  const { host, origin } = req.headers;
  if (!host || !localHosts.has(host) || (origin && origin !== `http://${host}`)) {
    res.writeHead(403).end();
    return;
  }
  const headers = { ...req.headers, host: hostname };
  if (token) headers.authorization = `Bearer ${token}`;
  if (headers.origin) headers.origin = `https://${hostname}`;
  const upstream = request({ hostname, method: req.method, path: req.url, headers }, (reply) => {
    res.writeHead(reply.statusCode ?? 502, reply.headers);
    reply.on("error", () => res.destroy());
    reply.pipe(res);
  });
  upstream.on("error", () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502).end("Cloudflare connection failed");
  });
  res.on("close", () => upstream.destroy());
  if (socket) {
    upstream.on("upgrade", (reply, remote, initial) => {
      res.detachSocket(socket);
      socket.on("error", () => remote.destroy());
      remote.on("error", () => socket.destroy());
      socket.on("close", () => remote.destroy());
      remote.on("close", () => socket.destroy());
      socket.write("HTTP/1.1 101 Switching Protocols\r\n");
      for (let i = 0; i < reply.rawHeaders.length; i += 2) {
        socket.write(`${reply.rawHeaders[i]}: ${reply.rawHeaders[i + 1]}\r\n`);
      }
      socket.write("\r\n");
      socket.write(initial);
      if (head) remote.write(head);
      remote.pipe(socket).pipe(remote);
    });
    upstream.end();
  } else {
    req.pipe(upstream);
  }
}

const server = createServer((req, res) => forward(req, res));
server.on("upgrade", (req, socket, head) => {
  const res = new ServerResponse(req);
  res.assignSocket(socket);
  res.on("finish", () => socket.end());
  forward(req, res, socket, head);
});
server.listen(18190, "127.0.0.1");
