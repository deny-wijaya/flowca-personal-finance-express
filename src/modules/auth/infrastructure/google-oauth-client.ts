import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
import {
  GoogleSignInFailedError,
  GoogleUnavailableError,
  type GoogleIdentity,
  type GoogleIdentityProvider,
} from "../domain/google-sign-in.ts";

const AUTHORIZATION_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
/** Lebih pendek dari batas waktu request di Next (10 detik), supaya user mendapat pesan yang jelas. */
const TIMEOUT_MS = 5_000;

const tokenResponseSchema = z.object({ id_token: z.string() });
const tokenErrorSchema = z.object({ error: z.string() });
const claimsSchema = z.object({
  sub: z.string().min(1),
  email: z.string().min(1),
  email_verified: z.boolean().default(false),
  name: z.string().optional(),
});

type GoogleOAuthOptions = {
  clientId: string;
  clientSecret: string;
  /** Harus sama persis dengan yang didaftarkan di Google Cloud Console. */
  redirectUri: string;
  /** Dipanggil saat konfigurasi atau koneksi ke Google bermasalah. Tidak pernah berisi secret atau code. */
  onError: (error: unknown) => void;
  /** Kunci publik Google. Diganti di test. */
  jwks?: JWTVerifyGetKey;
};

/** Memanggil Google OAuth 2.0 (authorization code + PKCE) dan memeriksa ID token dengan `jose`. */
export class GoogleOAuthClient implements GoogleIdentityProvider {
  readonly #options: GoogleOAuthOptions;
  readonly #jwks: JWTVerifyGetKey;

  constructor(options: GoogleOAuthOptions) {
    this.#options = options;
    // Kunci publik diunduh saat pertama dipakai, lalu di-cache oleh jose.
    this.#jwks = options.jwks ?? createRemoteJWKSet(new URL(JWKS_URL), { timeoutDuration: TIMEOUT_MS });
  }

  authorizationUrl({ state, codeChallenge }: { state: string; codeChallenge: string }): string {
    const url = new URL(AUTHORIZATION_URL);
    url.search = new URLSearchParams({
      client_id: this.#options.clientId,
      redirect_uri: this.#options.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      // Selalu tampilkan pilihan akun, supaya pengguna dengan beberapa akun Google tidak masuk ke akun yang salah.
      prompt: "select_account",
    }).toString();
    return url.toString();
  }

  async exchangeCode({ code, codeVerifier }: { code: string; codeVerifier: string }): Promise<GoogleIdentity> {
    return this.#verify(await this.#requestIdToken(code, codeVerifier));
  }

  async #requestIdToken(code: string, codeVerifier: string): Promise<string> {
    let response: Response;
    let body: unknown;
    try {
      response = await fetch(TOKEN_URL, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          code_verifier: codeVerifier,
          client_id: this.#options.clientId,
          client_secret: this.#options.clientSecret,
          redirect_uri: this.#options.redirectUri,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      body = await response.json();
    } catch (error) {
      return this.#unavailable(error);
    }

    if (!response.ok) {
      const reason = tokenErrorSchema.safeParse(body).data?.error ?? "unknown";
      // invalid_grant: code salah, kedaluwarsa, sudah dipakai, atau verifier tidak cocok. Selain itu
      // (misalnya invalid_client) yang salah adalah konfigurasi kita atau Google, jadi harus terlihat di log.
      if (reason === "invalid_grant") throw new GoogleSignInFailedError();
      return this.#unavailable(new Error(`Google token endpoint membalas ${response.status} (${reason})`));
    }
    const parsed = tokenResponseSchema.safeParse(body);
    if (!parsed.success) return this.#unavailable(new Error("Response token Google tanpa id_token"));
    return parsed.data.id_token;
  }

  async #verify(idToken: string): Promise<GoogleIdentity> {
    try {
      // `audience` memastikan token dibuat untuk Flowca, bukan token asli Google milik aplikasi lain.
      const { payload } = await jwtVerify(idToken, this.#jwks, {
        algorithms: ["RS256"],
        issuer: ISSUERS,
        audience: this.#options.clientId,
        requiredClaims: ["exp"],
      });
      const claims = claimsSchema.parse(payload);
      return { googleId: claims.sub, email: claims.email, emailVerified: claims.email_verified, name: claims.name ?? null };
    } catch (error) {
      const invalidToken = error instanceof z.ZodError || (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout));
      if (invalidToken) throw new GoogleSignInFailedError();
      return this.#unavailable(error);
    }
  }

  #unavailable(error: unknown): never {
    this.#options.onError(error);
    throw new GoogleUnavailableError();
  }
}
