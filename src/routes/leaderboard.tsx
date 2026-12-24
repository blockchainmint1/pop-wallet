import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Heart,
  Loader2,
  QrCode,
  Share2,
  ShoppingBag,
  Trophy,
  Users,
  Gamepad,
} from "lucide-react";
import { toast } from "sonner";
import coin from "@/assets/cryptopop-coin.png";
import { getPopLeaderboard, type LeaderRow } from "@/lib/leaderboard.functions";
import { getAddressRewards, type WalletReward } from "@/lib/wallet-activity.functions";
import { nectarReceiptUrl } from "@/lib/nectarpay";
import { useWallet } from "@/lib/wallet/wallet-context";
import { BottomNav, BottomNavSpacer } from "@/components/bottom-nav";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { UnlockScreen } from "@/components/wallet/unlock-screen";
import { paginatePopHistory } from "@/lib/pop-history-pagination";
import { useAuth } from "@/hooks/use-auth";
import { getMyHmeAffiliate } from "@/lib/hme.functions";
import { openHmeLogin } from "@/lib/hme";
import { shareLink } from "@/lib/share-link";
import { useGiveSelection } from "@/lib/give/use-give-selection";
import { giveTileLine } from "@/lib/give/selection";
import { QRCodeSVG } from "qrcode.react";

