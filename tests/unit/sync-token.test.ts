import { describe, expect, it } from "vitest";
import { clientToken, internalToken, parseDocName, signSyncToken, verifySyncToken } from "@/lib/sync-token";

const SECRET = "unit-test-secret-unit-test-secret-1234";

describe("sync tokens", () => {
  it("round-trips client claims", () => {
    const t = clientToken("user1", "doc:abcdefghij12", "ws1", SECRET);
    const c = verifySyncToken(t, SECRET);
    expect(c).toMatchObject({ aud: "client", sub: "user1", doc: "doc:abcdefghij12", ws: "ws1" });
  });

  it("rejects a tampered payload", () => {
    const t = clientToken("user1", "doc:abcdefghij12", "ws1", SECRET);
    const [, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ aud: "client", sub: "admin", doc: "doc:abcdefghij12", ws: "ws1", exp: 9e9 })).toString("base64url");
    expect(() => verifySyncToken(`${forged}.${sig}`, SECRET)).toThrow(/signature/);
  });

  it("rejects a token signed with another secret", () => {
    const t = clientToken("user1", "doc:abcdefghij12", "ws1", "another-secret-another-secret-123456");
    expect(() => verifySyncToken(t, SECRET)).toThrow(/signature/);
  });

  it("expires after its lifetime", () => {
    const now = Date.now();
    const t = clientToken("user1", "doc:abcdefghij12", "ws1", SECRET, now);
    expect(() => verifySyncToken(t, SECRET, now + 61_000)).toThrow(/expired/);
    expect(verifySyncToken(internalToken(SECRET, now), SECRET, now + 10_000).aud).toBe("internal");
  });

  it("rejects malformed tokens and unknown audiences", () => {
    expect(() => verifySyncToken("abc", SECRET)).toThrow(/malformed/);
    expect(() => verifySyncToken("a.b.c", SECRET)).toThrow(/malformed/);
    const odd = signSyncToken({ aud: "admin", exp: 9e9 } as never, SECRET);
    expect(() => verifySyncToken(odd, SECRET)).toThrow(/audience/);
  });

  it("refuses a short secret", () => {
    expect(() => clientToken("u", "doc:x", "w", "short")).toThrow(/SYNC_SECRET/);
  });

  it("parses only well-formed document names", () => {
    expect(parseDocName("doc:cmabc1234567")).toEqual({ type: "doc", id: "cmabc1234567" });
    expect(parseDocName("ws:cmabc1234567")).toEqual({ type: "ws", id: "cmabc1234567" });
    expect(parseDocName("doc:../etc")).toBeNull();
    expect(parseDocName("other:cmabc1234567")).toBeNull();
  });
});
