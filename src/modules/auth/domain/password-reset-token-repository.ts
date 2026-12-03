import type { PasswordResetToken } from "./password-reset.ts";

/** Kontrak penyimpanan token reset password. Implementasinya ada di infrastructure (Postgres dan in-memory). */
export interface PasswordResetTokenRepository {
  findByUserId(userId: string): Promise<PasswordResetToken | null>;
  findByTokenHash(tokenHash: string): Promise<PasswordResetToken | null>;
  /** Menyimpan token baru untuk user itu dan menimpa token lamanya, jadi link lama tidak berlaku lagi. */
  save(token: Omit<PasswordResetToken, "usedAt">): Promise<void>;
  /**
   * Menandai token sudah dipakai, hanya kalau token itu belum dipakai dan belum kedaluwarsa pada `now`.
   * Pemeriksaan dan perubahan terjadi dalam satu query, jadi dua request yang memakai token yang sama
   * bersamaan tidak bisa sama-sama berhasil. Mengembalikan id user pemilik token, atau null kalau gagal.
   */
  consume(tokenHash: string, now: Date): Promise<string | null>;
}
