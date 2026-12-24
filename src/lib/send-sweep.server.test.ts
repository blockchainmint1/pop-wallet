// The real unsigned-send builder, run against a pretend chain, then checked by
// the wallet's own on-device validator exactly as the card page does.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as bitcoin from "bitcoinjs-lib";
import { signPocketSend } from "./wallet/nfc-cards";
import { sweepIntent, sweepableTsd, NO_TXC_FOR_FEE, TOO_LITTLE_TXC } from "./send-sweep";
import { buildUnsignedSend } from "./send.server";
import { fakeChain, feeFor, MNEMONIC, NETWORK } from "./test-support/fake-chain";

afterEach(() => vi.unstubAllGlobals());

describe("server builder: emptying a card pocket", () => {
  it("spends every coin, sends TSD with all leftover TXC, and leaves no change", async () => {
    const { pocket, wallet } = fakeChain({ coins: [600_000, 300_000, 150_000] });
    const built = await buildUnsignedSend({
      asset: "tsd",
      from: pocket,
      to: wallet,
      amount: 42.5,
      sweepTxc: true,
    });
    const fee = feeFor(3, "tsd");
    expect(built.inputCount).toBe(3);
    expect(built.remainingInputs).toBe(0);
    expect(built.recipientSats).toBe(1_050_000 - fee);
    expect(built.feeSats).toBe(fee);
    expect(built.totalSats).toBe(1_050_000);

    const intent = sweepIntent("tsd", wallet, 42.5, built.recipientSats);
    const tx = bitcoin.Transaction.fromHex(signPocketSend(built.psbtBase64, MNEMONIC, 7, intent));
    expect(tx.ins).toHaveLength(3);
    expect(tx.outs).toHaveLength(2); // token payload + the wallet; nothing back to the pocket
    expect(tx.outs[0]?.value).toBe(0n);
    expect(bitcoin.address.fromOutputScript(tx.outs[1]!.script, NETWORK)).toBe(wallet);
    expect(tx.outs[1]?.value).toBe(BigInt(1_050_000 - fee));
  });

  it("moves leftover TXC on its own when the pocket has no TSD", async () => {
    const { pocket, wallet } = fakeChain({ coins: [80_000, 40_000] });
    // `amount` is ignored for a TXC sweep; the page passes the balance it saw.
    const built = await buildUnsignedSend({
      asset: "txc",
      from: pocket,
      to: wallet,
      amount: 0.0012,
      sweepTxc: true,
    });
    const fee = feeFor(2, "txc");
    expect(built.recipientSats).toBe(120_000 - fee);
    const intent = sweepIntent("txc", wallet, 0, built.recipientSats);
    const tx = bitcoin.Transaction.fromHex(signPocketSend(built.psbtBase64, MNEMONIC, 7, intent));
    expect(tx.outs).toHaveLength(1);
    expect(tx.outs[0]?.value).toBe(BigInt(120_000 - fee));
  });

  it("says so plainly when only fee dust is left", async () => {
    const { pocket, wallet } = fakeChain({ coins: [11_000] });
    await expect(
      buildUnsignedSend({
        asset: "txc",
        from: pocket,
        to: wallet,
        amount: 0.00011,
        sweepTxc: true,
      }),
    ).rejects.toThrow(TOO_LITTLE_TXC);
  });

  it("says so plainly when there is no TXC at all", async () => {
    const { pocket, wallet } = fakeChain({ coins: [] });
    await expect(
      buildUnsignedSend({ asset: "tsd", from: pocket, to: wallet, amount: 5, sweepTxc: true }),
    ).rejects.toThrow(NO_TXC_FOR_FEE);
  });

  it("refuses to empty an address and name a TXC amount at once", async () => {
    const { pocket, wallet } = fakeChain({ coins: [600_000] });
    await expect(
      buildUnsignedSend({
        asset: "tsd",
        from: pocket,
        to: wallet,
        amount: 1,
        txcAmount: 0.001,
        sweepTxc: true,
      }),
    ).rejects.toThrow("cannot also name");
  });

  it("leaves ordinary sends exactly as they were: one coin, change back to the sender", async () => {
    const { pocket, wallet } = fakeChain({ coins: [600_000, 300_000] });
    const built = await buildUnsignedSend({ asset: "tsd", from: pocket, to: wallet, amount: 5 });
    expect(built.inputCount).toBe(1);
    expect(built.recipientSats).toBe(10_000);
    expect(built.feeSats).toBe(feeFor(1, "tsd"));
    const tx = bitcoin.Transaction.fromHex(
      signPocketSend(built.psbtBase64, MNEMONIC, 7, { asset: "tsd", to: wallet, amount: 5 }),
    );
    expect(tx.outs).toHaveLength(3);
    expect(bitcoin.address.fromOutputScript(tx.outs[2]!.script, NETWORK)).toBe(pocket);
    expect(tx.outs[2]?.value).toBe(BigInt(600_000 - 10_000 - feeFor(1, "tsd")));
  });
});

