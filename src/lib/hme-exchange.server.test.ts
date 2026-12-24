// The decision that matters most in Sign in with Honest Money: which CryptoPOP
// account a membership may be joined to, and when. The account service and
// the tables are played in memory; the code under test is the real one.
import { describe, expect, it, vi } from "vitest";
import { confirmLink, exchangeTicket, type ExchangeDeps } from "./hme-exchange.server";
import { MAX_TRIES, type LinkStore, type PendingLink } from "./hme-link.server";
import type { HmeTicket } from "./hme.server";

type User = { id: string; email: string; app_metadata: Record<string, unknown> };
const MEMBER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const OTHER_MEMBER = "ffffffff-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function world() {
  const users: User[] = [];
  const identities: { member_id: string; user_id: string }[] = [];
  const nonces = new Set<string>();
  const sessions = new Map<string, string>(); // session token -> user id
  const tickets = new Map<string, HmeTicket>();
  const sent: { to: string; code: string }[] = [];
  const reported: string[] = [];
  const rows: (PendingLink & { created_at: string })[] = [];
  let n = 0;
  const newUser = (email: string, app_metadata: Record<string, unknown> = {}) => {
    const u = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, email, app_metadata };
    users.push(u);
    return u;
  };
  const byEmail = (email: string) => users.find((u) => u.email.toLowerCase() === email.toLowerCase());

  const admin = {
    from(table: string) {
      if (table === "hme_sso_nonces")
        return {
          delete: () => ({ lt: async () => ({ error: null }) }),
          insert: async (r: { nonce: string }) => {
            if (nonces.has(r.nonce)) return { error: { message: "duplicate" } };
            nonces.add(r.nonce);
            return { error: null };
          },
        };
      if (table === "hme_member_identities")
        return {
          select: () => ({
            eq: (col: "member_id" | "user_id", v: string) => ({
              maybeSingle: async () => ({ data: identities.find((i) => i[col] === v) ?? null, error: null }),
            }),
          }),
          insert: async (r: { member_id: string; user_id: string }) => {
            // member_id is the primary key and user_id is unique, as in the database.
            if (identities.some((i) => i.member_id === r.member_id || i.user_id === r.user_id)) return { error: { message: "duplicate" } };
            identities.push({ ...r });
            return { error: null };
          },
        };
      throw new Error(`unexpected table ${table}`);
    },
    auth: {
      getUser: async (token: string) => {
        const u = users.find((x) => x.id === sessions.get(token));
        return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: "bad token" } };
      },
      admin: {
        getUserById: async (id: string) => ({ data: { user: users.find((u) => u.id === id) ?? null }, error: null }),
        createUser: async (a: { email: string; app_metadata: Record<string, unknown> }) => {
          if (byEmail(a.email)) return { data: { user: null }, error: { message: "already registered" } };
          return { data: { user: newUser(a.email, a.app_metadata) }, error: null };
        },
        generateLink: async (a: { email: string }) => {
          const u = byEmail(a.email) ?? newUser(a.email);
          return { data: { user: { ...u, app_metadata: { ...u.app_metadata } }, properties: { hashed_token: `token-for:${u.id}` } }, error: null };
        },
        updateUserById: async (id: string, a: { app_metadata: Record<string, unknown> }) => {
          const u = users.find((x) => x.id === id)!;
          u.app_metadata = a.app_metadata;
          return { data: { user: u }, error: null };
        },
      },
    },
  };

  const store: LinkStore = {
    sentSince: async (userId, since) => rows.filter((r) => r.user_id === userId && r.created_at >= since).length,
    retireMember: async (m) => void rows.filter((r) => r.member_id === m && !r.used_at).forEach((r) => (r.used_at = "x")),
    add: async (row) => void rows.push({ ...row, attempts: 0, used_at: null, created_at: new Date().toISOString() }),
    attempt: async (id) => {
      const r = rows.find((x) => x.id === id);
      if (!r || r.used_at || Date.parse(r.expires_at) <= Date.now() || r.attempts >= MAX_TRIES) return null;
      r.attempts += 1;
      return { ...r };
    },
    use: async (id) => {
      const r = rows.find((x) => x.id === id);
      if (!r || r.used_at) return false;
      r.used_at = "x";
      return true;
    },
    forget: async () => undefined,
  };

  const deps = (bearer: string | null = null): ExchangeDeps => ({
    admin: admin as unknown as ExchangeDeps["admin"],
    bearer,
    verifyTicket: async (t) => {
      const ticket = tickets.get(t);
      if (!ticket) throw new Error("bad_signature");
      return ticket;
    },
    link: { store, key: "audit-test-only-site-key", send: async (to, code) => void sent.push({ to, code }) },
    report: (m) => void reported.push(m),
  });
  let t = 0;
  const ticket = (over: Partial<HmeTicket> = {}) => {
    const name = `ticket-${++t}`;
    tickets.set(name, { iss: "honest.money", site: "pop-wallet", minerId: MEMBER, email: "Jo@Example.org", exp: 0, nonce: `nonce-${t}`, ...over });
    return name;
  };
  return { users, identities, sessions, sent, reported, rows, newUser, deps, ticket };
}
const quiet = () => vi.spyOn(console, "info").mockImplementation(() => undefined);

