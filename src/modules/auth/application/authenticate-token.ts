import { UnauthorizedError } from "../../../shared/domain/errors.ts";
import { INVALID_TOKEN_MESSAGE, type AuthContext, type TokenVerifier } from "../domain/token-verifier.ts";
import type { UserRepository } from "../domain/user-repository.ts";
import { isSessionRevoked } from "../domain/user.ts";

/**
 * Use case: memeriksa token di header `Authorization` setiap request ke endpoint yang wajib login
 * (dipakai middleware requireAuth di app.ts).
 *
 * Selain tanda tangan dan masa berlaku, token juga ditolak kalau dibuat sebelum password terakhir
 * diganti lewat reset password. Itu yang membuat sesi lama di perangkat lain berakhir setelah reset.
 * Kalau user-nya tidak ditemukan, token tetap diteruskan dan use case masing-masing yang menentukan
 * (misalnya GET /auth/me membalas 401), sama seperti sebelum pemeriksaan ini ada.
 */
export class AuthenticateToken {
  readonly #verifier: TokenVerifier;
  readonly #users: UserRepository;

  constructor(verifier: TokenVerifier, users: UserRepository) {
    this.#verifier = verifier;
    this.#users = users;
  }

  async execute(token: string): Promise<AuthContext> {
    const { userId, issuedAt } = await this.#verifier.verify(token);
    const user = await this.#users.findById(userId);
    if (user && isSessionRevoked(user, issuedAt)) throw new UnauthorizedError(INVALID_TOKEN_MESSAGE);
    return { userId };
  }
}
