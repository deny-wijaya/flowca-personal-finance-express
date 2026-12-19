import {
  createSignInAttempt,
  GoogleAccountMismatchError,
  GoogleSignInFailedError,
  GoogleUnavailableError,
  type GoogleIdentity,
  type GoogleIdentityProvider,
} from "../domain/google-sign-in.ts";
import type { AccessToken, TokenIssuer } from "../domain/token-issuer.ts";
import type { UserRepository } from "../domain/user-repository.ts";
import { MAX_NAME_LENGTH, normalizeEmail, type User } from "../domain/user.ts";

type Clock = { now(): Date };

/** Use case: tombol "Lanjutkan dengan Google" (`POST /auth/google/start`). `google` null kalau kredensialnya kosong. */
export class StartGoogleSignIn {
  readonly #google: GoogleIdentityProvider | null;

  constructor(google: GoogleIdentityProvider | null) {
    this.#google = google;
  }

  execute(): { authorizationUrl: string; state: string; codeVerifier: string } {
    if (!this.#google) throw new GoogleUnavailableError();
    const { state, codeVerifier, codeChallenge } = createSignInAttempt();
    return { authorizationUrl: this.#google.authorizationUrl({ state, codeChallenge }), state, codeVerifier };
  }
}

/** Use case: pengguna kembali dari Google (`POST /auth/google`). Urutan pencarian akun ada di API-CONTRACT.md bagian 4.16. */
export class SignInWithGoogle {
  readonly #google: GoogleIdentityProvider | null;
  readonly #users: UserRepository;
  readonly #tokens: TokenIssuer;
  readonly #clock: Clock;

  constructor(google: GoogleIdentityProvider | null, users: UserRepository, tokens: TokenIssuer, clock: Clock) {
    this.#google = google;
    this.#users = users;
    this.#tokens = tokens;
    this.#clock = clock;
  }

  async execute(input: { code: string; codeVerifier: string }): Promise<AccessToken & { isNewUser: boolean }> {
    if (!this.#google) throw new GoogleUnavailableError();
    const identity = await this.#google.exchangeCode(input);
    const { user, isNewUser } = await this.#findOrCreateUser(identity);
    return { ...(await this.#tokens.issue(user.id)), isNewUser };
  }

  async #findOrCreateUser(identity: GoogleIdentity): Promise<{ user: User; isNewUser: boolean }> {
    const known = await this.#users.findByGoogleId(identity.googleId);
    if (known) return { user: known, isNewUser: false };

    // Mulai dari sini email menentukan akun mana yang dibuka, jadi kepemilikannya harus sudah dipastikan Google.
    if (!identity.emailVerified) throw new GoogleSignInFailedError("Email akun Google-mu belum terverifikasi.");

    const email = normalizeEmail(identity.email);
    const existing = await this.#users.findByEmail(email);
    if (existing) {
      const linked = await this.#users.linkGoogle(existing.id, identity.googleId, this.#clock.now());
      if (!linked) throw new GoogleAccountMismatchError();
      return { user: linked, isNewUser: false };
    }

    const user = await this.#users.create({
      name: (identity.name?.trim() || email.split("@")[0] || email).slice(0, MAX_NAME_LENGTH),
      email,
      passwordHash: null,
      googleId: identity.googleId,
      termsAcceptedAt: this.#clock.now(),
    });
    return { user, isNewUser: true };
  }
}
