import {
  createStart,
  createCsrfMiddleware,
  createMiddleware,
} from "@tanstack/react-start";
import { renderErrorPage } from "./lib/error-page";

// Server-function RPC errors must be serialized by TanStack Start (seroval).
// Wrapping them in an HTML Response breaks client-side deserialization and
// crashes the route boundary, so only router/SSR requests use this wrapper.
const errorMiddleware = createMiddleware().server(
  async ({ next, handlerType }) => {
    if (handlerType === "serverFn") return next();
    try {
      return await next();
    } catch (error) {
      if (error != null && typeof error === "object" && "statusCode" in error) {
        throw error;
      }
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
);

const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  functionMiddleware: [],
  requestMiddleware: [errorMiddleware, csrfMiddleware],
}));
