import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { approvePayment, notApprovedMessage } from "@/lib/wallet/payment-approval";
import { BottomNav, BottomNavSpacer } from "@/components/bottom-nav";
import { GiveView } from "@/components/give/give-view";
import type { CauseListState } from "@/lib/give/selection";
import { changeChoice, loadChoice, type ChoiceStore, type ServerCheck } from "@/lib/give/choice-client";
import { CHARITIES, CHOSEN_CHARITY_KEY, findByCode, parseSignedCauses, type Charity } from "@/lib/give/charities";
import { getSignedCauses } from "@/lib/give/causes.functions";
import { getGiveRecipient, setGiveRecipient } from "@/lib/give/recipient.functions";
import { ownerEnvelope } from "@/lib/wallet/nfc-cards";
import { useWallet } from "@/lib/wallet/wallet-context";

export const Route = createFileRoute("/give")({
  head: () => ({
    meta: [
      { title: "Give — Choose a cause | CryptoPOP" },
      { name: "description", content: "Pick a church or charity to support. A share of every eGiving purchase goes to them." },
      { property: "og:title", content: "Give — Choose a cause | CryptoPOP" },
      { property: "og:description", content: "Pick a church or charity to support with your everyday spending." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GivePage,
});

/** This phone's own copy of the choice. */
const choiceStore: ChoiceStore = {
  get: () => localStorage.getItem(CHOSEN_CHARITY_KEY),
  set: (code) => (code ? localStorage.setItem(CHOSEN_CHARITY_KEY, code) : localStorage.removeItem(CHOSEN_CHARITY_KEY)),
};

function GivePage() {
  const [chosen, setChosen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [code, setCode] = useState("");

  const [list, setList] = useState<Charity[]>(CHARITIES);
  const [listState, setListState] = useState<CauseListState>("loading");
  const { mnemonic } = useWallet();
  const [saving, setSaving] = useState(false);

  const [check, setCheck] = useState<ServerCheck>("locked");

  // The saved choice (used by card taps too) wins over this phone's copy, but
  // only when the server actually answers. A failed check keeps the phone's copy.
  const recheck = useCallback(() => {
    if (!mnemonic) return setCheck("locked");
    setCheck("checking");
    void loadChoice(() => getGiveRecipient({ data: ownerEnvelope(mnemonic, "give-get", {}) }), choiceStore).then((r) => {
      setChosen(r.saved);
      setCheck(r.check);
    });
  }, [mnemonic]);
  useEffect(() => recheck(), [recheck]);

  useEffect(() => {
    setChosen(choiceStore.get());
    getSignedCauses()
      .then((r) => {
        const verified = parseSignedCauses(r);
        if (verified && verified.length) setList(verified);
        // A list that fails its signature check is not trusted to say a cause is gone.
        setListState(verified ? "verified" : "unavailable");
      })
      .catch(() => setListState("unavailable"));
  }, []);

  async function save(c: Charity | null) {
    if (!mnemonic) return toast.error("Unlock your wallet first to save your Give choice");
    // Face ID / fingerprint first, while the tap still counts on phone browsers.
    if (!(await approvePayment(mnemonic, "Approve your Give choice"))) return toast.error(notApprovedMessage("change"));
    setSaving(true);
    try {
      const r = await changeChoice((code) => setGiveRecipient({ data: ownerEnvelope(mnemonic, "give-set", { code }) }), choiceStore, c);
      if (!r.ok) return void toast.error(r.message); // nothing changed: the saved cause and Stop giving stay as they were
      setChosen(r.saved);
      setCheck("confirmed");
      toast.success(r.message);
    } finally {
      setSaving(false);
    }
  }
  const choose = (c: Charity) => void save(c);

  function applyCode() {
    const c = findByCode(code, list);
    if (!c) return toast.error("We couldn't find that code. Check it and try again.");
    setCode("");
    choose(c);
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto max-w-md space-y-6 px-4 pb-6 pt-5">
        <div className="flex items-center gap-3">
          <Link to="/leaderboard" aria-label="Back" className="rounded-full p-2 hover:bg-white/10">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="font-display text-3xl uppercase tracking-wide">Give</h1>
        </div>

        <GiveView
          list={list}
          listState={listState}
          saved={chosen}
          check={check}
          onRecheck={recheck}
          saving={saving}
          q={q}
          code={code}
          onQ={setQ}
          onCode={setCode}
          onUseCode={applyCode}
          onChoose={choose}
          onStop={() => void save(null)}
        />
      </main>
      <BottomNavSpacer />
      <BottomNav />
    </div>
  );
}
