/**
 * Give causes (churches, nonprofits) and their wallets come ONLY from
 * NectarPay's signed causes list, fetched fresh before every Give payment —
 * never saved or built into the app, so retired addresses stop at once.
 * The program's 2% wallet comes from the same signed list (program_address).
 */

/** Longest cause code the wallet saves. A cause NectarPay lists without a
 *  short code is known by its address, which is longer than any short code. */
export const GIVE_CODE_MAX = 64;

/** Discount used when paying a plain address (no NectarPay invoice). */
export const GIVE_DEFAULT_DISCOUNT_PCT = 10;
