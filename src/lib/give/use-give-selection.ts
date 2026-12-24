import { useEffect, useState } from "react";
import { parseSignedCauses, type Charity } from "./charities";
import { getSignedCauses } from "./causes.functions";
import { getGiveRecipient } from "./recipient.functions";
import { loadChoice, phoneChoiceStore } from "./choice-client";
import { giveSelection, type CauseListState, type GiveSelection } from "./selection";
import { ownerEnvelope } from "@/lib/wallet/nfc-cards";

/**
 * The member's Give choice for places that only show it (the POP page tile).
 * Starts from this phone's copy, then takes the account's saved choice when
 * the wallet is unlocked and the server answers. Names come only from
 * NectarPay's verified list.
 */
export function useGiveSelection(mnemonic: string | null): GiveSelection {
  const [saved, setSaved] = useState<string | null>(null);
  const [list, setList] = useState<Charity[]>([]);
  const [listState, setListState] = useState<CauseListState>("loading");

  useEffect(() => {
    let alive = true;
    setSaved(phoneChoiceStore.get());
    getSignedCauses()
      .then((r) => {
        if (!alive) return;
        const verified = parseSignedCauses(r);
        if (verified?.length) setList(verified);
        setListState(verified ? "verified" : "unavailable");
      })
      .catch(() => alive && setListState("unavailable"));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!mnemonic) return;
    let alive = true;
    void loadChoice(() => getGiveRecipient({ data: ownerEnvelope(mnemonic, "give-get", {}) }), phoneChoiceStore).then((r) => alive && setSaved(r.saved));
    return () => { alive = false; };
  }, [mnemonic]);

  return giveSelection(saved, list, listState);
}
