/**
 * Read one NFC card's ID with the browser's own reader (Web NFC: Chrome on
 * Android). Returns a normalized ID.
 */
import { normalizeUid } from "@/lib/wallet/nfc-cards";

export function nfcReadAvailable(): boolean {
  return typeof window !== "undefined" && "NDEFReader" in window;
}

export async function readCardId(timeoutMs = 30000): Promise<string> {
  const Reader = (window as unknown as { NDEFReader?: new () => any }).NDEFReader;
  if (!Reader) throw new Error("Card reading isn't available on this device");
  const reader = new Reader();
  const ctrl = new AbortController();
  await reader.scan({ signal: ctrl.signal });
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error("No card detected"));
    }, timeoutMs);
    reader.onreading = (e: { serialNumber?: string }) => {
      clearTimeout(timer);
      ctrl.abort();
      resolve(normalizeUid(e.serialNumber ?? ""));
    };
    reader.onreadingerror = () => {
      clearTimeout(timer);
      ctrl.abort();
      reject(new Error("Couldn't read that card — try again"));
    };
  });
}