export const Route = createFileRoute("/leaderboard")({
  head: () => ({
    meta: [
      { title: "My POP — CryptoPOP Rewards" },
      {
        name: "description",
        content:
          "Your POP rank, points, full point history, and the three ways to earn more: events, shopping, and referrals.",
      },
      { property: "og:title", content: "My POP — CryptoPOP Rewards" },
      {
        property: "og:description",
        content: "Rank, points, point history, and ways to earn POP.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PopPage,
});

function fmt(n: number) {
  return n.toLocaleString();
}

/** Turn a ledger entry into something a person would read. */
function rewardLabel(r: WalletReward) {
  const stored = r.label?.trim();
  if (stored) return stored;
  const source = r.source;
  switch (source) {
    case "event_signup":
      return "Event signup";
    case "event_checkin":
    case "check_in":
      return "Event check-in";
    case "scan":
    case "claim":
      return "Event scan";
    case "referral":
      return "Referral bonus";
    case "quiz":
      return "Quiz reward";
    case "signup":
      return "Welcome bonus";
    case "merchant_reward":
      return "Store reward";
    case "community_reward":
      return "Community reward";
    default:
      return source.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

function sectionTitle(text: string) {
  return (
    <h2 className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
      {text}
    </h2>
  );
}

function PageHeader() {
  return (
    <header className="flex items-center gap-2 border-b border-border px-4 py-4">
      <Link
        to="/"
        aria-label="Back to wallet"
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
      </Link>
      <h1 className="font-display text-2xl font-bold tracking-tight">POP</h1>
    </header>
  );
}

function PopPage() {
  const { address, status, mnemonic } = useWallet();
  const { user, loading: authLoading } = useAuth();
  const fetchAffiliate = useServerFn(getMyHmeAffiliate);
  const memberId = user?.app_metadata?.["hme_member_id"];
  const hasHme = typeof memberId === "string" && memberId.length > 0;
  const affiliate = useQuery({
    queryKey: ["my-hme-affiliate", user?.id, memberId],
    queryFn: () => fetchAffiliate(),
    enabled: !authLoading && hasHme,
    staleTime: 60000,
    retry: false,
  });
  const fetchLeaders = useServerFn(getPopLeaderboard);
  const fetchRewards = useServerFn(getAddressRewards);

  const [leaders, setLeaders] = useState<LeaderRow[] | null>(null);
  const [rewards, setRewards] = useState<WalletReward[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const history = paginatePopHistory(rewards, historyPage);
  const [rank, setRank] = useState<number | null>(null);
  const [points, setPoints] = useState<number | null>(null);
  const [loadingMine, setLoadingMine] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const give = useGiveSelection(mnemonic);
  const giveTile = giveTileLine(give.selection, give.check);
  const qrBox = useRef<HTMLDivElement>(null);
  // Bring the code clear of the bottom bar when it opens, so it can be scanned straight away.
  useEffect(() => {
    if (showQr) qrBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [showQr]);

  useEffect(() => {
    let alive = true;
    void fetchLeaders()
      .then((r) => alive && setLeaders(r.leaders))
      .catch(() => alive && setLeaders([]));
    return () => {
      alive = false;
    };
  }, [fetchLeaders]);

  useEffect(() => {
    setHistoryPage(1);
    if (!address) return;
    let alive = true;
    setLoadingMine(true);
    void fetchRewards({ data: { address } })
      .then((r) => {
        if (!alive) return;
        setRewards(r.rewards);
        setRank(r.rank.rank);
        setPoints(r.rank.awarded ?? 0);
      })
      .catch(() => undefined)
      .finally(() => alive && setLoadingMine(false));
    return () => {
      alive = false;
    };
  }, [address, fetchRewards]);

  // Read the site address only after the page is live in the browser, so the
  // server render never touches `window`.
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const inviteLink = hasHme
    ? affiliate.data?.links?.walletLink ?? ""
    : address && origin ? `${origin}/?ref=${address}` : "";

  const shareInvite = async () => {
    const r = await shareLink(navigator, {
      title: "CryptoPOP Wallet",
      text: "Get the CryptoPOP wallet and earn POP when you shop:",
      url: inviteLink,
    });
    if (r === "copied") toast.success("Invite link copied");
    if (r === "failed") toast.error("Couldn't share. Long-press the link to copy it.");
  };

  const copyInvite = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      toast.success("Invite link copied");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Copy failed — long-press the link to copy it");
    }
  };

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // A reload locks the vault on purpose — the keys never persist — so ask for
  // the password here instead of showing an empty board to someone who has a wallet.
  if (status === "locked") return <UnlockScreen />;

  if (status === "none") {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <PageHeader />
        <main className="mx-auto w-full max-w-md space-y-6 px-4 py-6">
          <Card className="border-white/12 bg-white/5 p-6 text-center">
            <p className="font-display text-2xl font-bold uppercase tracking-tight">
              Set up your wallet
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Your POP lives with your wallet. Create one and this page shows your rank,
              points and history.
            </p>
            <Button asChild size="lg" className="mt-5 w-full rounded-full">
              <Link to="/">Set up wallet</Link>
            </Button>
          </Card>
        </main>
        <BottomNavSpacer />
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <PageHeader />

      <main className="mx-auto w-full max-w-md space-y-6 px-4 py-6">
        {/* Points lead; rank stays secondary in a compact, unframed header. */}
        <section aria-label="Your POP summary" className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-3 border-b border-border pb-5">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase text-muted-foreground">POP points</p>
            <div className="mt-2 flex items-center gap-2">
              <img src={coin} alt="" aria-hidden className="h-8 w-8 shrink-0" />
              <span className="min-w-0 break-words font-display text-5xl font-bold leading-none tabular-nums text-primary">
                {points === null ? "—" : fmt(points)}
              </span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {loadingMine ? "checking your ledger…" : "POP earned, all time"}
            </p>
          </div>
          <div className="min-w-0 border-l border-border pl-3 text-right">
            <p className="flex items-center justify-end gap-1 font-mono text-[10px] uppercase text-muted-foreground">
              <Trophy className="h-3 w-3 shrink-0" /> Your rank
            </p>
            <p className="mt-1 break-words font-display text-2xl font-bold leading-none tabular-nums">
              {rank ? `#${fmt(rank)}` : "—"}
            </p>
            <p className="mt-2 text-[10px] text-muted-foreground">
              {rank
                ? leaders && leaders.length > 1
                  ? `of ${fmt(leaders.length)} earners`
                  : "on the board"
                : "not ranked yet"}
            </p>
          </div>
        </section>

        {/* 3. POINT HISTORY — every credit, newest first */}
        <section>
          {sectionTitle("Point history")}
          <div className="mt-2 divide-y divide-border rounded-2xl border border-border bg-card">
            {!address ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                Set up your wallet to see your point history.
              </p>
            ) : loadingMine ? (
              <div className="flex justify-center p-6">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            ) : rewards.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                No POP yet — check in at an event or pay with TSD to earn your first point.
              </p>
            ) : (
              history.rows.map((r) => (
                <div key={r.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{rewardLabel(r)}</p>
                    <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                      {new Date(r.created_at).toLocaleDateString()}
                      {r.status === "pending" && " · settling"}
                      {r.status === "failed" && " · failed"}
                      {r.tx_hash && (
                        <>
                          {" · "}
                          <a
                            href={`https://mempool.texitcoin.org/tx/${r.tx_hash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            tx
                          </a>
                        </>
                      )}
                      {r.source === "nectarpay" && r.source_id && (
                        <>
                          {" · "}
                          <a
                            href={nectarReceiptUrl(r.source_id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline"
                          >
                            receipt
                          </a>
                        </>
                      )}
                    </p>
                  </div>
                  <span
                    className={`font-display text-sm font-semibold tabular-nums ${
                      r.status === "failed" ? "text-muted-foreground line-through" : "text-primary"
                    }`}
                  >
                    +{fmt(Number(r.amount))}
                  </span>
                </div>
              ))
            )}
          </div>
          {!loadingMine && rewards.length > 0 && (
            <nav aria-label="POP history pagination" className="mt-3 flex items-center justify-between gap-3">
              <Button
                variant="outline"
                size="icon"
                aria-label="Previous POP history page"
                title="Previous page"
                disabled={history.page === 1}
                onClick={() => setHistoryPage(history.page - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span aria-live="polite" aria-atomic="true" className="font-mono text-xs tabular-nums text-muted-foreground">
                Page {history.page} of {history.pageCount}
              </span>
              <Button
                variant="outline"
                size="icon"
                aria-label="Next POP history page"
                title="Next page"
                disabled={history.page === history.pageCount}
                onClick={() => setHistoryPage(history.page + 1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </nav>
          )}
        </section>

        {/* ARCADE — daily games, just for fun (no POP payouts) */}
        <section>
          {sectionTitle("Play")}
          <Link to="/arcade" search={{ game: undefined }} className="mt-2 block">
            <Card className="flex items-center gap-4 border-white/12 bg-white/5 p-4 transition hover:bg-white/10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                <Gamepad className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-base font-semibold uppercase tracking-wide">
                  POP Arcade
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Six new daily games — word, trivia, tiles, crossword, hive, numbers
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-display text-sm font-semibold text-primary">Just for fun</span>
                <ChevronRight className="ml-auto mt-1 h-4 w-4 text-muted-foreground" />
              </span>
            </Card>
          </Link>
        </section>

        {/* 4. WAYS TO EARN — the three doors */}
        <section>
          {sectionTitle("Ways to earn")}
          <div className="mt-2 space-y-3">
            <Link to="/scan" search={{ qr: undefined }} className="block">
              <Card className="flex items-center gap-4 border-white/12 bg-white/5 p-4 transition hover:bg-white/10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <CalendarDays className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-base font-semibold uppercase tracking-wide">
                    Event
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Scan the event check-in QR
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-display text-sm font-semibold text-primary">
                    10 + 25 POP
                  </span>
                  <ChevronRight className="ml-auto mt-1 h-4 w-4 text-muted-foreground" />
                </span>
              </Card>
            </Link>

            <Link to="/merchants" className="block">
              <Card className="flex items-center gap-4 border-white/12 bg-white/5 p-4 transition hover:bg-white/10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <ShoppingBag className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-base font-semibold uppercase tracking-wide">
                    Shop
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Pay with TSD at a NectarPay store
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-display text-sm font-semibold text-primary">
                    1 POP / $1
                  </span>
                  <ChevronRight className="ml-auto mt-1 h-4 w-4 text-muted-foreground" />
                </span>
              </Card>
            </Link>

            <Link to="/give" className="block">
              <Card className="flex items-center gap-4 border-white/12 bg-white/5 p-4 transition hover:bg-white/10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <Heart className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-base font-semibold uppercase tracking-wide">
                    Give
                  </span>
                  <span data-give-tile className={`mt-0.5 flex items-center gap-1 text-xs ${giveTile.on ? "text-foreground" : "text-muted-foreground"}`}>
                    {giveTile.on ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden /> : null}
                    <span className="min-w-0 truncate">{giveTile.text}</span>
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-display text-sm font-semibold text-primary">8% back</span>
                  <ChevronRight className="ml-auto mt-1 h-4 w-4 text-muted-foreground" />
                </span>
              </Card>
            </Link>

            <Card className="border-white/12 bg-white/5 p-4">
              <div className="flex items-center gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <Users className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-base font-semibold uppercase tracking-wide">
                    Refer
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Send a friend your invite link
                  </span>
                </span>
                <span className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 font-mono text-[9px] uppercase tracking-widest text-muted-foreground">
                  soon
                </span>
              </div>
              {inviteLink && !authLoading ? (
                <Button
                  type="button"
                  onClick={copyInvite}
                  variant="outline"
                  aria-label="Copy wallet invite link"
                  className="mt-3 flex h-auto w-full items-center justify-between gap-2 px-3 py-2 text-left font-mono text-[11px] text-muted-foreground"
                >
                  <span className="truncate">{inviteLink}</span>
                  {copied ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                  )}
                </Button>
              ) : null}
              {inviteLink && !authLoading ? (
                <>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Button type="button" onClick={shareInvite}>
                      <Share2 className="mr-2 h-4 w-4" /> Share
                    </Button>
                    <Button type="button" variant="outline" aria-expanded={showQr} onClick={() => setShowQr((v) => !v)}>
                      <QrCode className="mr-2 h-4 w-4" /> {showQr ? "Hide QR code" : "Show QR code"}
                    </Button>
                  </div>
                  {showQr ? (
                    <div ref={qrBox} data-invite-qr className="mt-3 flex flex-col items-center gap-2">
                      <div className="rounded-xl bg-white p-3">
                        <QRCodeSVG value={inviteLink} size={208} level="M" marginSize={1} />
                      </div>
                      <p className="text-center text-xs text-muted-foreground">
                        Have a friend point their phone camera at this code to open your invite link.
                      </p>
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="mt-3 text-xs text-muted-foreground">
                  {authLoading || (hasHme && affiliate.isPending)
                    ? "Checking your Honest Money affiliate link…"
                    : hasHme
                      ? "Your Honest Money affiliate link is temporarily unavailable."
                      : "Your invite link appears once your wallet is set up."}
                </p>
              )}
              {hasHme && affiliate.data?.links ? (
                <p className="mt-2 break-words text-[11px] text-muted-foreground">
                  Your Honest Money link: <a href={affiliate.data.links.defaultLink} target="_blank" rel="noopener noreferrer" className="text-primary underline">{affiliate.data.links.defaultLink}</a>
                </p>
              ) : !hasHme && !authLoading ? (
                <Button variant="link" size="sm" onClick={openHmeLogin} className="mt-1 h-auto px-0 text-xs">
                  Sign in with Honest Money
                </Button>
              ) : hasHme && !affiliate.isPending ? (
                <Button variant="link" size="sm" disabled={affiliate.isFetching} onClick={() => void affiliate.refetch()} className="mt-1 h-auto px-0 text-xs">
                  Try again
                </Button>
              ) : null}
              <p className="mt-2 text-[11px] text-muted-foreground">
                Referral POP isn't live yet. Keep the link — we will tell you the day it starts
                crediting.
              </p>
            </Card>
          </div>
        </section>

      </main>
      <BottomNavSpacer />
      <BottomNav />
    </div>
  );
}
