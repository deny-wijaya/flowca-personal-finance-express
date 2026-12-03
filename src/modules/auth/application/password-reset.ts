import type { Mailer } from "../domain/mailer.ts";
import type { PasswordHasher } from "../domain/password-hasher.ts";
import type { PasswordResetTokenRepository } from "../domain/password-reset-token-repository.ts";
import {
  createResetToken,
  hashResetToken,
  InvalidResetTokenError,
  isInResendCooldown,
  isResetTokenUsable,
  RESET_TOKEN_TTL_MS,
  type PasswordResetToken,
} from "../domain/password-reset.ts";
import type { UserRepository } from "../domain/user-repository.ts";
import { assertValidPassword, normalizeEmail, type User } from "../domain/user.ts";
import { passwordResetEmail } from "./password-reset-email.ts";

/** Sumber waktu "sekarang". Di-inject supaya test bisa memajukan waktu tanpa menunggu 30 menit. */
type Clock = { now(): Date };

/**
 * Use case: tombol "Kirim link reset" dan "Kirim ulang email" di layar Lupa password
 * (`POST /auth/password-reset/request`).
 *
 * Tidak pernah melempar error untuk email yang tidak terdaftar. Controller selalu membalas 202,
 * jadi dari luar tidak terlihat apakah emailnya terdaftar atau tidak.
 */
export class RequestPasswordReset {
  readonly #users: UserRepository;
  readonly #tokens: PasswordResetTokenRepository;
  readonly #mailer: Mailer;
  readonly #clock: Clock;
  /** Alamat frontend, misalnya http://localhost:3200. Link di email mengarah ke `${appUrl}/reset-password`. */
  readonly #appUrl: string;

  constructor(users: UserRepository, tokens: PasswordResetTokenRepository, mailer: Mailer, clock: Clock, appUrl: string) {
    this.#users = users;
    this.#tokens = tokens;
    this.#mailer = mailer;
    this.#clock = clock;
    this.#appUrl = appUrl;
  }

  async execute(email: string): Promise<void> {
    const user = await this.#users.findByEmail(normalizeEmail(email));
    if (!user) return;

    const now = this.#clock.now();
    const previous = await this.#tokens.findByUserId(user.id);
    // Link terakhir baru dikirim kurang dari 30 detik lalu: jangan kirim lagi, supaya inbox orang
    // tidak bisa dibanjiri email reset.
    if (previous && isInResendCooldown(previous, now)) return;

    const { token, tokenHash } = createResetToken();
    await this.#tokens.save({ userId: user.id, tokenHash, expiresAt: new Date(now.getTime() + RESET_TOKEN_TTL_MS), createdAt: now });

    const link = new URL("/reset-password", this.#appUrl);
    link.searchParams.set("token", token);
    this.#mailer.deliver(passwordResetEmail(user, link.toString()));
  }
}

/**
 * Use case: membuka link reset dari email (layar Reset password, `POST /auth/password-reset/verify`).
 * Hanya memeriksa, token-nya belum terpakai. Mengembalikan email pemilik token untuk ditampilkan di form.
 */
export class VerifyResetToken {
  readonly #users: UserRepository;
  readonly #tokens: PasswordResetTokenRepository;
  readonly #clock: Clock;

  constructor(users: UserRepository, tokens: PasswordResetTokenRepository, clock: Clock) {
    this.#users = users;
    this.#tokens = tokens;
    this.#clock = clock;
  }

  async execute(token: string): Promise<{ email: string }> {
    const user = await findUserOfUsableToken(this.#users, this.#tokens, token, this.#clock.now());
    return { email: user.email };
  }
}

/**
 * Use case: tombol "Simpan password" di layar Reset password (`POST /auth/password-reset/confirm`).
 * Mengganti password lalu mencatat waktunya, sehingga semua token login lama ditolak (lihat AuthenticateToken).
 */
export class ResetPassword {
  readonly #users: UserRepository;
  readonly #tokens: PasswordResetTokenRepository;
  readonly #hasher: PasswordHasher;
  readonly #clock: Clock;

  constructor(users: UserRepository, tokens: PasswordResetTokenRepository, hasher: PasswordHasher, clock: Clock) {
    this.#users = users;
    this.#tokens = tokens;
    this.#hasher = hasher;
    this.#clock = clock;
  }

  async execute(input: { token: string; password: string }): Promise<void> {
    const now = this.#clock.now();
    // Token dicek lebih dulu: kalau link-nya sudah mati, pesan tentang password tidak ada gunanya.
    await findUserOfUsableToken(this.#users, this.#tokens, input.token, now);
    // Password yang tidak memenuhi aturan ditolak sebelum token ditandai terpakai, jadi pengguna bisa mencoba lagi.
    assertValidPassword(input.password);
    const passwordHash = await this.#hasher.hash(input.password);

    // consume() memeriksa ulang dan menandai token dalam satu query. Kalau ada request lain yang
    // memakai token yang sama di antara pemeriksaan di atas dan baris ini, hanya satu yang berhasil.
    const userId = await this.#tokens.consume(hashResetToken(input.token), now);
    if (!userId) throw new InvalidResetTokenError();
    await this.#users.updatePassword(userId, passwordHash, now);
  }
}

async function findUserOfUsableToken(
  users: UserRepository,
  tokens: PasswordResetTokenRepository,
  token: string,
  now: Date,
): Promise<User> {
  const stored: PasswordResetToken | null = token ? await tokens.findByTokenHash(hashResetToken(token)) : null;
  if (!stored || !isResetTokenUsable(stored, now)) throw new InvalidResetTokenError();
  const user = await users.findById(stored.userId);
  if (!user) throw new InvalidResetTokenError();
  return user;
}
