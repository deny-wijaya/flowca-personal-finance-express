import type { PasswordResetToken } from "../domain/password-reset.ts";
import type { PasswordResetTokenRepository } from "../domain/password-reset-token-repository.ts";
import { isResetTokenUsable } from "../domain/password-reset.ts";

/** Repository token reset di memori. Dipakai unit test dan test HTTP supaya tidak butuh Docker. */
export class InMemoryPasswordResetTokenRepository implements PasswordResetTokenRepository {
  /** Satu token per user, sama seperti primary key `user_id` di Postgres. */
  readonly #rows = new Map<string, PasswordResetToken>();

  async findByUserId(userId: string): Promise<PasswordResetToken | null> {
    return this.#rows.get(userId) ?? null;
  }

  async findByTokenHash(tokenHash: string): Promise<PasswordResetToken | null> {
    return [...this.#rows.values()].find((row) => row.tokenHash === tokenHash) ?? null;
  }

  async save(token: Omit<PasswordResetToken, "usedAt">): Promise<void> {
    this.#rows.set(token.userId, { ...token, usedAt: null });
  }

  async consume(tokenHash: string, now: Date): Promise<string | null> {
    const row = await this.findByTokenHash(tokenHash);
    if (!row || !isResetTokenUsable(row, now)) return null;
    this.#rows.set(row.userId, { ...row, usedAt: now });
    return row.userId;
  }
}
