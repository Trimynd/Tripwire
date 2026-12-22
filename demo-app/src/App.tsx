import { useEffect, useState } from "react";

// A small checkout page. Its error handling is DELIBERATELY naive.
// Inject a 402 on /api/checkout with ChaosBridge, click Pay, and watch it break.
// Then ask your AI agent to read the pinned failure and fix this file.

interface Profile {
  name: string;
  plan: string;
}

export function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);

  // Load the signed-in user when the page opens.
  useEffect(() => {
    fetch("/api/profile")
      .then((response) => response.json())
      .then((data: Profile) => setProfile(data));
  }, []);

  // Pay button. BUG: it never checks response.ok, and assumes the body always has an orderId.
  async function pay(): Promise<void> {
    const response = await fetch("/api/checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer demo-token-sk_live_1234567890abcdef", // fake secret: watch it get redacted
      },
      body: JSON.stringify({ plan: "pro" }),
    });
    const data = await response.json();
    setOrderId(data.orderId.toUpperCase());
  }

  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 420, margin: "48px auto", padding: 16 }}>
      <h1>Checkout</h1>
      <p>Signed in as {profile ? `${profile.name} (${profile.plan})` : "..."}</p>
      <p>Pro plan: $49</p>
      <button onClick={() => void pay()} style={{ padding: "8px 16px", fontSize: 16 }}>
        Pay $49
      </button>
      {orderId && <p style={{ color: "green" }}>Thank you! Order {orderId}</p>}
    </main>
  );
}
