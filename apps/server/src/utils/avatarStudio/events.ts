import type { Request, Response } from "express";

export interface EventHub {
  attach(req: Request, res: Response): void;
  emit(event: string, data: unknown): void;
  clientCount(): number;
  close(): void;
}

export function createEventHub(onClientsChange?: (count: number) => void): EventHub {
  const clients = new Set<Response>();
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  function notifyCount() {
    onClientsChange?.(clients.size);
  }

  function removeClient(res: Response) {
    if (!clients.delete(res)) return;
    if (!clients.size && heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
    notifyCount();
  }

  function ensureHeartbeat() {
    if (heartbeat || !clients.size) return;
    heartbeat = setInterval(() => {
      for (const res of [...clients]) {
        if (res.destroyed || res.writableEnded) {
          removeClient(res);
          continue;
        }
        try {
          res.write(": ping\n\n");
        } catch {
          removeClient(res);
        }
      }
    }, 20_000);
    heartbeat.unref?.();
  }

  function attach(req: Request, res: Response) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(": connected\n\n");
    clients.add(res);
    ensureHeartbeat();
    notifyCount();
    req.on("close", () => removeClient(res));
  }

  function emit(event: string, data: unknown) {
    if (!clients.size) return;
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of [...clients]) {
      if (res.destroyed || res.writableEnded) {
        removeClient(res);
        continue;
      }
      try {
        res.write(payload);
      } catch {
        removeClient(res);
      }
    }
  }

  function close() {
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
    for (const res of clients) {
      try {
        res.end();
      } catch {
        // 忽略关闭错误
      }
    }
    clients.clear();
  }

  return {
    attach,
    emit,
    clientCount: () => clients.size,
    close,
  };
}