describe("a member with no CryptoPOP account yet", () => {
  it("gets a new account, joined to the membership, with no email step", async () => {
    const w = world();
    const res = await exchangeTicket(w.deps(), w.ticket({ redirect: "/events" }));
    expect(w.users).toHaveLength(1);
    expect(w.users[0]).toMatchObject({ email: "jo@example.org", app_metadata: { hme_member_id: MEMBER } });
    expect(w.identities).toEqual([{ member_id: MEMBER, user_id: w.users[0]!.id }]);
    expect(res).toEqual({ tokenHash: `token-for:${w.users[0]!.id}`, email: "jo@example.org", redirect: "/events" });
    expect(w.sent).toEqual([]);
    expect(w.reported).toEqual([MEMBER]);
  });
});

describe("a returning member", () => {
  it("is signed in to the account they are joined to, even if their Honest Money email has changed", async () => {
    const w = world();
    await exchangeTicket(w.deps(), w.ticket());
    const res = await exchangeTicket(w.deps(), w.ticket({ email: "new-address@example.org" }));
    expect(res).toMatchObject({ tokenHash: `token-for:${w.users[0]!.id}`, email: "jo@example.org" });
    expect(w.users).toHaveLength(1);
    expect(w.sent).toEqual([]);
  });
  it("a changed email never reaches into someone else's account", async () => {
    const w = world();
    await exchangeTicket(w.deps(), w.ticket());
    const victim = w.newUser("victim@example.org");
    const res = await exchangeTicket(w.deps(), w.ticket({ email: "victim@example.org" }));
    expect(res).toMatchObject({ tokenHash: `token-for:${w.users[0]!.id}` });
    expect(victim.app_metadata).toEqual({});
  });
});

describe("the same ticket twice", () => {
  it("is refused the second time", async () => {
    const w = world();
    const t = w.ticket();
    await exchangeTicket(w.deps(), t);
    await expect(exchangeTicket(w.deps(), t)).rejects.toThrow("ticket_already_used");
  });
});

describe("a member whose email already has a CryptoPOP account", () => {
  it("is not signed in and not joined on the email alone: a code goes to that account's inbox", async () => {
    quiet();
    const w = world();
    const account = w.newUser("jo@example.org");
    const res = await exchangeTicket(w.deps(), w.ticket());
    expect(res).toEqual({ confirm: { id: expect.any(String), sentTo: "j•••@example.org", minutes: 10 } });
    expect(JSON.stringify(res)).not.toContain("token-for");
    expect(JSON.stringify(res)).not.toContain(w.sent[0]!.code);
    expect(w.sent).toEqual([{ to: "jo@example.org", code: expect.stringMatching(/^\d{6}$/) }]);
    expect(w.identities).toEqual([]);
    expect(account.app_metadata).toEqual({});
    expect(w.reported).toEqual([]);
  });
  it("the right code joins that account and signs in to it", async () => {
    quiet();
    const w = world();
    const account = w.newUser("jo@example.org");
    const res = (await exchangeTicket(w.deps(), w.ticket())) as { confirm: { id: string } };
    const done = await confirmLink(w.deps(), res.confirm.id, w.sent[0]!.code);
    expect(done).toEqual({ tokenHash: `token-for:${account.id}`, email: "jo@example.org", redirect: null });
    expect(w.identities).toEqual([{ member_id: MEMBER, user_id: account.id }]);
    expect(account.app_metadata).toEqual({ hme_member_id: MEMBER });
    expect(w.users).toHaveLength(1);
    // From now on it is an ordinary returning member: no more codes.
    await expect(exchangeTicket(w.deps(), w.ticket())).resolves.toMatchObject({ tokenHash: `token-for:${account.id}` });
    expect(w.sent).toHaveLength(1);
  });
  it("a wrong code joins nothing and signs in nobody", async () => {
    quiet();
    const w = world();
    const account = w.newUser("jo@example.org");
    const res = (await exchangeTicket(w.deps(), w.ticket())) as { confirm: { id: string } };
    const bad = w.sent[0]!.code === "000000" ? "000001" : "000000";
    await expect(confirmLink(w.deps(), res.confirm.id, bad)).rejects.toThrow("code_wrong");
    expect(w.identities).toEqual([]);
    expect(account.app_metadata).toEqual({});
  });
  it("a browser already signed in to that very account is joined at once, with no email", async () => {
    const w = world();
    const account = w.newUser("jo@example.org");
    w.sessions.set("session-of-jo", account.id);
    const res = await exchangeTicket(w.deps("session-of-jo"), w.ticket());
    expect(res).toMatchObject({ tokenHash: `token-for:${account.id}` });
    expect(w.sent).toEqual([]);
    expect(w.identities).toEqual([{ member_id: MEMBER, user_id: account.id }]);
  });
  it("a browser signed in to a different account, or with a made-up session, still has to enter the code", async () => {
    quiet();
    for (const bearer of ["session-of-someone-else", "made-up"]) {
      const w = world();
      w.newUser("jo@example.org");
      w.sessions.set("session-of-someone-else", w.newUser("someone@example.org").id);
      const res = await exchangeTicket(w.deps(bearer), w.ticket());
      expect(res).toHaveProperty("confirm");
      expect(w.identities).toEqual([]);
    }
  });
});

