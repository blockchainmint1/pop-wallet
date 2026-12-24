// Link from the wallet to a TSD purchase on Seeds. It carries the wallet's own
// TSD receiving address so Seeds can deliver the coins here. The address is
// public (never a key), is added only when it is a valid TXC/TSD address, and
// leaves the device only when the person taps the link.
import { OFFER_ID, SEEDS_MARKET_URL } from "./seeds-offers";
import { isValidTxcAddress } from "./wallet";

/** This app's short key on Seeds (2 to 20 lowercase letters, digits or hyphens): the wallet's
 *  honest.money site code. Seeds saves it as an unverified note; it is never shown. */
export const SEEDS_APP_KEY = "pop-wallet";

export function seedsBuyUrl(opts: { offerId?: string; receiveAddress?: string | null } = {}): string {
  const url = new URL(SEEDS_MARKET_URL);
  url.searchParams.set("asset", "TSD");
  if (opts.offerId && OFFER_ID.test(opts.offerId)) url.searchParams.set("offer", opts.offerId);
  if (opts.receiveAddress && isValidTxcAddress(opts.receiveAddress)) {
    url.searchParams.set("to", opts.receiveAddress);
    url.searchParams.set("app", SEEDS_APP_KEY);
  }
  return url.toString();
}
