import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import coin from "@/assets/cryptopop-coin.png";
import {
  claimSendReward,
  reportNectarStickerPaid,
  sendRewardMessage,
  getNectarInvoice,
  selectNectarTsd,
  lookupNectarSticker,
  lookupNectarQr,
  startNectarSticker,
} from "@/lib/nectarpay.functions";
import { isPaidStatus, nectarReceiptUrl, type NectarInvoice } from "@/lib/nectarpay";
import { prepareSend, prepareSplitSend, broadcastSignedTx } from "@/lib/send.functions";
import { giveSplitOutcome, noSplitNote, type giveSplitFor } from "@/lib/give/split-rule";
import { CHOSEN_CHARITY_KEY, parseSignedCauses, parseSignedProgramAddress, type Charity } from "@/lib/give/charities";
import { getSignedCauses } from "@/lib/give/causes.functions";
import { getGiveRecipient } from "@/lib/give/recipient.functions";
import { ownerEnvelope } from "@/lib/wallet/nfc-cards";
import { reservedOutpoints, reserveOutpoints } from "@/lib/wallet/spent-outpoints";
import { validateSend, validateSplitSend } from "@/lib/wallet/transaction-policy";
import { deriveTxcAddress, deriveLegacyTxcAddress } from "@/lib/wallet";
import { derivePrivateKey, derivePrivateKeyAtPath, signPsbt, signSplitPsbt } from "@/lib/wallet/sign";
import { approvePayment, notApprovedMessage } from "@/lib/wallet/payment-approval";
import { rewardKeyPath } from "@/lib/wallet/reward-key";
import { signTxcMessage } from "@/lib/wallet/txc-message";
import { saveTxLabel, updateReceipt } from "@/lib/wallet/tx-labels";
import { getCheckoutRewards, payWithRewards } from "@/lib/store-rewards.functions";
import { redeemMessage, type InvoiceRewardOptions, type RewardKind } from "@/lib/store-rewards";
import type { SendSource } from "./send-sheet";
import { popFireworks, shopNameSize } from "@/lib/wallet/fireworks";

/** A store checkout: a NectarPay invoice link, or a store's plain pay code (address + amount + name). */
export type StoreRequest =
  | { invoiceId: string; nonce: string | null }
  | { direct: { to: string; amount: number | null; merchant: string | null; memo: string | null } }
  | { sticker: { code: string } }
  | { qr: { invoiceId: string | null; to: string; amount: number | null; merchant: string | null; memo: string | null } };

type Stage = "loading" | "review" | "paying" | "waiting" | "paid" | "error";

