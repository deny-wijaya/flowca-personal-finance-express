import { createHash, randomBytes } from "node:crypto";
import { ValidationError } from "../../../shared/domain/errors.ts";

/**
 * Aturan lupa dan reset password (docs/API-CONTRACT.md bagian 4.13).
 * Dipakai oleh layar Lupa password (tombol "Kirim link reset") dan layar Reset password
 * (dibuka dari link di email, tombol "Simpan password").
 */

/** Link reset berlaku 30 menit, sama dengan teks "Link berlaku 30 menit" di layar Lupa password. */
export const RESET_TOKEN_TTL_MS = 30 * 60_000;
/** Jeda minimal antar email reset untuk satu user, sama dengan jeda tombol "Kirim ulang email". */
export const RESET_RESEND_COOLDOWN_MS = 30_000;

/**
 * Token reset yang tersimpan. Satu user hanya punya satu baris, jadi meminta link baru
 * otomatis membuat link lama tidak berlaku.
 */
export type PasswordResetToken = {
  userId: string;
  /** Hash SHA-256 dari token. Token aslinya hanya ada di email. */
  tokenHash: string;
  expiresAt: Date;
  /** Diisi saat password berhasil diganti. Token yang sudah dipakai tidak bisa dipakai lagi. */
  usedAt: Date | null;
  createdAt: Date;
};

/**
 * Membuat token acak 32 byte (base64url, aman ditaruh di URL) beserta hash-nya.
 * Token dikirim ke email, hash-nya disimpan ke database.
 */
export function createResetToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashResetToken(token) };
}

/**
 * SHA-256 cukup untuk token ini (tidak perlu argon2 seperti password), karena token-nya
 * sudah acak 256 bit sehingga tidak bisa ditebak dengan mencoba kata-kata umum.
 */
export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Token bisa dipakai kalau belum dipakai dan belum lewat 30 menit. */
export function isResetTokenUsable(token: PasswordResetToken, now: Date): boolean {
  return token.usedAt === null && token.expiresAt.getTime() > now.getTime();
}

/** True kalau user ini baru saja dikirimi link, jadi email berikutnya tidak dikirim dulu. */
export function isInResendCooldown(token: PasswordResetToken, now: Date): boolean {
  return now.getTime() - token.createdAt.getTime() < RESET_RESEND_COOLDOWN_MS;
}

/**
 * Token tidak dikenal, kedaluwarsa, sudah dipakai, atau sudah digantikan token yang lebih baru.
 * Semua alasan itu memakai pesan yang sama, karena yang perlu dilakukan pengguna juga sama: minta link baru.
 */
export class InvalidResetTokenError extends ValidationError {
  constructor() {
    super("Link reset sudah kedaluwarsa atau sudah dipakai. Minta link baru, ya.", undefined, "INVALID_RESET_TOKEN");
    this.name = "InvalidResetTokenError";
  }
}
