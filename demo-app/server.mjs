// A tiny demo shop for trying ChaosBridge. Run: npm run demo, then open http://127.0.0.1:5173
// It uses only Node's built-in http module, so there is nothing to install.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const PORT = 5173;
const HOST = "127.0.0.1";
const indexPath = new URL("./index.html", import.meta.url);

/** Sends a JSON answer. In: the response object, an HTTP status and the data. Out: nothing. */
function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(data));
}

/** Handles one HTTP request: the page, two API endpoints, or 404. In: request, response. Out: a Promise. */
async function handleRequest(request, response) {
  if (request.url === "/api/profile" && request.method === "GET") {
    sendJson(response, 200, { name: "Demo User", plan: "free", credits: 3 });
    return;
  }
  if (request.url === "/api/checkout" && request.method === "POST") {
    sendJson(response, 200, { order: { id: "ord_" + Date.now(), total: 49 } });
    return;
  }
  if (request.url === "/" || request.url === "/index.html") {
    const html = await readFile(indexPath);
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }
  response.writeHead(404, { "Content-Type": "text/plain" });
  response.end("Not found");
}

createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    response.writeHead(500, { "Content-Type": "text/plain" });
    response.end(String(error));
  });
}).listen(PORT, HOST, () => {
  console.log(`Demo shop running at http://${HOST}:${PORT}`);
});
