# demo-app
A tiny demo shop built on Node's built-in http module with no dependencies, with deliberately naive error handling, used to try ChaosBridge.

Run: `npm run demo`, then open http://127.0.0.1:5173

## server.mjs
Serves the demo page and two fake API endpoints (`/api/profile` and `/api/checkout`) on 127.0.0.1:5173, and returns 404 for anything else.
Functions: 2
- `sendJson(response, status, data)` → nothing. Writes a JSON answer with the given HTTP status.
- `handleRequest(request, response)` → Promise. Answers one request with the page, one of the two API endpoints, or a 404.

## index.html
The demo shop page with a profile card and a buy button. Its inline script has the naive error handling on purpose: it does not check status codes, so a faked error leaves the page stuck.
Functions: 2
- `loadProfile()` → nothing. Loads the profile with XMLHttpRequest and shows it; it does not check the status.
- `checkout()` → Promise. Buys the plan with fetch and shows the order id; it does not check response.ok.
