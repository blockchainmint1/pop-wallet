/** "100 TSD and 1 TXC" for the card funding button; empty when nothing valid is entered. */
export function fundLabel(tsdText: string, txcText: string): string {
  const tsd = Number(tsdText), txc = Number(txcText);
  if (!(tsd >= 0 && txc >= 0) || (!tsd && !txc)) return "";
  return [tsd ? `${tsd} TSD` : "", txc ? `${txc} TXC` : ""].filter(Boolean).join(" and ");
}
