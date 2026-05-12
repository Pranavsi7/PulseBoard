/**
 * PulseBoard Demo API
 *
 * A realistic Express API that is instrumented with the PulseBoard SDK.
 * It simulates an e-commerce backend (users, products, orders) with
 * configurable latency spikes and error rates so you can see live data
 * flowing into the PulseBoard dashboard.
 *
 * Env vars:
 *   PORT                — HTTP port (default 5001)
 *   PULSEBOARD_API_KEY  — Your project's API key from PulseBoard
 *   PULSEBOARD_ENDPOINT — PulseBoard ingest URL (default: http://localhost:4000/api/ingest)
 *   SPIKE_PROBABILITY   — 0-1 chance of a slow response (default 0.05)
 *   ERROR_PROBABILITY   — 0-1 chance of a 500 error (default 0.02)
 */

import express, { Request, Response, NextFunction } from "express";

const app = express();
app.use(express.json());

const PORT = parseInt(process.env.PORT ?? "5001", 10);
const API_KEY = process.env.PULSEBOARD_API_KEY ?? "";
const PULSEBOARD_ENDPOINT =
  process.env.PULSEBOARD_ENDPOINT ?? "http://localhost:4000/api/ingest";
const SPIKE_PROB = parseFloat(process.env.SPIKE_PROBABILITY ?? "0.05");
const ERROR_PROB = parseFloat(process.env.ERROR_PROBABILITY ?? "0.02");

// ─── PulseBoard SDK (inline for zero-dep demo) ────────────────────────────────

interface TracePayload {
  route: string;
  method: string;
  statusCode: number;
  latency: number;
  timestamp: string;
}

async function sendTrace(trace: TracePayload) {
  if (!API_KEY) return;
  try {
    await fetch(PULSEBOARD_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": API_KEY,
      },
      body: JSON.stringify({ traces: [trace] }),
    });
  } catch {
    // Non-blocking — don't crash the demo API if PulseBoard is unavailable
  }
}

// ─── Instrumentation Middleware ────────────────────────────────────────────────

function instrument(req: Request, res: Response, next: NextFunction) {
  const start = Date.now();

  res.on("finish", () => {
    const latency = Date.now() - start;
    // Normalize dynamic route params (e.g. /users/123 → /users/:id)
    const route = req.route?.path
      ? `${req.baseUrl ?? ""}${req.route.path}`
      : req.path;

    sendTrace({
      route,
      method: req.method,
      statusCode: res.statusCode,
      latency,
      timestamp: String(start),
    });
  });

  next();
}

app.use(instrument);

// ─── Simulated Helpers ─────────────────────────────────────────────────────────

function randomDelay(base: number): Promise<void> {
  const spike = Math.random() < SPIKE_PROB;
  const delay = spike ? base * 8 + Math.random() * 500 : base + Math.random() * base;
  return new Promise((r) => setTimeout(r, delay));
}

function maybeError(res: Response): boolean {
  if (Math.random() < ERROR_PROB) {
    res.status(500).json({ error: "internal_server_error" });
    return true;
  }
  return false;
}

const users = [
  { id: "1", name: "Alice Chen", email: "alice@example.com", tier: "pro" },
  { id: "2", name: "Bob Smith", email: "bob@example.com", tier: "free" },
  { id: "3", name: "Carol Davis", email: "carol@example.com", tier: "enterprise" },
];

const products = [
  { id: "p1", name: "Laptop Pro 16", price: 2499, stock: 12 },
  { id: "p2", name: "Mechanical Keyboard", price: 149, stock: 87 },
  { id: "p3", name: "4K Monitor", price: 799, stock: 34 },
  { id: "p4", name: "Wireless Mouse", price: 59, stock: 210 },
];

// ─── Routes ───────────────────────────────────────────────────────────────────

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "pulseboard-demo-api", ts: Date.now() });
});

