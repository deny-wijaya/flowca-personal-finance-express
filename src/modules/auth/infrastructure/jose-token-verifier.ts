import { jwtVerify } from "jose";
import { UnauthorizedError } from "../../../shared/domain/errors.ts";
import { INVALID_TOKEN_MESSAGE, type TokenVerifier, type VerifiedToken } from "../domain/token-verifier.ts";

/**
 * Memeriksa JWT buatan JoseTokenIssuer dengan secret yang sama.
 * `jwtVerify` menghitung ulang tanda tangan dari header dan payload, lalu membandingkannya
 * dengan tanda tangan di token. Ia juga menolak token yang `exp`-nya sudah lewat.
 */
export class JoseTokenVerifier implements TokenVerifier {
  readonly #key: Uint8Array;

  constructor(options: { secret: string }) {
    this.#key = new TextEncoder().encode(options.secret);
  }

  async verify(token: string): Promise<VerifiedToken> {
    try {
      // `algorithms` dikunci ke HS256 supaya token yang mengaku memakai algoritma lain
      // (misalnya "none", tanpa tanda tangan) langsung ditolak.
      const { payload } = await jwtVerify(token, this.#key, { algorithms: ["HS256"] });
      if (typeof payload.sub !== "string" || payload.sub === "") throw new Error("Token tanpa sub");
      // Token tanpa iat ditolak, karena tanpanya kita tidak bisa memeriksa apakah token dibuat sebelum password diganti.
      if (typeof payload.iat !== "number") throw new Error("Token tanpa iat");
      return { userId: payload.sub, issuedAt: new Date(payload.iat * 1000) };
    } catch {
      throw new UnauthorizedError(INVALID_TOKEN_MESSAGE);
    }
  }
}
