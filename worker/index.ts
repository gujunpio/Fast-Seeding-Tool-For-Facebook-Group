import { createWorkerApp } from "./app";
import type { WorkerBindings } from "./d1Types";

const app = createWorkerApp();

export default {
  async fetch(
    request: Request,
    env: WorkerBindings,
    ctx: { waitUntil(promise: Promise<unknown>): void },
  ): Promise<Response> {
    try {
      return await app.fetch(request, env, ctx as never);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        JSON.stringify({
          event: "unhandled_worker_error",
          path: new URL(request.url).pathname,
          error: message,
        }),
      );
      return Response.json(
        { error: "Lỗi máy chủ nội bộ. Vui lòng thử lại sau." },
        { status: 500 },
      );
    }
  },
};