describe("an account that belongs to another membership", () => {
  it("is never offered a code", async () => {
    const w = world();
    w.newUser("jo@example.org", { hme_member_id: OTHER_MEMBER });
    await expect(exchangeTicket(w.deps(), w.ticket())).rejects.toThrow("identity_conflict");
    expect(w.sent).toEqual([]);
  });
  it("is never offered a code when the join is recorded only in the table", async () => {
    const w = world();
    const account = w.newUser("jo@example.org");
    w.identities.push({ member_id: OTHER_MEMBER, user_id: account.id });
    await expect(exchangeTicket(w.deps(), w.ticket())).rejects.toThrow("identity_conflict");
    expect(w.sent).toEqual([]);
  });
  it("if it is taken by another membership while the code is in the inbox, the code no longer joins it", async () => {
    quiet();
    const w = world();
    const account = w.newUser("jo@example.org");
    const res = (await exchangeTicket(w.deps(), w.ticket())) as { confirm: { id: string } };
    account.app_metadata = { hme_member_id: OTHER_MEMBER };
    w.identities.push({ member_id: OTHER_MEMBER, user_id: account.id });
    await expect(confirmLink(w.deps(), res.confirm.id, w.sent[0]!.code)).rejects.toThrow("identity_conflict");
    expect(w.identities).toEqual([{ member_id: OTHER_MEMBER, user_id: account.id }]);
    expect(account.app_metadata).toEqual({ hme_member_id: OTHER_MEMBER });
  });
  it("if the member is joined to a different account meanwhile, the code no longer joins the first", async () => {
    quiet();
    const w = world();
    const first = w.newUser("jo@example.org");
    const res = (await exchangeTicket(w.deps(), w.ticket())) as { confirm: { id: string } };
    const second = w.newUser("elsewhere@example.org", { hme_member_id: MEMBER });
    w.identities.push({ member_id: MEMBER, user_id: second.id });
    await expect(confirmLink(w.deps(), res.confirm.id, w.sent[0]!.code)).rejects.toThrow("identity_conflict");
    expect(first.app_metadata).toEqual({});
  });
  it("a code joins only the account it was emailed to, even if the address now belongs to a different account", async () => {
    quiet();
    const w = world();
    const original = w.newUser("jo@example.org");
    const res = (await exchangeTicket(w.deps(), w.ticket())) as { confirm: { id: string } };
    original.email = "moved@example.org"; // the account changed its address…
    const newcomer = w.newUser("jo@example.org"); // …and another account now uses the old one
    await expect(confirmLink(w.deps(), res.confirm.id, w.sent[0]!.code)).rejects.toThrow("identity_conflict");
    expect(w.identities).toEqual([]);
    expect(newcomer.app_metadata).toEqual({});
  });
});

describe("a ticket that does not verify", () => {
  it("touches nothing", async () => {
    const w = world();
    w.newUser("jo@example.org");
    await expect(exchangeTicket(w.deps(), "forged")).rejects.toThrow("bad_signature");
    expect(w.sent).toEqual([]);
    expect(w.identities).toEqual([]);
  });
});
