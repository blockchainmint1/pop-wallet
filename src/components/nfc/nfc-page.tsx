import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Camera, ChevronRight, CreditCard } from "lucide-react";
import { QrScanDialog } from "@/components/wallet/qr-scan-dialog";
import { useServerFn } from "@tanstack/react-start";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useWallet } from "@/lib/wallet/wallet-context";
import { UnlockScreen } from "@/components/wallet/unlock-screen";
import { getAddressChainSummary, getTransferStatus } from "@/lib/chain-public.functions";
import { prepareSend, broadcastSignedTx } from "@/lib/send.functions";
import { signPsbt } from "@/lib/wallet/sign";
import { txcPartsFor } from "@/lib/txc-parts";
import { approvePayment, notApprovedMessage } from "@/lib/wallet/payment-approval";
import { nfcLinkCard, nfcListCards, nfcUpdateCard, nfcKillCard } from "@/lib/nfc-cards.functions";
import { normalizeUid, pocketAddress, pocketKeyHex, ownerEnvelope, signPocketSend, nfcPocketPath } from "@/lib/wallet/nfc-cards";
import { nfcReadAvailable, readCardId } from "@/lib/wallet/nfc-reader";
import { formatTxc } from "@/lib/send-sweep";
import { received, removedText } from "@/lib/wallet/card-removal-text";
import { fundLabel } from "@/lib/wallet/card-funding-text";
import {
  beginRemoval, continueEmptying, devicePendingStore, forceRemove, keepCard, moveBack, reconcile,
  type Outcome, type PendingTransfer, type RemovalDeps,
} from "@/lib/wallet/card-removal";

type ListRes = Awaited<ReturnType<typeof nfcListCards>>;
type CardRow = ListRes["cards"][number];
type Bal = { tsd: number | null; txc: number | null };

/** Enough TXC to pay for moving stuck TSD at any fee level; the unused part comes back with it. */
const FEE_TOP_UP_TXC = 0.01;