app.get("/api/users", async (_req, res) => {
  await randomDelay(20);
  if (maybeError(res)) return;
  res.json({ users, total: users.length });
});

app.get("/api/users/:id", async (req, res) => {
  await randomDelay(15);
  if (maybeError(res)) return;
  const user = users.find((u) => u.id === req.params.id);
  if (!user) return void res.status(404).json({ error: "not_found" });
  res.json(user);
});

app.get("/api/products", async (_req, res) => {
  await randomDelay(30);
  if (maybeError(res)) return;
  res.json({ products, total: products.length });
});

app.get("/api/products/:id", async (req, res) => {
  await randomDelay(20);
  if (maybeError(res)) return;
  const product = products.find((p) => p.id === req.params.id);
  if (!product) return void res.status(404).json({ error: "not_found" });
  res.json(product);
});

app.post("/api/orders", async (req, res) => {
  await randomDelay(80);
  if (maybeError(res)) return;
  const { userId, productId, quantity = 1 } = req.body;
  if (!userId || !productId) {
    return void res.status(400).json({ error: "userId and productId are required" });
  }
  res.status(201).json({
    orderId: `ord_${Date.now()}`,
    userId,
    productId,
    quantity,
    status: "pending",
    createdAt: new Date().toISOString(),
  });
});

app.get("/api/search", async (req, res) => {
  await randomDelay(120); // Search is intentionally slower
  if (maybeError(res)) return;
  const q = (req.query.q as string)?.toLowerCase() ?? "";
  const results = products.filter(
    (p) => p.name.toLowerCase().includes(q) || q === "",
  );
  res.json({ query: q, results, total: results.length });
});

app.post("/api/auth/login", async (req, res) => {
  await randomDelay(50);
  if (maybeError(res)) return;
  const { email } = req.body;
  if (!email) return void res.status(400).json({ error: "email required" });
  const user = users.find((u) => u.email === email);
  if (!user) return void res.status(401).json({ error: "invalid_credentials" });
  res.json({ token: `demo_${Buffer.from(email).toString("base64")}`, user });
});

app.get("/api/checkout/cart/:userId", async (req, res) => {
  await randomDelay(40);
  if (maybeError(res)) return;
  res.json({
    userId: req.params.userId,
    items: [
      { product: products[0], quantity: 1 },
      { product: products[3], quantity: 2 },
    ],
    subtotal: products[0].price + products[3].price * 2,
  });
});

// ─── Traffic Simulator ─────────────────────────────────────────────────────────
// Fires internal requests so the demo generates ongoing traffic

const DEMO_ROUTES = [
  () => fetch(`http://localhost:${PORT}/api/users`),
  () => fetch(`http://localhost:${PORT}/api/products`),
  () => fetch(`http://localhost:${PORT}/api/search?q=key`),
  () => fetch(`http://localhost:${PORT}/api/users/1`),
  () => fetch(`http://localhost:${PORT}/api/products/p1`),
  () =>
    fetch(`http://localhost:${PORT}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: "1", productId: "p2", quantity: 1 }),
    }),
  () =>
    fetch(`http://localhost:${PORT}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "alice@example.com" }),
    }),
];

function startTrafficSimulator() {
  if (!API_KEY) {
    console.log("[demo] No PULSEBOARD_API_KEY set — traffic simulator disabled");
    return;
  }
  console.log("[demo] Traffic simulator active — generating synthetic load...");

  setInterval(async () => {
    const route = DEMO_ROUTES[Math.floor(Math.random() * DEMO_ROUTES.length)];
    try {
      await route();
    } catch {
      // ignore
    }
  }, 2000);
}

// ─── Start ────────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`[demo] PulseBoard Demo API running on :${PORT}`);
  console.log(`[demo] Ingest endpoint: ${PULSEBOARD_ENDPOINT}`);
  if (!API_KEY) {
    console.log("[demo] WARNING: PULSEBOARD_API_KEY not set — traces won't be sent");
  }
  startTrafficSimulator();
});
