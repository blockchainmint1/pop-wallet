// One Give sale from start to finish, as the wallet does it at checkout:
// pick a cause, scan a Give store's bill, split three ways, check, sign.
// Uses NectarPay's real signed list and the real builder, checker and signer;
// only the chain lookups are stood in for. Nothing is broadcast.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as bitcoin from "bitcoinjs-lib";
import { z } from "zod";
import { MNEMONIC, NETWORK } from "@/lib/test-support/fake-chain";
import { REAL_SIGNED_CAUSES } from "@/lib/test-support/signed-causes";
import { deriveTxcAddress } from "@/lib/wallet";
import { parseSignedCauses, parseSignedProgramAddress } from "./charities";
import { GIVE_CODE_MAX } from "./constants";
import { giveSplitFor, resolveRecipient } from "./split-rule";
import { buildUnsignedSplitSend } from "@/lib/send.server";
import { isRelayableOmniPayload, validateSplitSend } from "@/lib/wallet/transaction-policy";
import { signSplitPsbt } from "@/lib/wallet/sign";

const wallet = deriveTxcAddress(MNEMONIC);
const MERCHANT = "TrWxgEwo2HuhCSEJXfhD2fJnJbUzpTnU9t";
const PROGRAM = "TnrA8dWd4eYZekRVHXZjmwMznEDsVGdpsg";
const addressOf = (script: Uint8Array) => bitcoin.address.fromOutputScript(script, NETWORK);

/** The wallet holds one confirmed TXC coin for the network fee. */
function chainWithOneCoin(value = 2_000_000) {
  const tx = new bitcoin.Transaction();
  tx.addInput(Buffer.alloc(32, 7), 0);
  tx.addOutput(bitcoin.address.toOutputScript(wallet, NETWORK), BigInt(value));
  const reply = (body: unknown, text = false) => new Response(text ? String(body) : JSON.stringify(body), { status: 200 });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/v1/fees/recommended")) return reply({ fastestFee: 10, minimumFee: 1 });
    if (url.endsWith(`/address/${wallet}/utxo`)) return reply([{ txid: tx.getId(), vout: 0, value, status: { confirmed: true } }]);
    if (url.endsWith(`/tx/${tx.getId()}/hex`)) return reply(tx.toHex(), true);
    throw new Error(`unexpected request: ${url}`);
  }));
}

describe("a Give sale, start to finish", () => {
  beforeEach(() => chainWithOneCoin());
  afterEach(() => vi.unstubAllGlobals());

  // What NectarPay's signed list gives the wallet (checked with the real signature).
  const causes = parseSignedCauses(REAL_SIGNED_CAUSES)!;
  const programAddress = parseSignedProgramAddress(REAL_SIGNED_CAUSES);
  // What a Give store's bill says, as the invoice reader hands it over.
  const egiving = { accepted: true, discountPct: 10, programAddress: PROGRAM };

  it("1. the member's choice can be saved: a real cause, known by its address", () => {
    const picked = causes[0];
    expect(picked.name).toBe("Canyon Church of Christ");
    expect(z.string().max(GIVE_CODE_MAX).safeParse(picked.code).success).toBe(true);
    expect(resolveRecipient(picked.code, causes)).toEqual({ code: picked.code, name: picked.name, address: picked.address });
  });

  it("2-3. a $25.00 bill at a Give store is set up as 90% store, 8% cause, 2% program", () => {
    const split = giveSplitFor({ egiving, recipientCode: causes[0].code, causes, programAddress, total: 25, merchant: MERCHANT })!;
    expect(programAddress).toBe(PROGRAM);
    expect(split.recipients).toEqual([
      { to: MERCHANT, amount: 22.5 },
      { to: causes[0].address, amount: 2 },
      { to: PROGRAM, amount: 0.5 },
    ]);
    expect(split.recipients.reduce((t, r) => t + r.amount, 0)).toBe(25); // the shopper pays the price, no more
  });

  it("4. the payment that is signed carries exactly those three amounts to those three addresses", async () => {
    const split = giveSplitFor({ egiving, recipientCode: causes[0].code, causes, programAddress, total: 25, merchant: MERCHANT })!;
    const intent = { from: wallet, recipients: split.recipients };
    const built = await buildUnsignedSplitSend(intent);
    // The same check the phone runs before it will sign.
    expect(validateSplitSend(built.psbtBase64, intent, [wallet]).feeSats).toBe(built.feeSats);
    const tx = bitcoin.Transaction.fromHex(signSplitPsbt(built.psbtBase64, MNEMONIC, intent));

    // One transaction: token instruction, three recipients, change back to the member.
    expect(tx.outs.length).toBe(5);
    expect(tx.outs.slice(1).map((o) => addressOf(o.script))).toEqual([MERCHANT, causes[0].address, PROGRAM, wallet]);

    // The token instruction: TSD, send-to-many, output 1 gets 22.50, output 2 gets 2.00, output 3 gets 0.50.
    const chunks = bitcoin.script.decompile(tx.outs[0].script)!;
    expect(chunks[0]).toBe(bitcoin.opcodes.OP_RETURN);
    const payload = chunks[1] as Uint8Array;
    expect(isRelayableOmniPayload(payload)).toBe(true);
    const v = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    expect(v.getUint16(6)).toBe(7); // send-to-many
    expect(v.getUint8(12)).toBe(3);
    const shares = [0, 1, 2].map((i) => ({ output: v.getUint8(13 + i * 9), tsd: Number(v.getBigUint64(14 + i * 9)) / 1e8 }));
    expect(shares).toEqual([{ output: 1, tsd: 22.5 }, { output: 2, tsd: 2 }, { output: 3, tsd: 0.5 }]);
  });

  it("the phone refuses to sign if the builder moved any share to another address", async () => {
    const split = giveSplitFor({ egiving, recipientCode: causes[0].code, causes, programAddress, total: 25, merchant: MERCHANT })!;
    const tampered = await buildUnsignedSplitSend({ from: wallet, recipients: [split.recipients[0], { to: causes[1].address, amount: 2 }, split.recipients[2]] });
    expect(() => validateSplitSend(tampered.psbtBase64, { from: wallet, recipients: split.recipients }, [wallet])).toThrow();
  });

  it("no cause picked, or a store outside Give: the store gets the whole bill", () => {
    const base = { egiving, causes, programAddress, total: 25, merchant: MERCHANT };
    expect(giveSplitFor({ ...base, recipientCode: null })).toBeNull();
    expect(giveSplitFor({ ...base, recipientCode: causes[0].code, egiving: { accepted: false, discountPct: null } })).toBeNull();
  });

  it("a bill under the 50-cent minimum is not split", () =>
    expect(giveSplitFor({ egiving, recipientCode: causes[0].code, causes, programAddress, total: 0.33, merchant: MERCHANT })).toBeNull());
});
