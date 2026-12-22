# demo-app/src
A small React checkout page that is used to try ChaosBridge; its error handling is deliberately naive so faults break it visibly.

## App.tsx
The checkout page: loads the signed-in profile, and has a Pay button that calls `/api/checkout`.
Functions: 2
- `App()` → JSX. React component: draws the checkout page and loads the profile when it opens.
- `App.pay()` → Promise<void>. Nested helper: sends the checkout request and shows the order id. It never checks `response.ok`, so it breaks on a fault on purpose.

## main.tsx
Starts the demo React app and puts it into the page's `root` element.
Functions: 0
Only calls `createRoot` and `render`; no functions are defined in this file.
