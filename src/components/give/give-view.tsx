import { Check, Heart, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { causeCaption, searchCharities, type Charity } from "@/lib/give/charities";
import { giveSelection, isChosenCause, type CauseListState } from "@/lib/give/selection";
import type { ServerCheck } from "@/lib/give/choice-client";

/**
 * The Give page's content: what the member supports now, and the lists to pick from.
 * Holds no state of its own, so what it shows depends only on what it is given.
 */
export function GiveView(props: {
  list: Charity[];
  listState: CauseListState;
  /** The saved choice exactly as stored: a short code, or a cause's address. */
  saved: string | null;
  /** Whether the server has confirmed `saved`. Anything but "confirmed" means it is this phone's copy. */
  check: ServerCheck;
  onRecheck: () => void;
  saving: boolean;
  q: string;
  code: string;
  onQ: (v: string) => void;
  onCode: (v: string) => void;
  onUseCode: () => void;
  onChoose: (c: Charity) => void;
  onStop: () => void;
}) {
  const { list, saved, saving, q, code, check } = props;
  const selection = giveSelection(saved, list, props.listState);
  const results = searchCharities(q, list);
  const suggestions = list.filter((c) => c.featured);

  return (
    <>
      <Card className="border-white/12 bg-white/5 p-4">
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">You're supporting</p>
        {selection.state === "chosen" ? (
          <div className="mt-2 flex items-center gap-3">
            <Heart className="h-5 w-5 text-primary" />
            <span className="font-display text-lg uppercase tracking-wide">{selection.cause.name}</span>
          </div>
        ) : selection.state === "none" && check === "unconfirmed" ? (
          <p className="mt-2 text-sm text-muted-foreground">
            We couldn't check whether you have a cause saved, so giving may be on.
          </p>
        ) : selection.state === "none" && check === "checking" ? (
          <p className="mt-2 text-sm text-muted-foreground">Checking your Give choice…</p>
        ) : selection.state === "none" && check === "locked" ? (
          <p className="mt-2 text-sm text-muted-foreground">No cause picked on this phone. Unlock your wallet to check your saved choice.</p>
        ) : selection.state === "none" ? (
          <p className="mt-2 text-sm text-muted-foreground">No cause picked yet. Choose one below.</p>
        ) : selection.state === "checking" ? (
          <p className="mt-2 text-sm text-muted-foreground">Checking your saved cause…</p>
        ) : selection.state === "not-listed" ? (
          <p className="mt-2 text-sm text-muted-foreground">
            The cause you picked isn't in the giving program right now, so your payments go fully to the store.
            If it comes back, giving to it starts again unless you stop it here.
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            You have a cause saved, but the list of causes couldn't be loaded just now, so we can't show its name.
            Giving may still be on.
          </p>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          When you pay at a store in the giving program, 8% goes to your cause, 2% supports the program, and the store gets 90%. It's paid in full. Very small payments (under 50 cents at most stores) go fully to the store.
          With no cause picked, your payments go fully to the store.
        </p>
        {check === "unconfirmed" && (
          <p role="status" className="mt-3 rounded-md border border-primary/40 p-2 text-xs">
            {selection.state === "none"
              ? "Our server didn't answer, so this page can't tell if giving is on or off."
              : "We couldn't confirm this with our server just now. This is the last choice saved on this phone and may be out of date."}{" "}
            <button type="button" className="font-medium text-primary underline" onClick={props.onRecheck}>Check again</button>
          </p>
        )}
        {/* Shown whenever anything is saved, or might be, so giving can always be turned off. */}
        {(selection.state !== "none" || check === "unconfirmed") && (
          <Button size="sm" variant="ghost" className="mt-2 px-0" disabled={saving} onClick={props.onStop}>
            Stop giving
          </Button>
        )}
      </Card>

      <section className="space-y-2">
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Have a code?</p>
        <div className="flex gap-2">
          <Input value={code} onChange={(e) => props.onCode(e.target.value)} placeholder="e.g. CCV" className="uppercase" onKeyDown={(e) => e.key === "Enter" && props.onUseCode()} />
          <Button onClick={props.onUseCode} disabled={!code.trim()}>Use code</Button>
        </div>
      </section>

      <section className="space-y-2" data-list="suggested">
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Suggested</p>
        {suggestions.map((c) => <CharityRow key={c.address} c={c} chosen={isChosenCause(selection, c)} onChoose={props.onChoose} />)}
      </section>

      <section className="space-y-2" data-list="search">
        <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Search</p>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => props.onQ(e.target.value)} placeholder="Church or charity name" className="pl-9" />
        </div>
        {results.length ? (
          results.map((c) => <CharityRow key={c.address} c={c} chosen={isChosenCause(selection, c)} onChoose={props.onChoose} />)
        ) : (
          <p className="text-sm text-muted-foreground">No matches yet. More causes are on the way.</p>
        )}
      </section>
    </>
  );
}

function CharityRow({ c, chosen, onChoose }: { c: Charity; chosen: boolean; onChoose: (c: Charity) => void }) {
  return (
    <Card className="flex items-center gap-3 border-white/12 bg-white/5 p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
        <Heart className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-base uppercase tracking-wide">{c.name}</span>
        <span className="block text-xs text-muted-foreground">{causeCaption(c)}</span>
      </span>
      {chosen ? (
        <span className="flex items-center gap-1 text-xs text-primary"><Check className="h-4 w-4" />Chosen</span>
      ) : (
        <Button size="sm" variant="outline" onClick={() => onChoose(c)}>Choose</Button>
      )}
    </Card>
  );
}