function money(n: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

export function NectarPaySheet({
  request,
  onClose,
  address,
  sources,
  mnemonic,
  tsdBalance,
  onPaid,
  onSwitch,
}: {
  request: StoreRequest | null;
  onClose: () => void;
  address: string | null;
  sources: SendSource[];
  mnemonic: string | null;
  tsdBalance: number | null;
  onPaid: () => void;
  /** Replace the request (a register QR that turns out to be a sticker, or an unknown plain code). */
  onSwitch?: (r: StoreRequest) => void;
}) {
  const fetchInvoice = useServerFn(getNectarInvoice);
  const selectTsd = useServerFn(selectNectarTsd);
  const lookupSticker = useServerFn(lookupNectarSticker);
  const startSticker = useServerFn(startNectarSticker);
  const stickerBill = useRef<{ code: string; amount: number; id: string; address: string; tsdAmount: number; egiving: NectarInvoice["egiving"] } | null>(null);
  const claimByTx = useServerFn(claimSendReward);
  const lookupQr = useServerFn(lookupNectarQr);
  const qrBill = useRef<{ id: string; address: string; tsdAmount: number; fiat: number; egiving: NectarInvoice["egiving"] } | null>(null);
  const reportPaid = useServerFn(reportNectarStickerPaid);
  const [amountInput, setAmountInput] = useState("");
  const [rewardWaiting, setRewardWaiting] = useState(false);
  const prepare = useServerFn(prepareSend);
  const prepareSplit = useServerFn(prepareSplitSend);
  const broadcast = useServerFn(broadcastSignedTx);
  const fetchRewardOpts = useServerFn(getCheckoutRewards);
  const redeem = useServerFn(payWithRewards);
  const [rewardOpts, setRewardOpts] = useState<InvoiceRewardOptions | null>(null);
  const [earned, setEarned] = useState<{ amount: number; storeName: string } | null>(null);
  const [paidWithRewards, setPaidWithRewards] = useState<number | null>(null);

  const [review, setReview] = useState<{ built: { psbtBase64: string; feeSats: number; inputs: string[] }; from: string; to: string; amount: number; feeSats: number; split: ReturnType<typeof giveSplitFor>; note: string | null } | null>(null);
  const [stage, setStage] = useState<Stage>("loading");
  const [inv, setInv] = useState<NectarInvoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [txid, setTxid] = useState<string | null>(null);
  const [pop, setPop] = useState(0);
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    setStage("loading");
    setReview(null);
    setInv(null);
    setError(null);
    setTxid(null);
    setPop(0);
    setRewardOpts(null);
    setEarned(null);
    setPaidWithRewards(null);
    setRewardWaiting(false);
    if ("direct" in request) {
      const d = request.direct;
      setAmountInput(d.amount != null ? String(d.amount) : "");
      setInv({
        id: "", status: "new", fiatAmount: d.amount ?? 0, currency: "USD", acceptsTsd: true,
        description: d.memo, merchant: { name: d.merchant ?? "Store", logoUrl: null },
      } as unknown as NectarInvoice);
      setStage("review");
      return;
    }
    if ("qr" in request) {
      const q = request.qr;
      qrBill.current = null;
      (async () => {
        const r = await lookupQr({ data: { invoiceId: q.invoiceId, address: q.to } });
        if (cancelled) return;
        if (r.kind === "sticker") { onSwitch?.({ sticker: { code: r.code } }); return; }
        if (r.kind === "none") {
          // Old plain code NectarPay doesn't know: pay it as a plain store code (no Give split).
          // Also used while NectarPay's lookup is unreachable, so register payments never get stuck.
          if (r.reason !== "ambiguous" && onSwitch) {
            onSwitch({ direct: { to: q.to, amount: q.amount, merchant: q.merchant, memo: q.memo } });
            return;
          }
          setError(r.error); setStage("error"); return;
        }
        qrBill.current = { id: r.invoiceId, address: r.address, tsdAmount: r.tsdAmount, fiat: r.fiatAmount, egiving: r.egiving };
        setInv({
          id: r.invoiceId, status: r.status, fiatAmount: r.fiatAmount, currency: r.currency, acceptsTsd: true, description: q.memo,
          merchant: { name: r.name, website: null, logoUrl: r.logoUrl }, address: r.address, tsdAmount: r.tsdAmount,
          storeId: r.storeId, egiving: r.egiving, expiresAt: null,
        } as NectarInvoice);
        setStage(isPaidStatus(r.status) ? "paid" : "review");
        if (r.storeId) {
          fetchRewardOpts({ data: { storeId: r.storeId, address } })
            .then((o) => !cancelled && setRewardOpts(o.options))
            .catch(() => undefined);
        }
      })();
      return () => { cancelled = true; };
    }
    if ("sticker" in request) {
      setAmountInput("");
      stickerBill.current = null;
      (async () => {
        const r = await lookupSticker({ data: { code: request.sticker.code } });
        if (cancelled) return;
        if (r.error !== undefined) { setError(r.error); setStage("error"); return; }
        setInv({
          id: "", status: "new", fiatAmount: 0, currency: "USD", acceptsTsd: true, description: null,
          merchant: { name: r.name, website: null, logoUrl: r.logoUrl }, address: r.address, tsdAmount: null,
          storeId: r.storeId, egiving: r.egiving, expiresAt: null,
        } as NectarInvoice);
        setStage("review");
        if (r.storeId) {
          fetchRewardOpts({ data: { storeId: r.storeId, address } })
            .then((o) => !cancelled && setRewardOpts(o.options))
            .catch(() => undefined);
        }
      })();
      return () => { cancelled = true; };
    }
    (async () => {
      const r = await fetchInvoice({ data: { id: request.invoiceId, nonce: request.nonce } });
      if (cancelled) return;
      if (!r.invoice) {
        setError(r.error ?? "Couldn't load this checkout.");
        setStage("error");
        return;
      }
      if (isPaidStatus(r.invoice.status)) {
        setInv(r.invoice);
        setStage("paid");
        return;
      }
      if (!r.invoice.acceptsTsd) {
        setInv(r.invoice);
        setError("This store doesn't accept Texas Stable Dollar yet.");
        setStage("error");
        return;
      }
      setInv(r.invoice);
      setStage("review");
      if (r.invoice.storeId) {
        fetchRewardOpts({ data: { storeId: r.invoice.storeId, address } })
          .then((o) => !cancelled && setRewardOpts(o.options))
          .catch(() => undefined);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [request, fetchInvoice, fetchRewardOpts, lookupSticker, lookupQr, onSwitch, address]);

  /** Every store payment: ask NectarPay by transaction until it has seen the sale, then show POP + rewards. */
  async function chaseReward(tx: string, payer: string) {
    if (!mnemonic) return;
    // Sign with whichever of our keys actually paid (new 696969' or older 0' address).
    const path = rewardKeyPath(mnemonic, payer);
    if (!path) return;
    const signature = signTxcMessage(derivePrivateKeyAtPath(mnemonic, path), sendRewardMessage(tx));
    setRewardWaiting(true);
    for (let i = 0; i < 12; i++) {
      // First try right away so the sale is written down even if this screen closes.
      await new Promise((r) => setTimeout(r, i === 0 ? 1500 : 15000));
      try {
        const r = await claimByTx({ data: { txid: tx, address: payer, signature } });
        if (r.awarded > 0 || r.status === "awarded" || r.status === "sent") {
          if (r.awarded > 0) {
            setPop(r.awarded);
            updateReceipt(tx, { popEarned: r.awarded });
            popFireworks();
          }
          if (r.rewards) setEarned({ amount: r.rewards.amount, storeName: r.rewards.storeName });
          break;
        }
        if (r.status === "denied" || r.status === "expired" || r.status === "held") break;
      } catch (e) {
        console.warn("[store] reward", e);
      }
    }
    setRewardWaiting(false);
  }

  async function pay(confirm = false) {
    if (!request || !inv) return;
    if (!address || !mnemonic) return toast.error("Unlock your wallet first");
    if (confirm && !review) return;
    // Face ID / fingerprint first, while the tap still counts on phone browsers.
    if (confirm && !(await approvePayment(mnemonic, "Approve this store payment"))) {
      return toast.error(notApprovedMessage("payment"));
    }
    setStage("paying");
    try {
      const direct = "direct" in request ? request.direct : null;
      const sticker = "sticker" in request ? request.sticker : null;
      const directAmount = Number(amountInput);
      if ((direct || sticker) && (!Number.isFinite(directAmount) || directAmount <= 0)) throw new Error("Enter an amount");
      let invId = inv.id;
      let bill = inv.fiatAmount;
      if (sticker) {
        const want = Math.round(directAmount * 100) / 100;
        if (want < 0.5 || want > 250) throw new Error("Amount must be between $0.50 and $250");
        let b = stickerBill.current;
        if (!b || b.code !== sticker.code || b.amount !== want) {
          const r = await startSticker({ data: { code: sticker.code, amount: want } });
          if (r.error !== undefined) throw new Error(r.error);
          if (!r.invoiceId || !r.tsdAmount) throw new Error("NectarPay didn't start the bill. Don't send; try again.");
          b = { code: sticker.code, amount: want, id: r.invoiceId, address: r.address, tsdAmount: r.tsdAmount, egiving: r.egiving };
          stickerBill.current = b;
          setInv((cur) => cur && { ...cur, id: b!.id, fiatAmount: want, egiving: b!.egiving });
        }
        invId = b.id;
        bill = want;
      }
      const qb = "qr" in request ? qrBill.current : null;
      if ("qr" in request) {
        if (!qb) throw new Error("Store details aren't loaded yet");
        invId = qb.id;
        bill = qb.fiat;
      }
      const sel = qb
        ? { invoice: { address: qb.address, tsdAmount: qb.tsdAmount, egiving: qb.egiving, merchant: inv.merchant } as Partial<NectarInvoice> & { address: string; tsdAmount: number }, error: null as string | null }
        : sticker && stickerBill.current
        ? { invoice: { address: stickerBill.current.address, tsdAmount: stickerBill.current.tsdAmount, egiving: stickerBill.current.egiving, merchant: inv.merchant } as Partial<NectarInvoice> & { address: string; tsdAmount: number }, error: null as string | null }
        : direct
        ? { invoice: { address: direct.to, tsdAmount: Math.round(directAmount * 100) / 100, merchant: inv.merchant } as Partial<NectarInvoice> & { address: string; tsdAmount: number }, error: null as string | null }
        : "invoiceId" in request ? await selectTsd({ data: { id: request.invoiceId, nonce: request.nonce } }) : { invoice: null, error: "Unknown checkout" };
      if (!sel.invoice?.address || !sel.invoice.tsdAmount) {
        throw new Error(sel.error ?? "This store isn't accepting TSD right now.");
      }
      const amount = sel.invoice.tsdAmount;
      if (tsdBalance !== null && amount > tsdBalance) {
        throw new Error(`You need ${amount.toFixed(2)} TSD — you have ${tsdBalance.toFixed(2)}.`);
      }
      const from = sources.find((s) => (s.balances.tsd ?? 0) >= amount)?.address ?? address;
      // The account's saved Give choice (same one card taps use) wins over this phone's copy,
      // which is wiped when the app is reinstalled.
      let recipientCode = localStorage.getItem(CHOSEN_CHARITY_KEY);
      if (!direct) {
        try {
          const r = await getGiveRecipient({ data: ownerEnvelope(mnemonic, "give-get", {}) });
          recipientCode = r.code;
          if (r.code) localStorage.setItem(CHOSEN_CHARITY_KEY, r.code); else localStorage.removeItem(CHOSEN_CHARITY_KEY);
        } catch { /* offline: fall back to this phone's copy */ }
      }
      // Cause wallets come fresh from NectarPay's signed list every payment; never saved.
      // The program's 2% wallet is read from the same signed message, checked on this device.
      let causes: Charity[] | null = null;
      let programAddress: string | null = null;
      if (!direct && recipientCode) {
        try {
          const signed = await getSignedCauses();
          causes = parseSignedCauses(signed);
          programAddress = parseSignedProgramAddress(signed);
        } catch { causes = null; programAddress = null; }
      }
      let res: { txid: string } | null = null;
      for (let attempt = 0; attempt < 2 && !res; attempt++) {
        // Give: split only if this store is in Give AND the payer picked a recipient.
        const outcome = direct ? null : giveSplitOutcome({
          egiving: (sel.invoice as Partial<NectarInvoice>).egiving ?? inv.egiving,
          recipientCode,
          causes,
          programAddress,
          total: amount,
          merchant: sel.invoice.address,
        });
        const split = outcome?.split ?? null;
        const splitIntent = split ? { from, recipients: split.recipients } : null;
        const intent = { asset: "tsd" as const, from, to: sel.invoice.address, amount };
        const owned = [deriveTxcAddress(mnemonic), deriveLegacyTxcAddress(mnemonic)];
        const sameSplit = (a: typeof split, b: typeof split) => JSON.stringify(a?.recipients ?? null) === JSON.stringify(b?.recipients ?? null);
        const built = confirm && review && attempt === 0 && sameSplit(review.split, split) ? review.built
          : splitIntent ? await prepareSplit({ data: { ...splitIntent, exclude: reservedOutpoints() } })
          : await prepare({ data: { asset: "tsd", from, to: sel.invoice.address, amount, exclude: reservedOutpoints() } });
        const checked = splitIntent ? validateSplitSend(built.psbtBase64, splitIntent, owned) : validateSend(built.psbtBase64, intent, owned);
        const next = { built, from, to: sel.invoice.address, amount, feeSats: checked.feeSats, split, note: noSplitNote(outcome?.reason ?? null) };
        if (!confirm) { setReview(next); setStage("review"); return; }
        if (!review || review.to !== sel.invoice.address || review.amount !== amount || review.from !== from || !sameSplit(review.split, split) || checked.feeSats > review.feeSats) {
          setReview(next);
          throw new Error("Payment or fee changed — review and confirm again");
        }
        const rawHex = splitIntent ? signSplitPsbt(built.psbtBase64, mnemonic, splitIntent) : signPsbt(built.psbtBase64, mnemonic, intent);
        const r = await broadcast({ data: { rawHex, ...(!direct && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invId) ? { nectarInvoiceId: invId } : {}) } });
        if (r.ok) {
          reserveOutpoints(built.inputs);
          res = { txid: r.txid };
        } else {
          if (r.spent !== undefined) reserveOutpoints(r.spent ?? built.inputs);
          if (r.spent === undefined || attempt === 1) throw new Error(r.error);
        }
      }
      if (!res) throw new Error("Payment failed");
      saveTxLabel(res.txid, {
        merchant: inv.merchant?.name ?? "NectarPay store",
        memo: inv.description,
        address: sel.invoice.address,
        receipt: direct ? undefined : {
          invoiceId: invId,
          fiatAmount: bill,
          currency: inv.currency,
          url: nectarReceiptUrl(invId),
          logoUrl: inv.merchant?.logoUrl ?? null,
        },
      });
      setInv({ ...inv, ...sel.invoice, id: invId, fiatAmount: bill, merchant: inv.merchant ?? sel.invoice.merchant ?? null } as NectarInvoice);
      setTxid(res.txid);
      if (direct) setInv({ ...inv, fiatAmount: amount });
      setStage("paid");
      onPaid();
      const paidBill = stickerBill.current;
      if (paidBill) {
        // NectarPay only settles sticker bills when told; retry a few times while the tx propagates.
        const tx = res.txid;
        void (async () => {
          for (let i = 0; i < 6; i++) {
            try {
              const r = await reportPaid({ data: { code: paidBill.code, invoiceId: paidBill.id, txid: tx } });
              if (r.paid || r.status === "confirmed" || r.status === "overpaid") break;
            } catch (e) { console.warn("[sticker] paid", e); }
            await new Promise((ok) => setTimeout(ok, 10000));
          }
        })();
      }
      void chaseReward(res.txid, from);
    } catch (e) {
      console.error("[nectarpay] pay", e);
      toast.error((e as Error).message || "Payment failed");
      setStage("review");
    }
  }

  async function payRewards(kind: RewardKind) {
    if (!request || !inv || !("invoiceId" in request)) return;
    if (!address || !mnemonic) return toast.error("Unlock your wallet first");
    setStage("paying");
    try {
      const signature = signTxcMessage(
        derivePrivateKey(mnemonic),
        redeemMessage(inv.id, kind, inv.fiatAmount),
      );
      const r = await redeem({ data: { invoiceId: inv.id, address, kind, signature } });
      setPaidWithRewards(r.spent);
      setStage("paid");
      onPaid();
    } catch (e) {
      toast.error((e as Error).message || "Couldn't pay with rewards");
      setStage("review");
    }
  }

  const usdBill = inv?.currency?.toUpperCase() === "USD" ? inv.fiatAmount : 0;
  const canStore = !!rewardOpts && usdBill > 0 && rewardOpts.storeBalance + 1e-6 >= usdBill;
  const canCommunity =
    !!rewardOpts && usdBill > 0 && rewardOpts.acceptsCommunity && rewardOpts.communityBalance + 1e-6 >= usdBill;

  const name = inv?.merchant?.name ?? "NectarPay store";
  const isDirect = !!request && ("direct" in request || "sticker" in request);
  const needsAmount = !!request && ("sticker" in request || ("direct" in request && request.direct.amount == null));

  return (
    <Sheet
      open={!!request}
      onOpenChange={(v) => {
        if (!v) {
          onClose();
        }
      }}
    >
      <SheetContent side="bottom" className="max-h-[92vh] overflow-y-auto rounded-t-3xl">
        <SheetHeader className="text-left">
          <SheetTitle className="font-display uppercase">Pay with TSD</SheetTitle>
          <SheetDescription>NectarPay checkout · signed on this device</SheetDescription>
        </SheetHeader>

        <div className="space-y-4 pb-6 pt-2">
          {inv && (
            <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4">
              {inv.merchant?.logoUrl ? (
                <img
                  src={inv.merchant.logoUrl}
                  alt=""
                  className="h-12 w-12 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/15">
                  <Store className="h-6 w-6 text-primary" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <p className="truncate font-display font-semibold uppercase" style={{ fontSize: shopNameSize(name) }}>{name}</p>
                  {inv.egiving?.accepted && (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-neon-lime" aria-label="Give store" />
                  )}
                </div>
                {inv.egiving?.accepted ? (
                  <p className="font-mono text-[10px] uppercase tracking-widest text-neon-lime">Give store</p>
                ) : isDirect ? (
                  <p className="text-[11px] text-muted-foreground">This code doesn't say if the store is in Give</p>
                ) : null}
                {inv.description && (
                  <p className="truncate text-xs text-muted-foreground">{inv.description}</p>
                )}
              </div>
              {(!isDirect || inv.fiatAmount > 0) && (
                <p className="shrink-0 font-display text-2xl font-bold">{money(inv.fiatAmount, inv.currency)}</p>
              )}
            </div>
          )}

          {stage === "loading" && (
            <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading checkout…
            </p>
          )}

          {stage === "error" && (
            <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
              {error}
            </div>
          )}

          {(stage === "review" || stage === "paying") && inv && (
            <>
              {needsAmount && (
                <input
                  inputMode="decimal"
                  placeholder="Amount in USD"
                  value={amountInput}
                  onChange={(e) => { setAmountInput(e.target.value); setReview(null); }}
                  className="h-12 w-full rounded-xl border border-border bg-background px-4 text-center font-mono text-lg"
                />
              )}
              <p className="text-center font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
                Paying in TSD · you have {tsdBalance === null ? "—" : tsdBalance.toFixed(2)} TSD
              </p>
              <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
                <img src={coin} alt="" className="h-4 w-4" /> Earn POP on every NectarPay purchase
                {rewardOpts && rewardOpts.ratePct > 0 && ` + ${rewardOpts.ratePct}% back`}
              </p>
              {(canStore || canCommunity) && (
                <div className="space-y-2">
                  {canStore && (
                    <Button
                      variant="secondary"
                      className="h-12 w-full rounded-full"
                      disabled={stage === "paying"}
                      onClick={() => void payRewards("store")}
                    >
                      Pay with store rewards (${rewardOpts?.storeBalance.toFixed(2)})
                    </Button>
                  )}
                  {canCommunity && (
                    <Button
                      variant="secondary"
                      className="h-12 w-full rounded-full"
                      disabled={stage === "paying"}
                      onClick={() => void payRewards("community")}
                    >
                      Pay with community rewards (${rewardOpts?.communityBalance.toFixed(2)})
                    </Button>
                  )}
                </div>
              )}
              {rewardOpts && !canStore && !canCommunity && rewardOpts.storeBalance + rewardOpts.communityBalance > 0 && (
                <p className="text-center text-[11px] text-muted-foreground">
                  Rewards must cover the whole bill to use them.
                </p>
              )}
              {review && (
                <div className="space-y-2 border-t border-border pt-3">
                  <p>{review.amount.toFixed(2)} TSD</p>
                  <p className="break-all font-mono text-xs">To: {review.to}</p>
                  {review.split && (
                    <p className="text-sm">
                      💛 Store {review.split.merchant.toFixed(2)} · {review.split.recipientName} {review.split.church.toFixed(2)} · Give program {review.split.platform.toFixed(2)}
                    </p>
                  )}
                  {!review.split && review.note && (
                    <p data-give-note className="text-xs text-muted-foreground">{review.note}</p>
                  )}
                  <p className="text-sm">Network fee: {(review.feeSats / 1e8).toFixed(8)} TXC</p>
                  <Button className="w-full" disabled={stage === "paying"} onClick={() => void pay(true)}>Confirm and pay</Button>
                  <Button variant="ghost" className="w-full" disabled={stage === "paying"} onClick={() => setReview(null)}>Cancel</Button>
                </div>
              )}
              {!review && <Button
                className="h-12 w-full rounded-full"
                disabled={stage === "paying"}
                onClick={() => void pay()}
              >
                {stage === "paying" ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Paying…
                  </>
                ) : (
                  isDirect ? "Review payment" : `Review ${money(inv.fiatAmount, inv.currency)} payment`
                )}
              </Button>}
            </>
          )}

          {stage === "waiting" && (
            <div className="rounded-2xl border border-border bg-card p-5 text-center">
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
              <p className="mt-3 font-display text-lg font-semibold uppercase">Sent</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Waiting for {name} to confirm…
              </p>
              {txid && (
                <p className="mt-2 break-all font-mono text-[10px] text-muted-foreground">{txid}</p>
              )}
            </div>
          )}

          {stage === "paid" && (
            <div className="rounded-2xl border border-primary/40 bg-primary/10 p-5 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
              <p className="mt-3 font-display text-2xl font-bold uppercase">Paid at {name}</p>
              {paidWithRewards !== null && (
                <p className="mt-2 text-sm">Paid ${paidWithRewards.toFixed(2)} with rewards</p>
              )}
              {earned && (
                <p className="mt-2 text-sm">+${earned.amount.toFixed(2)} rewards at {earned.storeName}</p>
              )}
              {pop > 0 && (
                <p className="mt-2 flex items-center justify-center gap-2 font-display text-2xl uppercase text-primary">
                  <img src={coin} alt="" className="h-7 w-7" /> +{pop} POP earned
                </p>
              )}
              {rewardWaiting && (
                <p className="mt-2 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" /> Claiming your POP reward…
                </p>
              )}
              {inv && !isDirect && (
                <a
                  href={nectarReceiptUrl(inv.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-block text-xs text-muted-foreground underline"
                >
                  View receipt
                </a>
              )}
            </div>
          )}

          {(stage === "paid" || stage === "error" || stage === "waiting") && (
            <Button
              variant="secondary"
              className="w-full rounded-full"
              onClick={() => {
                      onClose();
              }}
            >
              Done
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
