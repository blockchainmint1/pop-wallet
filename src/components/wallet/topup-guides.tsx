import { toast } from "sonner";
import { ArrowLeft, Copy, ExternalLink } from "lucide-react";
import paypalImg from "@/assets/topup-paypal.jpg";
import venmoImg from "@/assets/topup-venmo.jpg";
import coinbaseImg from "@/assets/topup-coinbase.jpg";
import metamaskImg from "@/assets/topup-metamask.jpg";
import { Button } from "@/components/ui/button";
import { RECEIVING_CHAINS, guideFits, networkNames, type ReceivingChain, type ReceivingReady } from "@/lib/tsd-receiving";

/**
 * Step-by-step guides for sending to a TSD deposit address from places people already
 * hold stablecoins. Each guide is written for one coin on one network.
 *
 * A guide is shown only for a deposit address the bridge has confirmed, and only when
 * the bridge confirmed that guide's coin and network for it (audit finding TSD-001).
 * Until then this component gives no sending instructions at all.
 */
export type TopupGuide = {
  key: string;
  name: string;
  coin: "USDC" | "PYUSD";
  chain: ReceivingChain;
  still: string;
  appUrl: string;
  /** Optional native app scheme tried before falling back to appUrl. */
  appScheme?: string;
  steps: string[];
};

export const TOPUP_GUIDES: TopupGuide[] = [
  {
    key: "paypal", name: "PayPal", coin: "PYUSD", chain: "ethereum", still: paypalImg,
    appUrl: "https://www.paypal.com/myaccount/crypto",
    steps: [
      "In PayPal, open Crypto and buy PYUSD with your linked bank or balance.",
      "Tap PYUSD, then Send, then choose to send to an external address.",
      "Paste the deposit address from this wallet, check the network says Ethereum, and send.",
    ],
  },
  {
    key: "venmo", name: "Venmo", coin: "PYUSD", chain: "ethereum", still: venmoImg,
    appUrl: "https://venmo.com/", appScheme: "venmo://",
    steps: [
      "In Venmo, open Crypto and buy PYUSD.",
      "Tap PYUSD, then Send, then choose an external crypto address.",
      "Paste the deposit address from this wallet, check the network says Ethereum, and send.",
    ],
  },
  {
    key: "coinbase", name: "Coinbase", coin: "USDC", chain: "base", still: coinbaseImg,
    appUrl: "https://www.coinbase.com/",
    steps: [
      "In Coinbase, buy USDC if you don't already have it.",
      "Tap Send, pick USDC, then paste the deposit address from this wallet.",
      "When asked for the network, pick Base, then send.",
    ],
  },
  {
    key: "metamask", name: "MetaMask", coin: "USDC", chain: "base", still: metamaskImg,
    appUrl: "https://metamask.app.link/",
    steps: [
      "In MetaMask, switch the network at the top to Base.",
      "Make sure you hold USDC on Base, then tap Send.",
      "Paste the deposit address from this wallet and send.",
    ],
  },
];

/** The guides that may be shown for this deposit address. None without a confirmed address. */
export function guidesFor(account: ReceivingReady | null, all: TopupGuide[] = TOPUP_GUIDES): TopupGuide[] {
  return all.filter((g) => guideFits(g, account));
}

/** The guide the member opened, if it still fits the address on screen; otherwise none. */
export function openGuide(picked: string | null, account: ReceivingReady | null, all: TopupGuide[] = TOPUP_GUIDES): TopupGuide | null {
  return guidesFor(account, all).find((g) => g.key === picked) ?? null;
}

/** Said wherever the member is about to send, and after: where the money shows up, and not to send twice. */
export const AFTER_SENDING =
  "This screen doesn't show progress. Your TSD balance on the wallet's home screen goes up once TSD Bridge has processed the transfer. Don't send the same transfer again while you wait.";