export function NfcPage({ cardId }: { cardId?: string }) {
  const { status, mnemonic, address } = useWallet();
  const fetchSummary = useServerFn(getAddressChainSummary);
  const list = useServerFn(nfcListCards);
  const linkFn = useServerFn(nfcLinkCard);
  const updateFn = useServerFn(nfcUpdateCard);
  const killFn = useServerFn(nfcKillCard);
  const prep = useServerFn(prepareSend);
  const bcast = useServerFn(broadcastSignedTx);
  const txStatus = useServerFn(getTransferStatus);

  const [data, setData] = useState<ListRes | null>(null);
  const [bals, setBals] = useState<Record<number, Bal>>({});
  const [uid, setUid] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [nfcOk, setNfcOk] = useState(false);
  const [iosBrowser, setIosBrowser] = useState(false);
  const [fundIdx, setFundIdx] = useState<number | null>(null);
  const [fundTsd, setFundTsd] = useState("100");
  const [fundTxc, setFundTxc] = useState("1");
  const [funding, setFunding] = useState(false);
  // Where each card's emptying or removal stands, and which card is mid-action.
  const [flow, setFlow] = useState<Record<string, Outcome>>({});
  const [working, setWorking] = useState<string | null>(null);
  const workingRef = useRef<string | null>(null);

  useEffect(() => {
    setNfcOk(nfcReadAvailable());
    setIosBrowser(/iPhone|iPad|iPod/i.test(navigator.userAgent));
  }, []);

  const refresh = useCallback(async () => {
    if (!mnemonic) return;
    try {
      const res = await list({ data: ownerEnvelope(mnemonic, "list", {}) });
      setData(res);
      const out: Record<number, Bal> = {};
      await Promise.all(res.cards.map(async (c) => {
        try {
          const s = await fetchSummary({ data: { address: c.address } });
          out[c.index] = { tsd: s.tsd, txc: s.txc };
        } catch {
          out[c.index] = { tsd: null, txc: null };
        }
      }));
      setBals(out);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load cards");
    }
  }, [mnemonic, list, fetchSummary]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Everything the emptying and removal rules need from this device and the server.
  const removal = useMemo<RemovalDeps | null>(() => {
    if (!mnemonic || !address) return null;
    return {
      wallet: address,
      balance: async (addr) => {
        const s = await fetchSummary({ data: { address: addr } });
        return { tsd: s.tsd, txc: s.txc, txcPendingTxs: s.txcPendingTxs };
      },
      prepare: (input) => prep({ data: input }),
      // The pocket's own key signs, and only after the on-device check passes.
      sign: (psbtBase64, index, intent) => signPocketSend(psbtBase64, mnemonic, index, intent),
      broadcast: async (rawHex) => {
        const r = await bcast({ data: { rawHex } });
        return r.ok ? { ok: true, txid: r.txid } : { ok: false, error: r.error };
      },
      status: (txid, expectTsd) => txStatus({ data: { txid, omni: expectTsd } }),
      disable: async (id) => {
        await updateFn({ data: ownerEnvelope(mnemonic, "update", { id, enabled: false }) });
      },
      kill: async (id) => {
        await killFn({ data: ownerEnvelope(mnemonic, "kill", { id }) });
      },
      store: devicePendingStore(address),
      now: () => Date.now(),
    };
  }, [mnemonic, address, fetchSummary, prep, bcast, txStatus, updateFn, killFn]);

  // Account for every transfer this device has on record: on load, and on a
  // timer while any is outstanding. This never sends funds; it only finishes
  // what is already confirmed.
  const settle = useCallback(async (cards: CardRow[]) => {
    if (!removal) return;
    const listed = new Set(cards.map((c) => c.id));
    let changed = false;
    const tracked = new Set(removal.store.tracked());
    for (const id of tracked) {
      // A card removed on another device no longer needs tracking here.
      if (!listed.has(id)) removal.store.forget(id);
    }
    for (const c of cards) {
      if (!tracked.has(c.id) || workingRef.current === c.id) continue;
      try {
        const out = await reconcile(removal, c);
        setFlow((f) => ({ ...f, [c.id]: out }));
        if (out.kind === "removed") {
          toast.success(removedText(c.label, out, true));
          changed = true;
        } else if (out.kind === "done") {
          toast.success(`Confirmed: ${received(out.transfer)} is back in your wallet.`);
          changed = true;
        }
      } catch (e) {
        setFlow((f) => ({ ...f, [c.id]: { kind: "unknown", why: e instanceof Error ? e.message : "Couldn't check the transfer" } }));
      }
    }
    if (changed) await refresh();
  }, [removal, refresh]);

  const cardsNow = data?.cards;
  useEffect(() => {
    if (!cardsNow || !removal) return;
    void settle(cardsNow);
    const timer = setInterval(() => {
      if (removal.store.tracked().length > 0) void settle(cardsNow);
    }, 30_000);
    return () => clearInterval(timer);
  }, [cardsNow, removal, settle]);

  async function scan() {
    setScanning(true);
    try {
      setUid(await readCardId());
      toast.success("Card read");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "NFC not available");
    } finally {
      setScanning(false);
    }
  }

  async function link() {
    if (!mnemonic || !address || !data) return;
    const id = normalizeUid(uid);
    if (id.length < 4) return toast.error("Card ID looks too short");
    if (!/^\d{4,8}$/.test(pin)) return toast.error("PIN must be 4–8 digits");
    // Face ID / fingerprint first, while the tap still counts on phone browsers.
    if (!(await approvePayment(mnemonic, "Approve linking this card"))) return toast.error(notApprovedMessage("change"));
    const index = data.usedIndices.reduce((m, i) => Math.max(m, i + 1), 0);
    setBusy(true);
    try {
      await linkFn({
        data: ownerEnvelope(mnemonic, "link", {
          uid: id, label: label.trim() || `Card ${data.cards.length + 1}`, pin,
          perTapUsd: 100, dailyUsd: 500, pocketIndex: index,
          pocketAddress: pocketAddress(mnemonic, index), pocketKeyHex: pocketKeyHex(mnemonic, index),
          returnAddress: address,
        }),
      });
      setUid(""); setLabel(""); setPin("");
      toast.success("Card linked");
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't link card");
    } finally {
      setBusy(false);
    }
  }

  async function update(c: CardRow, patch: Record<string, unknown>, ok?: string) {
    if (!mnemonic) return;
    // Turning a card off is always allowed; anything that lets it spend needs Face ID.
    const turningOff = Object.keys(patch).length === 1 && patch.enabled === false;
    if (!turningOff && !(await approvePayment(mnemonic, "Approve this card change"))) return toast.error(notApprovedMessage("change"));
    try {
      await updateFn({ data: ownerEnvelope(mnemonic, "update", { id: c.id, ...patch }) });
      if (ok) toast.success(ok);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
    }
  }

  async function updateWallet(patch: Record<string, unknown>, ok?: string) {
    if (!mnemonic) return;
    // Telegram alerts approve over-limit taps, so linking / unlinking needs Face ID.
    if (!(await approvePayment(mnemonic, "Approve this alert change"))) return toast.error(notApprovedMessage("change"));
    try {
      await updateFn({ data: ownerEnvelope(mnemonic, "update", patch) });
      if (ok) toast.success(ok);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
    }
  }

  async function loadCard(c: CardRow) {
    if (!mnemonic || !address) return;
    const tsd = Number(fundTsd), txc = Number(fundTxc);
    if (!(tsd >= 0 && txc >= 0) || (!tsd && !txc)) return toast.error("Enter an amount");
    // Face ID / fingerprint first, while the tap still counts on phone browsers.
    if (!(await approvePayment(mnemonic, "Approve loading this card"))) return toast.error(notApprovedMessage("payment"));
    if (!window.confirm(`Send ${tsd ? `${tsd} TSD` : ""}${tsd && txc ? " and " : ""}${txc ? `${txc} TXC` : ""} from your wallet to “${c.label}”?`)) return;
    // Fee TXC arrives as several separate coins, so back-to-back taps each
    // spend their own confirmed coin instead of waiting on the tap before.
    const coins = txcPartsFor(Math.round(txc * 1e8));
    const split = coins > 1 ? { txcParts: coins } : {};
    setFunding(true);
    try {
      if (tsd > 0 && txc > 0) {
        // One transaction carries both the TSD and the TXC — a second send
        // right after the first would collide with it in the mempool.
        const intent = { asset: "tsd" as const, from: address, to: c.address, amount: tsd, txcAmount: txc, ...split };
        const built = await prep({ data: intent });
        const raw = signPsbt(built.psbtBase64, mnemonic, intent);
        const r = await bcast({ data: { rawHex: raw } });
        if (!r.ok) throw new Error(r.error);
        toast.success(`${tsd} TSD and ${txc} TXC sent to ${c.label}`);
      } else {
        for (const [asset, amount] of [["tsd", tsd], ["txc", txc]] as const) {
          if (!amount) continue;
          const intent = { asset, from: address, to: c.address, amount, ...(asset === "txc" ? split : {}) };
          const built = await prep({ data: intent });
          const raw = signPsbt(built.psbtBase64, mnemonic, intent);
          const r = await bcast({ data: { rawHex: raw } });
          if (!r.ok) throw new Error(`${asset.toUpperCase()}: ${r.error}`);
          toast.success(`${amount} ${asset.toUpperCase()} sent to ${c.label}`);
        }
      }
      setFundIdx(null);
      setTimeout(() => void refresh(), 4000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load card");
    } finally {
      setFunding(false);
    }
  }

  /** Run one card action at a time, and show where it left the card. */
  async function act(c: CardRow, run: (deps: RemovalDeps) => Promise<Outcome>, failed: string): Promise<Outcome | null> {
    if (!removal || workingRef.current) return null;
    workingRef.current = c.id;
    setWorking(c.id);
    try {
      const out = await run(removal);
      setFlow((f) => ({ ...f, [c.id]: out }));
      return out;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : failed);
      return null;
    } finally {
      workingRef.current = null;
      setWorking(null);
    }
  }

  function announce(c: CardRow, out: Outcome | null) {
    if (!out) return;
    if (out.kind === "sent") toast.success(`${received(out.transfer)} sent to your wallet. Waiting for the network to confirm.`);
    else if (out.kind === "nothing") toast(out.tsdResidual > 0 ? `Nothing to move. ${out.tsdResidual} TSD is too small to send and stays in the pocket.` : "Nothing in this pocket to move");
    else if (out.kind === "removed") toast.success(removedText(c.label, out));
    else if (out.kind === "busy") toast("This pocket has a transaction still confirming. Try again in a few minutes.");
    else if (out.kind === "unknown") toast.error(out.why);
  }

  async function withdraw(c: CardRow) {
    announce(c, await act(c, (d) => moveBack(d, c), "Couldn't move funds"));
  }

  /**
   * Lost/Remove. The card is turned off first so taps stop at once, then its
   * funds are sent home. It leaves the list only after that transfer is
   * confirmed and its pocket reads empty; until then it stays here, turned off.
   */
  async function removeCard(c: CardRow) {
    if (!confirm(`Remove "${c.label}"?\n\nUse this for a lost card or one you no longer want. Taps stop immediately and its TSD and TXC are sent back to your wallet. The card leaves this list once the network confirms they arrived, and it can never be turned back on. You can link the same card again later as a new card.`)) return;
    const out = await act(c, (d) => beginRemoval(d, c), "Couldn't turn the card off");
    announce(c, out);
    await refresh();
  }

  async function carryOn(c: CardRow) {
    announce(c, await act(c, (d) => continueEmptying(d, c), "Couldn't move funds"));
  }

  async function checkNow(c: CardRow) {
    const out = await act(c, (d) => reconcile(d, c), "Couldn't check the transfer");
    if (out?.kind === "idle") setFlow((f) => ({ ...f, [c.id]: { kind: "idle" } }));
    if (out?.kind === "removed" || out?.kind === "done") {
      toast.success(out.kind === "removed" ? removedText(c.label, out) : `Confirmed: ${received(out.transfer)} is back in your wallet.`);
      await refresh();
    }
  }

  function keep(c: CardRow) {
    if (!removal) return;
    keepCard(removal, c);
    const p = removal.store.get(c.id);
    setFlow((f) => ({ ...f, [c.id]: p ? { kind: "waiting", transfer: p } : { kind: "idle" } }));
    if (p) void checkNow(c);
    toast("Card kept. It is still turned off; switch it on when you want to use it.");
  }

  /** The explicit override: remove now, whatever the pocket still holds. */
  async function removeAnyway(c: CardRow) {
    const b = bals[c.index];
    const holds = b?.tsd == null || b?.txc == null ? "an unknown balance" : `${b.tsd.toFixed(2)} TSD and ${b.txc.toFixed(8)} TXC`;
    if (!confirm(`Remove "${c.label}" now, before its funds are confirmed home?\n\nIts pocket currently shows ${holds}.\nPocket: ${nfcPocketPath(c.index)}\n${c.address}\n\nAnything in it stays yours, but this screen will no longer show the card and you would need its pocket path to recover it.`)) return;
    const out = await act(c, (d) => forceRemove(d, c), "Couldn't remove the card");
    if (out?.kind === "removed") toast.success(removedText(c.label, out));
    else if (out?.kind === "remove-failed") toast.error(out.why);
    await refresh();
  }

  /** TSD is stuck without fee money: send a little TXC from the main wallet so it can be moved. */
  async function addFee(c: CardRow) {
    if (!mnemonic || !address) return;
    if (!(await approvePayment(mnemonic, "Approve sending the fee"))) return toast.error(notApprovedMessage("payment"));
    if (!window.confirm(`Send ${FEE_TOP_UP_TXC} TXC from your wallet to “${c.label}” so its TSD can be moved back? Whatever isn't used comes back with it.`)) return;
    try {
      const intent = { asset: "txc" as const, from: address, to: c.address, amount: FEE_TOP_UP_TXC };
      const built = await prep({ data: intent });
      const raw = signPsbt(built.psbtBase64, mnemonic, intent);
      const r = await bcast({ data: { rawHex: raw } });
      if (!r.ok) throw new Error(r.error);
      toast.success("Fee sent. Press Try again in a moment.");
      setFlow((f) => ({ ...f, [c.id]: { kind: "busy" } }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send the fee");
    }
  }

  /** What a card's emptying or removal is waiting on, with the one thing the owner can do about it. */
  function renderFlow(c: CardRow) {
    const out = flow[c.id];
    const pending = removal?.store.get(c.id) ?? null;
    if (!out || out.kind === "idle" || out.kind === "nothing" || out.kind === "done" || out.kind === "removed") return null;
    const busy = working === c.id;
    const removing = !!removal?.store.removing(c.id);
    const t = "transfer" in out ? out.transfer : undefined;
    let text: string;
    let action: { label: string; run: () => void } | null = null;
    switch (out.kind) {
      case "sent":
      case "waiting":
        text = `${received(out.transfer)} is on its way to your wallet. Waiting for the network to confirm.`;
        action = { label: "Check now", run: () => checkNow(c) };
        break;
      case "busy":
        text = "A transaction for this pocket is still confirming.";
        // Checking never sends anything. Only a plain Move back with nothing on record is retried outright.
        action = pending || removing ? { label: "Check now", run: () => checkNow(c) } : { label: "Try again", run: () => carryOn(c) };
        break;
      case "unknown":
        text = `${out.why.replace(/[.\s]+$/, "")}. The card stays here until this can be confirmed.`;
        action = pending || removing ? { label: "Check again", run: () => checkNow(c) } : { label: "Try again", run: () => carryOn(c) };
        break;
      case "not-found":
        text = "The network has no record of this transfer after 20 minutes, so the funds should still be in the pocket.";
        action = { label: "Send again", run: () => carryOn(c) };
        break;
      case "holding":
        text = `This card is turned off and still holds ${out.tsd > 0 ? `${out.tsd.toFixed(2)} TSD and ` : ""}${out.txc.toFixed(8)} TXC.`;
        action = { label: "Move funds back", run: () => carryOn(c) };
        break;
      case "more-coins":
        text = `${out.txc.toFixed(8)} TXC is still in this pocket: it held more coins than fit in one transfer.`;
        action = { label: "Move the rest", run: () => carryOn(c) };
        break;
      case "tsd-left":
        text = `${out.tsd.toFixed(2)} TSD is still in this pocket${out.rejected ? ": the network did not accept the TSD part of the transfer" : ""}.`;
        action = { label: "Try again", run: () => carryOn(c) };
        break;
      case "needs-fee":
        text = `${out.tsd.toFixed(2)} TSD is still in this pocket, with too little TXC to pay for moving it.`;
        action = { label: `Add ${FEE_TOP_UP_TXC} TXC for the fee`, run: () => addFee(c) };
        break;
      case "remove-failed":
        text = `The funds are home, but the card couldn't be removed: ${out.why}`;
        action = { label: "Try again", run: () => checkNow(c) };
        break;
    }
    return (
      <div className="space-y-2 rounded-md border border-border bg-muted p-3 text-xs" role="status">
        <p className="font-mono uppercase text-muted-foreground">{removing ? "Being removed" : "Moving funds back"}</p>
        <p>{text}</p>
        {t && (
          <p className="text-muted-foreground">
            Network fee {formatTxc(t.feeSats)} TXC.{t.tsdResidual > 0 ? ` ${t.tsdResidual} TSD is too small to send and stays in the pocket.` : ""}{" "}
            <Link to="/tx/$txid" params={{ txid: t.txid }} className="underline">View transfer</Link>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {action && <Button size="sm" variant="outline" disabled={busy} onClick={action.run}>{busy ? "Working…" : action.label}</Button>}
          {out.kind === "needs-fee" && <Button size="sm" variant="outline" disabled={busy} onClick={() => carryOn(c)}>Try again</Button>}
          {removing && <Button size="sm" variant="ghost" disabled={busy} onClick={() => keep(c)}>Keep card</Button>}
          {removing && <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => removeAnyway(c)}>Remove anyway</Button>}
        </div>
      </div>
    );
  }


  function renderCards(cards: CardRow[]) {
    return (
      <>
      {cards.map((c) => {
        const b = bals[c.index];
        return (
          <Card key={c.id} className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-display text-2xl">{c.label}</p>
                <p className="font-mono text-xs text-muted-foreground">…{c.uidHint} · pocket {c.index}</p>
                {c.locked && <p className="text-xs text-destructive">Locked after wrong PINs</p>}
              </div>
              <div className="flex items-center gap-2 text-xs">
                {c.enabled ? "On" : "Off"}
                <Switch checked={c.enabled} disabled={!!removal?.store.removing(c.id)} onCheckedChange={(v) => update(c, { enabled: v })} />
              </div>
            </div>
            <div className="flex gap-6">
              <div>
                <p className="font-display text-3xl">{b?.tsd == null ? "—" : b.tsd.toFixed(2)}</p>
                <p className="font-mono text-xs text-muted-foreground">TSD</p>
              </div>
              <div>
                <p className="font-display text-3xl">{b?.txc == null ? "—" : b.txc.toFixed(4)}</p>
                <p className="font-mono text-xs text-muted-foreground">TXC for fees</p>
              </div>
            </div>
            <LimitsEditor
              pinAbove={c.pinAboveUsd ?? 0}
              perTap={c.perTapUsd}
              daily={c.dailyUsd}
              onSave={(pinAboveUsd, perTapUsd, dailyUsd) => update(c, { pinAboveUsd, perTapUsd, dailyUsd }, "Card settings saved")}
            />
            {data?.telegramLinked ? (
              <p className="text-xs text-muted-foreground">Every spend sends you a Telegram alert.</p>
            ) : (
              <p className="rounded-md border border-primary/40 p-2 text-xs">
                Telegram isn't connected, so you get no alerts and a tap over these amounts is declined.{" "}
                <Link to="/nfc" hash="telegram" className="font-medium text-primary underline">Connect Telegram</Link>
              </p>
            )}

            <div className="grid grid-cols-3 gap-2">
              <Button size="sm" variant={fundIdx === c.index ? "outline" : "default"} className={fundIdx === c.index ? "hover:bg-background hover:text-foreground" : undefined} aria-expanded={fundIdx === c.index} onClick={() => setFundIdx(fundIdx === c.index ? null : c.index)}>
                {fundIdx === c.index ? "Close" : "Fund"}
              </Button>
              <Button size="sm" variant="outline" disabled={working !== null} onClick={() => withdraw(c)}>Move back</Button>
              <Button size="sm" variant="destructive" disabled={working !== null} onClick={() => removeCard(c)}>Lost/Remove</Button>
            </div>

            {fundIdx === c.index && (
              <div className="space-y-3 rounded-md border border-primary/40 bg-muted p-3">
                <div>
                  <p className="font-display text-lg">Fund this card</p>
                  <p className="text-xs text-muted-foreground">Enter the amounts, then send. They come from your wallet.</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">TSD<Input inputMode="decimal" value={fundTsd} onChange={(e) => setFundTsd(e.target.value)} /></label>
                  <label className="text-xs">TXC (fees)<Input inputMode="decimal" value={fundTxc} onChange={(e) => setFundTxc(e.target.value)} /></label>
                </div>
                <Button className="w-full" disabled={funding || !fundLabel(fundTsd, fundTxc)} onClick={() => loadCard(c)}>
                  {funding ? "Sending…" : fundLabel(fundTsd, fundTxc) ? `Send ${fundLabel(fundTsd, fundTxc)} to this card` : "Enter an amount"}
                </Button>
                <details className="border-t border-border pt-2 text-center">
                  <summary className="cursor-pointer text-xs text-muted-foreground">Or send from another wallet</summary>
                  <div className="space-y-2 pt-3">
                    <div className="mx-auto w-fit rounded bg-foreground p-2">
                      <QRCodeSVG value={c.address} size={140} />
                    </div>
                    <p className="break-all font-mono text-xs">{c.address}</p>
                    <p className="text-xs text-muted-foreground">Send TSD plus a little TXC (for fees). {nfcPocketPath(c.index)}</p>
                    <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(c.address).then(() => toast.success("Copied"))}>
                      Copy address
                    </Button>
                  </div>
                </details>
              </div>
            )}

            {c.locked && <Button size="sm" variant="outline" onClick={() => update(c, { unlock: true }, "Card unlocked")}>Unlock card</Button>}

            {renderFlow(c)}

            {c.payments.length > 0 && (
              <div className="space-y-1 border-t border-border pt-2">
                <p className="font-mono text-xs uppercase text-muted-foreground">Card spends</p>
                {c.payments.map((p) => {
                  const row = (
                    <>
                      <span className="min-w-0 truncate">{p.merchant || "NectarPay"} · {new Date(p.at).toLocaleString()}</span>
                      <span className="shrink-0 font-mono">${p.usd.toFixed(2)} {p.status}</span>
                    </>
                  );
                  return p.txid ? (
                    <Link key={p.id} to="/tx/$txid" params={{ txid: p.txid }} className="flex justify-between gap-2 py-1 text-xs hover:text-primary">{row}</Link>
                  ) : (
                    <div key={p.id} className="flex justify-between gap-2 py-1 text-xs" title={p.reason ?? undefined}>{row}</div>
                  );
                })}
              </div>
            )}
          </Card>
        );
      })}
      </>
    );
  }

  if (status === "loading") return <div className="p-8 text-center text-muted-foreground">Loading…</div>;
  if (status === "locked") return <UnlockScreen />;
  if (status === "none" || !mnemonic)
    return (
      <div className="p-8 text-center">
        <p className="mb-4">Set up your wallet first.</p>
        <Link to="/" className="underline">Go to wallet</Link>
      </div>
    );

  const shown = cardId ? (data?.cards ?? []).filter((c) => c.id === cardId) : [];
  const gone = !!cardId && flow[cardId]?.kind === "removed";
  if (cardId)
    return (
      <div className="mx-auto max-w-md space-y-4 p-4 pb-28">
        <Link to="/nfc" className="inline-flex items-center gap-1 text-sm text-muted-foreground">
          <ArrowLeft className="h-4 w-4" /> All cards
        </Link>
        {data && shown.length === 0 && <p className="text-center text-sm text-muted-foreground">{gone ? "This card has been removed." : "Card not found."}</p>}
        {!data && <p className="text-center text-sm text-muted-foreground">Loading card…</p>}
        {renderCards(shown)}
      </div>
    );

  return (
    <div className="mx-auto max-w-md space-y-4 p-4 pb-28">
      <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowLeft className="h-4 w-4" /> Wallet
      </Link>
      <div>
        <h1 className="font-display text-4xl">Tap to Pay</h1>
        <p className="text-sm text-muted-foreground">
          Each card has its own TSD pocket. Tap a card to change its PIN and approval amounts.
        </p>
      </div>

      {data && (
        <Card id="telegram" className={`scroll-mt-4 space-y-2 p-4 ${data.telegramLinked ? "" : "border-primary/50"}`}>
          <h2 className="font-display text-2xl">Telegram alerts and approvals</h2>
          <p className="text-xs text-muted-foreground">
            One Telegram account for your whole wallet. Every card's taps and approval requests
            (like "Jimmy wants to pay $48 at the football game") go to that chat.
          </p>
          {data.telegramLinked ? (
            <div className="flex items-center justify-between text-xs">
              <span>Telegram alerts on for all your cards</span>
              <Button size="sm" variant="ghost" onClick={() => updateWallet({ clearTelegram: true }, "Telegram unlinked")}>Unlink</Button>
            </div>
          ) : data.telegramCode ? (
            <div className="space-y-2 text-xs">
              {data.botName ? (
                <>
                  <p>1. Open the bot in Telegram and press <span className="font-medium">Start</span>.</p>
                  <Button asChild size="sm" variant="outline">
                    <a href={`https://t.me/${data.botName}?start=${data.telegramCode}`} target="_blank" rel="noreferrer">Open @{data.botName}</a>
                  </Button>
                  <p>2. If the bot doesn't say you're linked, send it this code as a message:</p>
                  <div className="flex items-center gap-2">
                    <span data-telegram-code className="rounded-md border border-border px-2 py-1 font-mono text-sm tracking-wider">{data.telegramCode}</span>
                    <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(data.telegramCode ?? "").then(() => toast.success("Code copied"), () => toast.error("Couldn't copy. Type the code instead."))}>
                      Copy code
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-destructive">Telegram can't be reached from the wallet right now, so linking won't finish. Try again later.</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={refresh}>I've done it</Button>
                <Button size="sm" variant="ghost" onClick={() => updateWallet({ newTelegramCode: true }, "New code made")}>Make a new code</Button>
              </div>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={() => updateWallet({ newTelegramCode: true })}>Connect Telegram alerts</Button>
          )}
        </Card>
      )}

      <Card className="space-y-3 p-4">
        <h2 className="font-display text-2xl">Link a card</h2>
        {nfcOk ? (
          <Button onClick={scan} disabled={scanning} className="w-full">
            {scanning ? "Hold the card to the back of your phone…" : "Tap a card to read it"}
          </Button>
        ) : (
          <div className="space-y-1 rounded-lg border border-border bg-muted/40 p-3">
            <p className="text-sm font-medium">This device can't read cards directly</p>
            <p className="text-xs text-muted-foreground">
              {iosBrowser
                ? "iPhones can't read NFC cards in a web browser. Type the card's UID below, or tap the camera to scan a QR code of it — e.g. read the card with an NFC inspector on the terminal and show its UID as a QR."
                : "This browser can't read NFC cards. Type the card's UID below, or tap the camera to scan a QR code of it — e.g. read the card with an NFC inspector on the terminal and show its UID as a QR."}
            </p>
          </div>
        )}
        <div className="flex gap-2">
          <Input placeholder={nfcOk ? "Card ID" : "Card ID (type or scan)"} value={uid} onChange={(e) => setUid(e.target.value)} />
          <Button type="button" variant="outline" size="icon" aria-label="Scan card ID QR code" onClick={() => setQrOpen(true)}>
            <Camera className="h-4 w-4" />
          </Button>
        </div>
        <QrScanDialog
          open={qrOpen}
          onOpenChange={setQrOpen}
          title="Scan card ID"
          description="Scan a QR code of the card's UID (e.g. 04:A2:3B:1C:5D:80:00)."
          manualLabel="Type the card ID instead"
          manualPlaceholder="04:A2:3B:1C:5D:80:00"
          manualButton="Use this card ID"
          onResult={(text) => {
            const m = text.match(/uid[=:]\s*([0-9A-Fa-f:\s-]+)/i);
            const id = normalizeUid(m ? m[1] : text);
            setQrOpen(false);
            if (!/^[0-9A-F]{8,20}$/.test(id)) { toast.error("That QR doesn't look like a card ID"); return; }
            setUid(id);
            toast.success("Card ID filled in");
          }}
        />
        <Input placeholder="Name (e.g. Blue card)" maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} />
        <Input placeholder="Card PIN (4–8 digits)" inputMode="numeric" type="password" autoComplete="off" maxLength={8}
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
        <Button variant="secondary" onClick={link} className="w-full" disabled={!uid || busy || !data}>
          {busy ? "Linking…" : "Link card"}
        </Button>
      </Card>

      {data && data.cards.length === 0 && <p className="text-center text-sm text-muted-foreground">No cards yet.</p>}

      {data?.cards.map((c) => {
        const b = bals[c.index];
        return (
          <Link key={c.id} to="/nfc/$cardId" params={{ cardId: c.id }}
            className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 transition hover:bg-muted">
            <CreditCard className="h-6 w-6 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-xl">{c.label}</p>
              <p className="font-mono text-xs text-muted-foreground">
                …{c.uidHint} · {c.enabled ? "On" : "Off"}{c.locked ? " · Locked" : ""}
              </p>
            </div>
            <p className="font-display text-xl">{b?.tsd == null ? "—" : b.tsd.toFixed(2)} <span className="font-mono text-xs text-muted-foreground">TSD</span></p>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>
        );
      })}
    </div>
  );
}

function LimitsEditor({ pinAbove, perTap, daily, onSave }: { pinAbove: number; perTap: number; daily: number; onSave: (pin: number, p: number, d: number) => void }) {
  const [open, setOpen] = useState(false);
  const [x, setX] = useState(String(pinAbove));
  const [p, setP] = useState(String(perTap));
  const [d, setD] = useState(String(daily));
  if (!open)
    return (
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5 text-xs text-muted-foreground">
          <p>PIN: {pinAbove > 0 ? `over $${pinAbove}` : "every tap"}</p>
          <p>Telegram approval: {perTap > 0 ? `over $${perTap} a tap` : "every tap"} · over ${daily} a day</p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => { setX(String(pinAbove)); setP(String(perTap)); setD(String(daily)); setOpen(true); }}>Edit</Button>
      </div>
    );
  const xn = Number(x), pn = Number(p), dn = Number(d);
  const valid = [x, p, d].every((v) => v !== "") && [xn, pn, dn].every((n) => Number.isFinite(n) && n >= 0);
  return (
    <div className="space-y-3 rounded-md bg-muted p-3">
      <div className="space-y-1">
        <p className="font-mono text-xs uppercase text-muted-foreground">Ask for PIN over</p>
        <label className="text-xs">$ per tap<Input inputMode="decimal" value={x} onChange={(e) => setX(e.target.value)} /></label>
        <p className="text-xs text-muted-foreground">$0 = PIN on every tap. Small taps under this amount go through with no PIN.</p>
      </div>
      <div className="space-y-1">
        <p className="font-mono text-xs uppercase text-muted-foreground">Ask me on Telegram over</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs">$ per tap<Input inputMode="decimal" value={p} onChange={(e) => setP(e.target.value)} /></label>
          <label className="text-xs">$ per day<Input inputMode="decimal" value={d} onChange={(e) => setD(e.target.value)} /></label>
        </div>
        <p className="text-xs text-muted-foreground">$0 = approve every spend.</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
        <Button size="sm" disabled={!valid} onClick={() => { onSave(xn, pn, dn); setOpen(false); }}>Save</Button>
      </div>
    </div>
  );
}
