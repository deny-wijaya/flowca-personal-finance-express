import { and, eq, gt, isNull } from "drizzle-orm";
import type { Database } from "../../../shared/database/database.ts";
import type { PasswordResetToken } from "../domain/password-reset.ts";
import type { PasswordResetTokenRepository } from "../domain/password-reset-token-repository.ts";
import { passwordResetTokens } from "./password-reset-token.table.ts";

export class PostgresPasswordResetTokenRepository implements PasswordResetTokenRepository {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  async findByUserId(userId: string): Promise<PasswordResetToken | null> {
    const [row] = await this.#db.select().from(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
    return row ?? null;
  }

  async findByTokenHash(tokenHash: string): Promise<PasswordResetToken | null> {
    const [row] = await this.#db.select().from(passwordResetTokens).where(eq(passwordResetTokens.tokenHash, tokenHash));
    return row ?? null;
  }

  async save(token: Omit<PasswordResetToken, "usedAt">): Promise<void> {
    // Upsert: kalau user sudah punya token, barisnya ditimpa dengan token baru dan used_at dikosongkan lagi.
    await this.#db
      .insert(passwordResetTokens)
      .values({ ...token, usedAt: null })
      .onConflictDoUpdate({
        target: passwordResetTokens.userId,
        set: { tokenHash: token.tokenHash, expiresAt: token.expiresAt, createdAt: token.createdAt, usedAt: null },
      });
  }

  async consume(tokenHash: string, now: Date): Promise<string | null> {
    // UPDATE ... WHERE used_at IS NULL: kalau dua request datang bersamaan, Postgres mengunci barisnya
    // dan request kedua melihat used_at yang sudah terisi, jadi hanya satu yang mendapat baris.
    const [row] = await this.#db
      .update(passwordResetTokens)
      .set({ usedAt: now })
      .where(and(eq(passwordResetTokens.tokenHash, tokenHash), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, now)))
      .returning({ userId: passwordResetTokens.userId });
    return row?.userId ?? null;
  }
}
