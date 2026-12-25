import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Copy, Loader2, Sparkles } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { useWallet } from "@/lib/wallet/wallet-context";
import { derivePrivateKey } from "@/lib/wallet/sign";
import { signTxcMessage } from "@/lib/wallet/txc-message";
import { getTsdDepositAddress, getTsdReceivingNonce } from "@/lib/tsd-receiving.functions";
import { accountFor, feeLabel, networkNames, receivingMessage, type ReceivingReady } from "@/lib/tsd-receiving";
import { AFTER_SENDING } from "./topup-guides";

/**
 * Deposit addresses already fetched since the page loaded, by wallet address, so
 * reopening the sheet doesn't ask the bridge again. Held in memory only: it is never
 * written to the device, and a reload asks the bridge afresh.
 */
const fetched = new Map<string, ReceivingReady>();

const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/**
 * This wallet's permanent TSD deposit address. No sign-in: the wallet signs a
 * receiving-only registration for its own address on this device, and TSD Bridge
 * answers with the address to send USDC to.
 *
 * `account` is the one confirmed address for the wallet on screen; the panel and the
 * how-to-send guides both read it, so they cannot disagree about what is supported.
 */
export function useDepositAddress(address: string | null) {
  const wallet = useWallet();
  const nonceFn = useServerFn(getTsdReceivingNonce);
  const registerFn = useServerFn(getTsdDepositAddress);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [shown, setShown] = useState<ReceivingReady | null>(null);
  // Only ever an address that was fetched for the wallet on screen right now.
  const account = accountFor(address, [shown, address ? fetched.get(address) : null]);

  async function show() {
    if (!address || !wallet.mnemonic || wallet.status !== "unlocked" || wallet.address !== address) {
      setNote("Unlock your wallet first."); return;
    }
    setBusy(true); setNote(null);
    let key: Uint8Array | null = null;
    try {
      const n = await nonceFn();
      if (!("nonce" in n)) { setNote(n.reason); return; }
      key = derivePrivateKey(wallet.mnemonic);
      const signature = signTxcMessage(key, receivingMessage({ destination: address, nonce: n.nonce, issuedAt: n.issuedAt }));
      const r = await registerFn({ data: { address, nonce: n.nonce, issuedAt: n.issuedAt, signature } });
      if (r.status !== "ready") { setNote(r.reason); return; }
      if (r.destination !== address) { setNote("TSD Bridge sent something unexpected. Don't send funds. Try again later."); return; }
      fetched.set(address, r); setShown(r);
    } catch {
      setNote("Something went wrong. Try again.");
    } finally { key?.fill(0); setBusy(false); }
  }

  return { account, busy, note, show };
}

export function DepositAddressPanel({ account, busy, note, onShow }: {
  account: ReceivingReady | null; busy: boolean; note: string | null; onShow: () => void;
}) {
  if (account) {
    const networks = networkNames(account.networks);
    return <div className="space-y-3 rounded-2xl border border-primary/40 bg-card p-4" data-testid="tsd-receiving-ready">
      <p className="font-display text-xl uppercase">Your TSD deposit address</p>
      <p className="text-muted-foreground">Send <strong>USDC</strong> on <strong>{networks}</strong> to this address. It arrives in this wallet as TSD.</p>
      <div className="flex justify-center rounded-xl bg-foreground p-3"><QRCodeSVG value={account.depositAddress} size={168} /></div>
      <button type="button" className="w-full break-all rounded-xl border border-border p-3 text-left font-mono text-sm" data-testid="tsd-receiving-address"
        onClick={async () => { try { await navigator.clipboard.writeText(account.depositAddress); toast.success("Address copied"); } catch { toast.error("Couldn't copy. Select the address and copy it."); } }}>
        {account.depositAddress} <Copy className="ml-1 inline h-3 w-3" />
      </button>
      <p className="text-sm text-muted-foreground">Minimum {usd(account.minUsd)} · maximum {usd(account.maxUsd)} per deposit · {feeLabel(account.feeBps)}.</p>
      <p className="text-sm text-destructive">USDC on {networks} only. Other coins or networks may not be recoverable.</p>
      <p className="text-sm text-muted-foreground" data-testid="tsd-receiving-after">{AFTER_SENDING}</p>
      <p className="text-xs text-muted-foreground">This address is yours to keep and reuse. TSD is delivered to <span className="break-all font-mono">{account.destination}</span>.</p>
    </div>;
  }

  return <div className="space-y-3 rounded-2xl border border-primary/40 bg-card p-4" data-testid="tsd-receiving-idle">
    <p className="flex items-center gap-2 font-display text-xl uppercase"><Sparkles className="h-4 w-4 text-primary" /> Your deposit address</p>
    <p className="text-muted-foreground">Get a permanent address for this wallet. Stablecoins sent to it arrive here as TSD. No account or sign-in needed.</p>
    <p className="text-muted-foreground">We'll show which coin and network it takes once TSD Bridge confirms them. Don't send anything before then.</p>
    <p className="text-xs text-muted-foreground">Your wallet signs a receiving-only registration on this device. It can't spend or move anything.</p>
    {note && <p role="status" className="rounded-lg bg-muted p-3 text-muted-foreground">{note}</p>}
    <Button className="min-h-12 w-full rounded-full" disabled={busy} onClick={onShow}>
      {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{busy ? "Getting your address…" : "Show my deposit address"}
    </Button>
  </div>;
}