function openGuideApp(g: TopupGuide) {
  if (g.appScheme) {
    // Try the native app first; if nothing opens within ~1.5s, fall back to the website.
    const timer = setTimeout(() => {
      window.open(g.appUrl, "_blank", "noopener,noreferrer");
    }, 1500);
    const cancel = () => clearTimeout(timer);
    window.addEventListener("pagehide", cancel, { once: true });
    document.addEventListener("visibilitychange", cancel, { once: true });
    window.location.href = g.appScheme;
    return;
  }
  window.open(g.appUrl, "_blank", "noopener,noreferrer");
}

function GuideStep({ n, text }: { n: number; text: string }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{n}</span>
      <span className="text-muted-foreground">{text}</span>
    </li>
  );
}

export function TopupGuides({ account, picked, onPick, all = TOPUP_GUIDES }: {
  /** The confirmed deposit address for the wallet on screen, or null when there is none. */
  account: ReceivingReady | null;
  picked: string | null;
  onPick: (key: string | null) => void;
  all?: TopupGuide[];
}) {
  // No confirmed address: no guide, no list, nothing that tells anyone to send anything.
  if (!account) return null;
  const accepted = networkNames(account.networks);
  const guide = openGuide(picked, account, all);

  if (guide) {
    const network = RECEIVING_CHAINS[guide.chain].name;
    return <div className="space-y-4" data-testid="topup-guide" data-guide={guide.key}>
      <button type="button" onClick={() => onPick(null)} className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <ArrowLeft className="h-3 w-3" /> Back to your deposit address
      </button>
      <h2 className="font-display text-2xl uppercase">Top up from {guide.name}</h2>
      <p className="text-muted-foreground">
        Send <strong>{guide.coin}</strong> on <strong>{network}</strong>. Use this same coin and network in {guide.name}.
      </p>
      <div className="relative overflow-hidden rounded-xl">
        <img src={guide.still} alt={`${guide.name} top-up illustration`} className="w-full" loading="lazy" />
      </div>
      <button type="button" className="w-full break-all rounded-xl border border-border p-3 text-left font-mono text-sm" data-testid="topup-guide-address"
        onClick={async () => { try { await navigator.clipboard.writeText(account.depositAddress); toast.success("Address copied"); } catch { toast.error("Couldn't copy. Select the address and copy it."); } }}>
        {account.depositAddress} <Copy className="ml-1 inline h-3 w-3" />
      </button>
      <ol className="space-y-2">
        <GuideStep n={1} text="Tap your deposit address above to copy it." />
        {guide.steps.map((s, i) => <GuideStep key={i} n={i + 2} text={s} />)}
      </ol>
      <p className="rounded-lg border-2 border-destructive/60 bg-destructive/10 p-3 text-xs text-destructive">
        <strong>This guide sends on {network}.</strong> Your address takes {guide.coin} on {accepted} only. Any other coin or network may not be recoverable.
      </p>
      <p className="text-xs text-muted-foreground" data-testid="topup-after-sending">{AFTER_SENDING}</p>
      <Button variant="outline" className="w-full" onClick={() => openGuideApp(guide)}>
        Open {guide.name} <ExternalLink className="ml-2 h-4 w-4" />
      </Button>
    </div>;
  }

  const fits = guidesFor(account, all);
  if (fits.length === 0) {
    return <p className="text-muted-foreground" data-testid="topup-no-guides">
      We don't have a step-by-step guide for {accepted} yet. Send USDC on {accepted} to the address above from any wallet or exchange that supports it.
    </p>;
  }
  return <div className="space-y-3" data-testid="topup-guide-list">
    <p className="text-muted-foreground">Need a hand sending? Pick where your USDC is and we'll show you what to tap. Your recovery phrase stays on this device.</p>
    <div className="grid grid-cols-2 gap-3">
      {fits.map((g) => (
        <button key={g.key} type="button" onClick={() => onPick(g.key)} data-guide={g.key}
          className="rounded-2xl border border-border bg-card p-4 text-left transition-colors hover:bg-muted">
          <p className="font-display text-lg uppercase">{g.name}</p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            {g.coin} on {RECEIVING_CHAINS[g.chain].name}
          </p>
        </button>
      ))}
    </div>
  </div>;
}
