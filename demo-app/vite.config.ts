import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// A tiny fake backend, built into the dev server so the demo needs nothing else.
// POST /api/checkout -> creates an order.  GET /api/profile -> the signed-in user.
function demoApi(): Plugin {
  return {
    name: "demo-api",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const sendJson = (data: unknown): void => {
          response.setHeader("Content-Type", "application/json");
          response.end(JSON.stringify(data));
        };
        if (request.url?.startsWith("/api/checkout") && request.method === "POST") {
          sendJson({ orderId: "ord_1042", total: 49 });
        } else if (request.url?.startsWith("/api/profile") && request.method === "GET") {
          sendJson({ name: "Ada Lovelace", plan: "free" });
        } else {
          next();
        }
      });
    },
  };
}

export default defineConfig({ plugins: [react(), demoApi()], server: { port: 5173, host: "127.0.0.1" } });
