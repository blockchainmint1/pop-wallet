/**
 * Bank top-up orders placed before that option was removed (client-safe).
 * Nothing here creates an order any more: these are the records an earlier
 * version saved on this device, kept so their status page stays reachable.
 */

/* ---------- device-local order records ---------- */

export type LocalOrder = {
  reference: string;
  side: "buy" | "sell";
  status: string;
  usd: number;
  feeUsd: number;
  settlementUsd: number;
  asset: string;
  chain: string;
  address: string | null;
  name: string;
  email: string;
  checkoutUrl: string | null;
  registered: boolean;
  createdAt: number;
};

const KEY = "cryptopop.orders.v1";

export function readOrders(): LocalOrder[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as LocalOrder[]) : [];
  } catch {
    return [];
  }
}

export function findOrder(reference: string): LocalOrder | null {
  return readOrders().find((o) => o.reference === reference) ?? null;
}

export function orderStatusLabel(status: string): { label: string; tone: "ok" | "warn" | "bad" } {
  switch (status) {
    case "completed":
    case "settled":
    case "delivered":
      return { label: "Completed", tone: "ok" };
    case "failed":
    case "cancelled":
    case "canceled":
      return { label: status === "failed" ? "Failed" : "Cancelled", tone: "bad" };
    case "not_registered":
      return { label: "Not started", tone: "warn" };
    default:
      return { label: "Processing", tone: "warn" };
  }
}
