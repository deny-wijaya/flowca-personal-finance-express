/** Pesan yang sama untuk semua alasan token ditolak. Detail alasannya tidak perlu diketahui client. */
export const INVALID_TOKEN_MESSAGE = "Sesi kamu sudah habis. Silakan masuk lagi.";

/** Hasil pemeriksaan token yang valid: siapa pemiliknya. */
export type AuthContext = {
  userId: string;
};

/** Isi token yang tanda tangannya valid. */
export type VerifiedToken = AuthContext & {
  /** Waktu token dibuat (`iat`), untuk menolak token yang dibuat sebelum password diganti. */
  issuedAt: Date;
};

/**
 * Port untuk memeriksa access token. Pasangan dari TokenIssuer.
 * Melempar UnauthorizedError kalau token rusak, tanda tangannya tidak cocok, atau sudah kedaluwarsa.
 */
export interface TokenVerifier {
  verify(token: string): Promise<VerifiedToken>;
}
