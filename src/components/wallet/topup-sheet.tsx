import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { orderStatusLabel, readOrders, type LocalOrder } from "@/lib/handoff";
import { getOrderStatuses } from "@/lib/handoff.functions";
import { BridgeTopUpSheet } from "./bridge-topup-sheet";
import { SeedsSellersPanel } from "./seeds-sellers-panel";

/**
 * Top up: two ways to get TSD into this wallet.
 *  1. Buy it from a person on Seeds (the trade happens on Seeds; this wallet
 *     only shows sellers and hands over its own receiving address on tap).
 *  2. Send stablecoins through the TSD bridge.
 * Bank top-ups through a payments partner were removed. Orders already placed
 * that way stay listed below so their status page remains reachable.
 */
export function TopUpSheet({
  open,
  onOpenChange,
  address,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  address: string | null;
}) {
  const fetchStatuses = useServerFn(getOrderStatuses);
  const [bridgeOpen, setBridgeOpen] = useState(false);
  const [history, setHistory] = useState<LocalOrder[]>([]);
  const [liveStatus, setLiveStatus] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    const mine = readOrders()
      .filter((o) => o.side === "buy")
      .slice(0, 5);
    setHistory(mine);
    if (mine.length > 0) {
      fetchStatuses({ data: { references: mine.map((o) => o.reference) } })
        .then((r) => setLiveStatus(r.statuses))
        .catch(() => undefined);
    }
  }, [open, fetchStatuses]);

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" className="max-h-[92vh] overflow-y-auto rounded-t-3xl">
          <SheetHeader className="text-left">
            <SheetTitle className="font-display uppercase">Top up</SheetTitle>
            <SheetDescription>
              Buy TSD from a person on Seeds, or send stablecoins. Either way it lands in this
              self-custody wallet.
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-4 pb-8 pt-2">
            {open && <SeedsSellersPanel key={`seeds-${address}`} address={address} />}

            <Button
              variant="secondary"
              className="h-12 w-full rounded-full"
              onClick={() => {
                onOpenChange(false);
                setBridgeOpen(true);
              }}
            >
              Stablecoins (USDC or PYUSD)
            </Button>

            <p className="text-xs text-muted-foreground">
              CryptoPOP never holds your crypto or your bank details.
            </p>

            {history.length > 0 && (
              <div className="space-y-2">
                <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                  Earlier bank top ups
                </p>
                <div className="space-y-2">
                  {history.map((o) => {
                    const s = orderStatusLabel(liveStatus[o.reference] ?? o.status);
                    return (
                      <Link
                        key={o.reference}
                        to="/wallet/order/$id"
                        params={{ id: o.reference }}
                        onClick={() => onOpenChange(false)}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-white/12 bg-white/5 px-4 py-3"
                      >
                        <span className="min-w-0">
                          <span className="block font-display text-base">
                            ${o.usd.toFixed(2)} {o.asset}
                          </span>
                          <span className="block truncate font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                            {new Date(o.createdAt).toLocaleDateString()} · {o.reference}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest ${
                            s.tone === "ok"
                              ? "border-primary/40 bg-primary/10 text-primary"
                              : s.tone === "bad"
                                ? "border-destructive/40 bg-destructive/10 text-destructive"
                                : "border-amber-400/40 bg-amber-400/10 text-amber-300"
                          }`}
                        >
                          {s.label}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
      <BridgeTopUpSheet open={bridgeOpen} onOpenChange={setBridgeOpen} address={address} />
    </>
  );
}
