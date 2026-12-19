import { createHash, randomBytes } from "node:crypto";
import { ConflictError, ServiceUnavailableError, ValidationError } from "../../../shared/domain/errors.ts";

/** Identitas dari ID token Google yang sudah diperiksa. */
export type GoogleIdentity = {
  /** `sub` di ID token. Tidak pernah berubah, berbeda dengan email. */
  googleId: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
};

/** Port ke Google. Implementasi HTTP-nya GoogleOAuthClient di infrastructure; test memakai versi palsu. */
export interface GoogleIdentityProvider {
  /** Alamat halaman persetujuan Google. */
  authorizationUrl(input: { state: string; codeChallenge: string }): string;
  /** Menukar `code` dari callback. Melempar GoogleSignInFailedError atau GoogleUnavailableError. */
  exchangeCode(input: { code: string; codeVerifier: string }): Promise<GoogleIdentity>;
}

/** Nilai acak untuk satu kali percobaan masuk (API-CONTRACT.md bagian 4.16). */
export function createSignInAttempt() {
  const codeVerifier = randomBytes(32).toString("base64url");
  return {
    state: randomBytes(32).toString("base64url"),
    codeVerifier,
    // PKCE S256: Google hanya melihat hash-nya sekarang, lalu mencocokkannya dengan verifier saat code ditukar.
    codeChallenge: createHash("sha256").update(codeVerifier).digest("base64url"),
  };
}

/** `code` tidak berlaku, ID token tidak valid, atau email Google belum terverifikasi (400). */
export class GoogleSignInFailedError extends ValidationError {
  constructor(message = "Google tidak bisa memverifikasi akunmu. Coba lagi, ya.") {
    super(message, undefined, "GOOGLE_SIGN_IN_FAILED");
    this.name = "GoogleSignInFailedError";
  }
}

/** Email-nya sudah terhubung ke akun Google lain, misalnya alamat kantor yang dipakai ulang orang baru (409). */
export class GoogleAccountMismatchError extends ConflictError {
  constructor() {
    super("Email ini sudah terhubung ke akun Google lain.", "GOOGLE_ACCOUNT_MISMATCH");
    this.name = "GoogleAccountMismatchError";
  }
}

/** Kredensial Google belum diisi, atau Google tidak bisa dihubungi (503). */
export class GoogleUnavailableError extends ServiceUnavailableError {
  constructor() {
    super("Masuk dengan Google sedang tidak bisa dipakai. Coba lagi nanti, atau pakai email.", "GOOGLE_UNAVAILABLE");
    this.name = "GoogleUnavailableError";
  }
}
