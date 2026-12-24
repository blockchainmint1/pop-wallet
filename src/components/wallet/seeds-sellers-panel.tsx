import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Loader2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWallet } from "@/lib/wallet/wallet-context";
import { listSeedsTsdOffers } from "@/lib/seeds-offers.functions";
import { type SeedsOffer } from "@/lib/seeds-offers";
import { seedsBuyUrl } from "@/lib/seeds-buy-link";

const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** TSD for sale by people on Seeds. Display and links only: the trade happens on Seeds,
 *  and this wallet's receiving address is shared only when a Seeds button is tapped. */
export function SeedsSellersPanel({ address }: { address: string | null }) {
  const [requested, setRequested] = useState(false);

  if (!requested) return (
    <Button variant="outline" className="min-h-12 w-full rounded-full" onClick={() => setRequested(true)}>
      <Users className="h-4 w-4" /> Buy TSD from a person
    </Button>
  );

  return <SeedsSellers address={address} />;
}

function SeedsSellers({ address }: { address: string | null }) {
  const wallet = useWallet();
  const fetchOffers = useServerFn(listSeedsTsdOffers);
  const usable = wallet.status === "unlocked" && Boolean(address) && wallet.address === address;
  const receiveAddress = usable ? address : null;
  const offers = useQuery({
    queryKey: ["seeds-tsd-offers"],
    queryFn: () => fetchOffers(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  // When the list can't be read, say nothing about it: the button to Seeds becomes the main action.
  const listed = offers.data?.status === "ok" && offers.data.offers.length > 0;
  const openSeeds = receiveAddress && (
    <Button asChild variant={listed || offers.isPending ? "secondary" : "default"} className="min-h-12 w-full rounded-full">
      <a href={seedsBuyUrl({ receiveAddress })} target="_blank" rel="noopener noreferrer">
        {listed ? "Open the Seeds marketplace" : "See TSD sellers on Seeds"} <ExternalLink className="h-4 w-4" />
      </a>
    </Button>
  );

  return (
    <section aria-label="Buy TSD from a person" className="space-y-3 rounded-2xl border border-white/12 bg-white/5 p-4">
      <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Buy TSD from a person</p>
      <p className="text-sm text-muted-foreground">
        Sellers on Seeds, part of the honest.money ecosystem, take Zelle, Venmo, Cash App, bank transfer or cash.
        The trade happens on Seeds and needs a Seeds sign-in.
      </p>

      {receiveAddress ? (
        <div className="rounded-xl border border-white/12 bg-white/5 p-3">
          <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">TSD goes to</p>
          <p data-testid="seeds-receive-address" className="mt-1 break-all font-mono text-xs">{receiveAddress}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Tapping a Seeds button shares this address with Seeds so the TSD comes straight to this wallet.
            Before you pay, check that Seeds shows &ldquo;Coins go to&rdquo; this same address.
          </p>
        </div>
      ) : (
        <p className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-xs">
          Unlock your wallet first, so Seeds knows where to send your TSD.
        </p>
      )}

      {offers.isPending && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading sellers…
        </p>
      )}
      {offers.data?.status === "ok" && offers.data.offers.length === 0 && (
        <p className="rounded-xl border border-white/12 bg-white/5 p-3 text-sm">
          Nobody is selling TSD on Seeds at the moment. Check back soon, or top up with stablecoins instead.
        </p>
      )}
      {offers.data?.status === "ok" && offers.data.offers.length > 0 && (
        <ul className="space-y-2">
          {offers.data.offers.map((o) => <SellerRow key={o.id} offer={o} receiveAddress={receiveAddress} />)}
        </ul>
      )}

      {openSeeds}
      <p className="text-xs text-muted-foreground">
        Only pay a seller inside the Seeds trade room. CryptoPOP never asks you to pay anyone.
      </p>
    </section>
  );
}

function SellerRow({ offer, receiveAddress }: { offer: SeedsOffer; receiveAddress: string | null }) {
  return (
    <li className="space-y-2 rounded-xl border border-white/12 bg-white/5 p-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <a href={offer.sellerUrl} target="_blank" rel="noopener noreferrer" className="block truncate font-display text-base underline-offset-2 hover:underline">
            {offer.seller.handle}
          </a>
          <p className="text-xs text-muted-foreground">
            <span className={offer.seller.online ? "text-primary" : undefined}>{offer.seller.online ? "Online" : "Offline"}</span>
            {" · "}{offer.seller.trades} trades · score {Math.round(offer.seller.score)}
          </p>
        </div>
        <p className="shrink-0 font-mono text-sm">
          {money(offer.price)} <span className="text-xs text-muted-foreground">/ TSD</span>
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        {money(offer.minFiat)} to {money(offer.maxFiat)}
        {offer.feePct > 0 ? ` · ${offer.feePct}% fee` : ""}
        {offer.methods.length ? ` · ${offer.methods.join(", ")}` : ""}
      </p>
      {receiveAddress && (
        <Button asChild className="min-h-11 w-full rounded-full">
          <a href={seedsBuyUrl({ offerId: offer.id, receiveAddress })} target="_blank" rel="noopener noreferrer">
            Buy on Seeds <ExternalLink className="h-4 w-4" />
          </a>
        </Button>
      )}
    </li>
  );
}
