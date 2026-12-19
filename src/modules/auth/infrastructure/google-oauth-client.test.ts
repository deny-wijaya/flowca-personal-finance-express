import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type GenerateKeyPairResult } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GoogleSignInFailedError, GoogleUnavailableError } from "../domain/google-sign-in.ts";
import { GoogleOAuthClient } from "./google-oauth-client.ts";

/** Memakai pasangan kunci RS256 buatan sendiri sebagai pengganti kunci Google, jadi test tidak memanggil internet. */
const CLIENT_ID = "flowca.apps.googleusercontent.com";
const claims = { email: "rani@gmail.com", email_verified: true, name: "Rani Putri" };

let googleKeys: GenerateKeyPairResult;
let otherKeys: GenerateKeyPairResult;
let jwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  googleKeys = await generateKeyPair("RS256");
  otherKeys = await generateKeyPair("RS256");
  jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(googleKeys.publicKey)), alg: "RS256" }] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type TokenOptions = { key?: CryptoKey; audience?: string; issuer?: string; expiresAt?: number; claims?: Record<string, unknown> };

function idToken(options: TokenOptions = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT(options.claims ?? claims)
    .setProtectedHeader({ alg: "RS256" })
    .setSubject("google-123")
    .setIssuer(options.issuer ?? "https://accounts.google.com")
    .setAudience(options.audience ?? CLIENT_ID)
    .setIssuedAt(now - 10)
    .setExpirationTime(options.expiresAt ?? now + 3600)
    .sign(options.key ?? googleKeys.privateKey);
}

function setup(fetchImpl: typeof fetch) {
  const fetchMock = vi.fn(fetchImpl);
  vi.stubGlobal("fetch", fetchMock);
  const onError = vi.fn();
  const client = new GoogleOAuthClient({
    clientId: CLIENT_ID,
    clientSecret: "rahasia-google",
    redirectUri: "http://localhost:3200/auth/callback",
    onError,
    jwks,
  });
  return { client, fetchMock, onError };
}

const exchange = (client: GoogleOAuthClient) => client.exchangeCode({ code: "kode", codeVerifier: "verifier" });

describe("GoogleOAuthClient", () => {
  it("authorizationUrl membawa state dan PKCE, tanpa client secret", () => {
    const { client } = setup(async () => Response.json({}));
    const url = new URL(client.authorizationUrl({ state: "abc", codeChallenge: "xyz" }));

    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      redirect_uri: "http://localhost:3200/auth/callback",
      response_type: "code",
      scope: "openid email profile",
      state: "abc",
      code_challenge: "xyz",
      code_challenge_method: "S256",
    });
    expect(url.toString()).not.toContain("rahasia-google");
  });

  it("menukar code lalu mengembalikan identitas dari ID token", async () => {
    const { client, fetchMock } = setup(async () => Response.json({ id_token: await idToken() }));

    expect(await exchange(client)).toEqual({ googleId: "google-123", email: "rani@gmail.com", emailVerified: true, name: "Rani Putri" });
    const body = fetchMock.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(Object.fromEntries(body)).toEqual({
      grant_type: "authorization_code",
      code: "kode",
      code_verifier: "verifier",
      client_id: CLIENT_ID,
      client_secret: "rahasia-google",
      redirect_uri: "http://localhost:3200/auth/callback",
    });
  });

  it("email_verified yang tidak ada dianggap belum terverifikasi", async () => {
    const { client } = setup(async () => Response.json({ id_token: await idToken({ claims: { email: "rani@gmail.com" } }) }));
    expect(await exchange(client)).toMatchObject({ emailVerified: false, name: null });
  });

  it.each<[string, () => TokenOptions]>([
    ["ditandatangani kunci lain", () => ({ key: otherKeys.privateKey })],
    ["dibuat untuk aplikasi lain", () => ({ audience: "aplikasi-lain.apps.googleusercontent.com" })],
    ["bukan dari Google", () => ({ issuer: "https://penipu.example" })],
    ["sudah kedaluwarsa", () => ({ expiresAt: Math.floor(Date.now() / 1000) - 60 })],
    ["tanpa email", () => ({ claims: {} })],
  ])("menolak ID token yang %s", async (_label, options) => {
    const { client } = setup(async () => Response.json({ id_token: await idToken(options()) }));
    await expect(exchange(client)).rejects.toThrow(GoogleSignInFailedError);
  });

  it("invalid_grant berarti code tidak berlaku", async () => {
    const { client, onError } = setup(async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
    await expect(exchange(client)).rejects.toThrow(GoogleSignInFailedError);
    expect(onError).not.toHaveBeenCalled();
  });

  it.each<[string, typeof fetch]>([
    ["client secret salah", async () => Response.json({ error: "invalid_client" }, { status: 401 })],
    ["Google tidak bisa dihubungi", async () => Promise.reject(new TypeError("fetch failed"))],
    ["balasannya bukan JSON", async () => new Response("<html>", { status: 502 })],
  ])("%s menjadi GoogleUnavailableError dan dicatat tanpa secret maupun code", async (_label, fetchImpl) => {
    const { client, onError } = setup(fetchImpl);
    await expect(exchange(client)).rejects.toThrow(GoogleUnavailableError);
    expect(onError).toHaveBeenCalledOnce();
    expect(String(onError.mock.calls[0]?.[0])).not.toMatch(/rahasia-google|kode/);
  });
});
