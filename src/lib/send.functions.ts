/**
 * Non-custodial send RPC. The server only ever sees an unsigned transaction
 * or an already-signed raw hex — never a key or mnemonic.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const Addr = z.string().min(20).max(64).regex(/^[A-Za-z0-9]+$/);

const PrepareInput = z.object({
  asset: z.enum(["tsd", "txc"]),
  from: Addr,
  to: Addr,
  amount: z.number().positive().finite(),
  txcAmount: z.number().positive().finite().max(10_000).optional(),
  txcParts: z.number().int().min(2).max(8).optional(),
  exclude: z.array(z.string().regex(/^[0-9a-f]{64}:\d+$/)).max(200).optional(),
  /** Empty the address: all TXC left after the fee goes to the recipient. */
  sweepTxc: z.boolean().optional(),
});

const BroadcastInput = z.object({
  rawHex: z.string().min(20).max(200_000).regex(/^[0-9a-fA-F]+$/),
  nectarInvoiceId: z.string().uuid().optional(),
});

export const prepareSend = createServerFn({ method: "POST" })
  .inputValidator((input) => PrepareInput.parse(input))
  .handler(async ({ data }) => {
    const { buildUnsignedSend } = await import("./send.server");
    const built = await buildUnsignedSend(data);
    return {
      psbtBase64: built.psbtBase64,
      feeSats: built.feeSats,
      inputCount: built.inputCount,
      totalSats: built.totalSats,
      recipientSats: built.recipientSats,
      remainingInputs: built.remainingInputs,
      inputs: built.inputs,
      feeRate: built.feeRate,
    };
  });

export const broadcastSignedTx = createServerFn({ method: "POST" })
  .inputValidator((input) => BroadcastInput.parse(input))
  .handler(async ({ data }) => {
    const { broadcastRaw, CoinsSpentError } = await import("./send.server");
    try {
      const txid = await broadcastRaw(data.rawHex);
      if (data.nectarInvoiceId) {
        const invoiceId = data.nectarInvoiceId;
        const { afterResponseWithin } = await import("./background.server");
        // NectarPay normally acknowledges in under 200 ms. Start the notice in
        // this request (background-only work was being cut off in production),
        // but never hold up the wallet for more than 3 seconds or turn a
        // successful broadcast into a failure because a progress hint failed.
        await afterResponseWithin(async () => {
          const { notifyBroadcastProgress } = await import("./nectarpay-progress.server");
          await notifyBroadcastProgress(invoiceId, txid, data.rawHex);
        }, 3000, "NectarPay progress");
      }
      return { ok: true as const, txid };
    } catch (e) {
      if (e instanceof CoinsSpentError) return { ok: false as const, spent: e.outpoints, error: e.message };
      const msg = e instanceof Error ? e.message : String(e);
      const conflict = /conflict|missingorspent|just used/i.test(msg);
      return { ok: false as const, spent: conflict ? null : undefined, error: msg };
    }
  });

const SplitInput = z.object({
  from: Addr,
  recipients: z.array(z.object({ to: Addr, amount: z.number().positive().finite().max(1_000_000) })).min(1).max(3),
  exclude: z.array(z.string().regex(/^[0-9a-f]{64}:\d+$/)).max(200).optional(),
});

/** Unsigned TSD Send-To-Many (giving split). The phone validates and signs. */
export const prepareSplitSend = createServerFn({ method: "POST" })
  .inputValidator((input) => SplitInput.parse(input))
  .handler(async ({ data }) => {
    const { buildUnsignedSplitSend } = await import("./send.server");
    const built = await buildUnsignedSplitSend(data);
    return { psbtBase64: built.psbtBase64, feeSats: built.feeSats, inputs: built.inputs };
  });
