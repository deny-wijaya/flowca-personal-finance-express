import { describe, expect, it } from "vitest";
import { UnauthorizedError } from "../../../shared/domain/errors.ts";
import type { TokenVerifier } from "../domain/token-verifier.ts";
import { InMemoryUserRepository } from "../infrastructure/in-memory-user-repository.ts";
import { AuthenticateToken } from "./authenticate-token.ts";

/** Verifier palsu: token berupa "<userId>@<iat ISO>". */
const verifier: TokenVerifier = {
  verify: async (token) => {
    const [userId = "", iat = ""] = token.split("@");
    return { userId, issuedAt: new Date(iat) };
  },
};

describe("AuthenticateToken", () => {
  async function setup() {
    const users = new InMemoryUserRepository();
    const rani = await users.create({ name: "Rani", email: "rani@email.com", passwordHash: "hash", termsAcceptedAt: new Date() });
    return { users, rani, authenticate: new AuthenticateToken(verifier, users) };
  }

  it("token valid mengembalikan userId pemiliknya", async () => {
    const { rani, authenticate } = await setup();
    await expect(authenticate.execute(`${rani.id}@2026-12-03T10:00:00.000Z`)).resolves.toEqual({ userId: rani.id });
  });

  it("token yang dibuat sebelum password diganti ditolak 401", async () => {
    const { users, rani, authenticate } = await setup();
    await users.updatePassword(rani.id, "hash-baru", new Date("2026-12-03T11:00:00.000Z"));
    await expect(authenticate.execute(`${rani.id}@2026-12-03T10:00:00.000Z`)).rejects.toThrow(UnauthorizedError);
    await expect(authenticate.execute(`${rani.id}@2026-12-03T11:00:01.000Z`)).resolves.toEqual({ userId: rani.id });
  });

  it("user yang tidak ditemukan diteruskan, keputusan diserahkan ke use case berikutnya", async () => {
    const { authenticate } = await setup();
    await expect(authenticate.execute("usr_lain@2026-12-03T10:00:00.000Z")).resolves.toEqual({ userId: "usr_lain" });
  });
});
