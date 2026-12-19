import type { NewUser, User } from "./user.ts";

/**
 * Kontrak penyimpanan user. Implementasinya ada di infrastructure (Postgres dan in-memory).
 */
export interface UserRepository {
  /** `email` harus sudah dinormalisasi (huruf kecil). */
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  findByGoogleId(googleId: string): Promise<User | null>;
  /**
   * Menyimpan user baru. Melempar EmailAlreadyRegisteredError kalau email sudah ada,
   * termasuk saat dua request register dengan email yang sama datang bersamaan.
   */
  create(input: NewUser): Promise<User>;
  /** Mengganti nama user. null kalau user dengan id itu tidak ada. */
  updateName(id: string, name: string): Promise<User | null>;
  /**
   * Menghubungkan akun ke Google, sekaligus menghapus password dan mencatat waktunya di `passwordChangedAt`
   * supaya sesi lama dicabut. null kalau akun tidak ada atau sudah terhubung ke akun Google.
   */
  linkGoogle(id: string, googleId: string, linkedAt: Date): Promise<User | null>;
  /** Mengganti hash password dan mencatat waktunya di `passwordChangedAt` (dipakai untuk mencabut sesi lama). */
  updatePassword(id: string, passwordHash: string, changedAt: Date): Promise<void>;
}