describe("server builder: the 100-coin limit is kept and what is left is reported", () => {
  for (const [count, taken, left] of [
    [99, 99, 0],
    [100, 100, 0],
    [101, 100, 1],
    [201, 100, 101],
  ] as const) {
    it(`${count} coins: takes ${taken}, reports ${left} left`, async () => {
      const { pocket, wallet } = fakeChain({ coins: Array(count).fill(1_000_000) });
      const built = await buildUnsignedSend({
        asset: "txc",
        from: pocket,
        to: wallet,
        amount: count / 100,
        sweepTxc: true,
      });
      expect(built.inputCount).toBe(taken);
      expect(built.remainingInputs).toBe(left);
      expect(built.totalSats).toBe(taken * 1_000_000);
      const intent = sweepIntent("txc", wallet, 0, built.recipientSats);
      expect(
        bitcoin.Transaction.fromHex(signPocketSend(built.psbtBase64, MNEMONIC, 7, intent)).ins,
      ).toHaveLength(taken);
    });
  }
});

// The three checks from the release review (audit-probe.test.ts). Each one
// asserted a limitation; each now asserts the agreed behaviour.
describe("release review probes, now passing for the right reason", () => {
  it("101 coins: the coin left behind is reported, so the caller knows the pocket is not empty", async () => {
    const { pocket, wallet } = fakeChain({ coins: Array(101).fill(1_000_000) });
    const b = await buildUnsignedSend({
      asset: "txc",
      from: pocket,
      to: wallet,
      amount: 1.01,
      sweepTxc: true,
    });
    expect(b.inputCount).toBe(100);
    expect(101_000_000 - b.totalSats).toBe(1_000_000);
    expect(b.remainingInputs).toBe(1);
  });
  it("rounding: the 15,000,000,006 sat transfer is built so the device accepts it", async () => {
    const { pocket, wallet } = fakeChain({ coins: [15_000_000_006 + feeFor(1, "tsd")] });
    const b = await buildUnsignedSend({
      asset: "tsd",
      from: pocket,
      to: wallet,
      amount: 1,
      sweepTxc: true,
    });
    expect(15_000_000_006 - b.recipientSats).toBeGreaterThan(0);
    expect(15_000_000_006 - b.recipientSats).toBeLessThan(64);
    const tx = bitcoin.Transaction.fromHex(
      signPocketSend(b.psbtBase64, MNEMONIC, 7, sweepIntent("tsd", wallet, 1, b.recipientSats)),
    );
    expect(tx.outs[1]?.value).toBe(BigInt(b.recipientSats));
  });
  it("fractional cents: the wallet sends whole cents and the device accepts it", async () => {
    const { pocket, wallet } = fakeChain({ coins: [1_000_000] });
    const { send, residual } = sweepableTsd(1.001);
    expect({ send, residual }).toEqual({ send: 1, residual: 0.001 });
    const b = await buildUnsignedSend({
      asset: "tsd",
      from: pocket,
      to: wallet,
      amount: send,
      sweepTxc: true,
    });
    expect(() =>
      signPocketSend(b.psbtBase64, MNEMONIC, 7, sweepIntent("tsd", wallet, send, b.recipientSats)),
    ).not.toThrow();
    // The on-device cents rule itself is unchanged: a sub-cent amount is still refused.
    const raw = await buildUnsignedSend({
      asset: "tsd",
      from: pocket,
      to: wallet,
      amount: 1.001,
      sweepTxc: true,
    });
    expect(() =>
      signPocketSend(
        raw.psbtBase64,
        MNEMONIC,
        7,
        sweepIntent("tsd", wallet, 1.001, raw.recipientSats),
      ),
    ).toThrow("TSD amounts must use at most two decimal places");
  });
});
