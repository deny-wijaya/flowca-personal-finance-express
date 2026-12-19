import { SignJWT } from "jose";
import { pino } from "pino";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../app.ts";
import { createContainer } from "../../../di/container.ts";
import { InMemoryBudgetRepository } from "../../transaction/infrastructure/in-memory-budget-repository.ts";
import { InMemoryAccountRepository } from "../../transaction/infrastructure/in-memory-account-repository.ts";
import { InMemoryCategoryRepository } from "../../transaction/infrastructure/in-memory-category-repository.ts";
import { InMemoryTransactionRepository } from "../../transaction/infrastructure/in-memory-transaction-repository.ts";
import { createHash } from "node:crypto";
import { GoogleSignInFailedError, type GoogleIdentity, type GoogleIdentityProvider } from "../domain/google-sign-in.ts";
import { InMemoryUserRepository } from "../infrastructure/in-memory-user-repository.ts";
import { InMemoryPasswordResetTokenRepository } from "../infrastructure/in-memory-password-reset-token-repository.ts";
import { InMemoryMailer } from "../infrastructure/in-memory-mailer.ts";

/**
 * Test HTTP untuk register dan login sesuai docs/API-CONTRACT.md bagian 4.1 dan 4.2.
 * Hasher yang dipakai argon2 asli (bawaan container), repository-nya in-memory.
 */
function buildApp() {
  const container = createContainer({
    transactionRepository: new InMemoryTransactionRepository(),
    categoryRepository: new InMemoryCategoryRepository(),
    accountRepository: new InMemoryAccountRepository(),
    budgetRepository: new InMemoryBudgetRepository(),
    userRepository: new InMemoryUserRepository(),
    passwordResetTokenRepository: new InMemoryPasswordResetTokenRepository(),
    mailer: new InMemoryMailer(),
    jwtSecret: "kunci-rahasia-test-yang-panjangnya-lebih-dari-32-karakter",
  });
  return createApp({ container, logger: pino({ level: "silent" }), apiPrefix: "/api/v1", corsOrigins: [] });
}

const rani = { name: "Rani Putri", email: "rani@email.com", password: "rahasia123", terms_accepted: true };

describe("POST /api/v1/auth/register", () => {
  let app: ReturnType<typeof buildApp>;
  beforeEach(() => {
    app = buildApp();
  });

  it("201 dengan UserDto, tanpa password maupun password_hash", async () => {
    const res = await request(app).post("/api/v1/auth/register").send(rani).expect(201);

    expect(res.body.data).toEqual({
      id: expect.stringMatching(/^usr_/),
      name: "Rani Putri",
      email: "rani@email.com",
      google_connected: false,
      created_at: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toContain("rahasia123");
    expect(JSON.stringify(res.body)).not.toContain("argon2");
  });

  it("email disimpan dalam huruf kecil", async () => {
    const res = await request(app)
      .post("/api/v1/auth/register")
      .send({ ...rani, email: "  Rani@Email.COM " })
      .expect(201);
    expect(res.body.data.email).toBe("rani@email.com");
  });

  it("409 EMAIL_ALREADY_REGISTERED dengan pesan di field email", async () => {
    await request(app).post("/api/v1/auth/register").send(rani).expect(201);
    const res = await request(app)
      .post("/api/v1/auth/register")
      .send({ ...rani, email: "RANI@email.com" })
      .expect(409);

    expect(res.body.error.code).toBe("EMAIL_ALREADY_REGISTERED");
    expect(res.body.error.details.fieldErrors.email).toEqual(["Email sudah terdaftar. Silakan masuk."]);
  });

  it("400 VALIDATION_ERROR per field kalau body kosong", async () => {
    const res = await request(app).post("/api/v1/auth/register").send({}).expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(res.body.error.details.fieldErrors).sort()).toEqual(["email", "name", "password", "terms_accepted"]);
  });

  it("400 untuk format email yang salah", async () => {
    const res = await request(app)
      .post("/api/v1/auth/register")
      .send({ ...rani, email: "rani-email.com" })
      .expect(400);
    expect(res.body.error.details.fieldErrors).toHaveProperty("email");
  });

  it("400 dari aturan domain kalau password tidak mengandung angka", async () => {
    const res = await request(app)
      .post("/api/v1/auth/register")
      .send({ ...rani, password: "rahasiasekali" })
      .expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.fieldErrors.password).toEqual(["Password harus mengandung huruf dan angka"]);
  });
});

describe("POST /api/v1/auth/login", () => {
  let app: ReturnType<typeof buildApp>;
  beforeEach(async () => {
    app = buildApp();
    await request(app).post("/api/v1/auth/register").send(rani).expect(201);
  });

  it("200 dengan access_token JWT dan expires_in", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "Rani@Email.com", password: "rahasia123" })
      .expect(200);

    expect(res.body.data.expires_in).toBe(86_400);
    // JWT terdiri dari tiga bagian yang dipisah titik: header.payload.signature
    expect(res.body.data.access_token.split(".")).toHaveLength(3);
  });

  it("password salah dan email tidak terdaftar membalas 401 yang sama persis", async () => {
    const wrongPassword = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "rani@email.com", password: "salah123" })
      .expect(401);
    const unknownEmail = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "budi@email.com", password: "rahasia123" })
      .expect(401);

    expect(wrongPassword.body).toEqual({
      error: { code: "INVALID_CREDENTIALS", message: "Email atau password salah." },
    });
    expect(unknownEmail.body).toEqual(wrongPassword.body);
  });

  it("400 VALIDATION_ERROR kalau email atau password kosong", async () => {
    const res = await request(app).post("/api/v1/auth/login").send({ email: "", password: "" }).expect(400);
    expect(Object.keys(res.body.error.details.fieldErrors).sort()).toEqual(["email", "password"]);
  });
});

describe("POST /api/v1/auth/register persetujuan Syarat Layanan", () => {
  it("menolak register tanpa terms_accepted atau dengan false", async () => {
    const app = buildApp();
    // undefined tidak ikut dikirim di JSON, jadi body pertama sama dengan body tanpa terms_accepted.
    for (const body of [{ ...rani, terms_accepted: undefined }, { ...rani, terms_accepted: false }]) {
      const res = await request(app).post("/api/v1/auth/register").send(body).expect(400);
      expect(res.body.error.details.fieldErrors.terms_accepted).toEqual(["Kamu perlu menyetujui Syarat Layanan dan Kebijakan Privasi"]);
    }
  });
});

describe("GET /api/v1/auth/me", () => {
  let app: ReturnType<typeof buildApp>;
  beforeEach(() => {
    app = buildApp();
  });

  it("200 dengan UserDto milik pemilik token", async () => {
    await request(app).post("/api/v1/auth/register").send(rani).expect(201);
    const login = await request(app).post("/api/v1/auth/login").send(rani).expect(200);

    const res = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${login.body.data.access_token}`)
      .expect(200);

    expect(res.body.data).toMatchObject({ name: "Rani Putri", email: "rani@email.com" });
    expect(res.body.data).not.toHaveProperty("password_hash");
  });

  it("401 UNAUTHORIZED tanpa header Authorization", async () => {
    const res = await request(app).get("/api/v1/auth/me").expect(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("401 UNAUTHORIZED kalau header bukan format Bearer", async () => {
    await request(app).get("/api/v1/auth/me").set("Authorization", "Basic cmFuaTpyYWhhc2lh").expect(401);
  });
});

describe("PATCH /api/v1/auth/me", () => {
  let app: ReturnType<typeof buildApp>;
  let token: string;
  beforeEach(async () => {
    app = buildApp();
    await request(app).post("/api/v1/auth/register").send(rani).expect(201);
    token = (await request(app).post("/api/v1/auth/login").send(rani).expect(200)).body.data.access_token;
  });

  it("mengganti nama (di-trim), dan GET /me ikut memakai nama baru", async () => {
    const res = await request(app).patch("/api/v1/auth/me").set("Authorization", `Bearer ${token}`).send({ name: "  Rani  " }).expect(200);
    expect(res.body.data).toMatchObject({ name: "Rani", email: "rani@email.com" });

    const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${token}`).expect(200);
    expect(me.body.data.name).toBe("Rani");
  });

  it("menolak nama kosong dan nama lebih dari 100 karakter", async () => {
    const empty = await request(app).patch("/api/v1/auth/me").set("Authorization", `Bearer ${token}`).send({ name: "   " }).expect(400);
    expect(empty.body.error.details.fieldErrors.name).toEqual(["Nama wajib diisi"]);
    const long = await request(app).patch("/api/v1/auth/me").set("Authorization", `Bearer ${token}`).send({ name: "a".repeat(101) }).expect(400);
    expect(long.body.error.details.fieldErrors.name).toEqual(["Nama maksimal 100 karakter"]);
  });

  it("email tidak ikut berubah walaupun dikirim", async () => {
    const res = await request(app)
      .patch("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Rani", email: "lain@email.com" })
      .expect(200);
    expect(res.body.data.email).toBe("rani@email.com");
  });

  it("wajib login", async () => {
    await request(app).patch("/api/v1/auth/me").send({ name: "Rani" }).expect(401);
  });
});

describe("Rate limit POST /api/v1/auth/login", () => {
  let app: ReturnType<typeof buildApp>;
  beforeEach(async () => {
    app = buildApp();
    await request(app).post("/api/v1/auth/register").send(rani).expect(201);
  });

  const wrong = { email: "rani@email.com", password: "salah1234" };
  // supertest terhubung dari 127.0.0.1 (loopback, dipercaya), jadi X-Forwarded-For dipakai sebagai IP user.
  const fromIp = (ip: string) => request(app).post("/api/v1/auth/login").set("X-Forwarded-For", ip);

  it("5 login gagal dari IP yang sama lolos, yang ke-6 dibalas 429 dengan Retry-After", async () => {
    for (let i = 0; i < 5; i++) await fromIp("203.0.113.10").send(wrong).expect(401);

    const res = await fromIp("203.0.113.10").send(wrong).expect(429);
    expect(res.body.error).toEqual({
      code: "TOO_MANY_REQUESTS",
      message: "Terlalu banyak percobaan masuk. Coba lagi dalam 1 menit.",
    });
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);

    // Password benar pun ditolak selama masih dalam jendela 1 menit.
    await fromIp("203.0.113.10").send(rani).expect(429);
  });

  it("IP lain tidak ikut terkunci", async () => {
    for (let i = 0; i < 5; i++) await fromIp("203.0.113.10").send(wrong).expect(401);
    await fromIp("203.0.113.10").send(wrong).expect(429);

    await fromIp("198.51.100.20").send(rani).expect(200);
  });

  it("login yang berhasil tidak dihitung", async () => {
    for (let i = 0; i < 6; i++) await fromIp("203.0.113.10").send(rani).expect(200);
    await fromIp("203.0.113.10").send(wrong).expect(401);
  });
});

describe("X-Forwarded-For dari alamat yang tidak dipercaya", () => {
  it("diabaikan, jadi mengganti IP palsu di setiap request tidak memberi jatah percobaan baru", async () => {
    // trustProxy diisi IP lain, sehingga supertest (127.0.0.1) bukan proxy yang dipercaya.
    const container = createContainer({
      transactionRepository: new InMemoryTransactionRepository(),
      categoryRepository: new InMemoryCategoryRepository(),
      accountRepository: new InMemoryAccountRepository(),
      budgetRepository: new InMemoryBudgetRepository(),
      userRepository: new InMemoryUserRepository(),
      passwordResetTokenRepository: new InMemoryPasswordResetTokenRepository(),
      mailer: new InMemoryMailer(),
      jwtSecret: "kunci-rahasia-test-yang-panjangnya-lebih-dari-32-karakter",
    });
    const app = createApp({
      container,
      logger: pino({ level: "silent" }),
      apiPrefix: "/api/v1",
      corsOrigins: [],
      trustProxy: "10.0.0.1",
    });
    const wrong = { email: "rani@email.com", password: "salah1234" };

    for (let i = 0; i < 5; i++) {
      await request(app).post("/api/v1/auth/login").set("X-Forwarded-For", `198.51.100.${i}`).send(wrong).expect(401);
    }
    await request(app).post("/api/v1/auth/login").set("X-Forwarded-For", "198.51.100.99").send(wrong).expect(429);
  });
});

const JWT_SECRET = "kunci-rahasia-test-yang-panjangnya-lebih-dari-32-karakter";

/**
 * Lupa dan reset password (API-CONTRACT.md bagian 4.13). Mailer in-memory menyimpan email yang dikirim,
 * jadi test bisa mengambil token dari link di dalamnya. Waktu bisa dimajukan lewat `advance`.
 */
function buildResetApp() {
  const mailer = new InMemoryMailer();
  let offsetMs = 0;
  const container = createContainer({
    transactionRepository: new InMemoryTransactionRepository(),
    categoryRepository: new InMemoryCategoryRepository(),
    accountRepository: new InMemoryAccountRepository(),
    budgetRepository: new InMemoryBudgetRepository(),
    userRepository: new InMemoryUserRepository(),
    passwordResetTokenRepository: new InMemoryPasswordResetTokenRepository(),
    mailer,
    jwtSecret: JWT_SECRET,
    clock: { now: () => new Date(Date.now() + offsetMs) },
  });
  const app = createApp({ container, logger: pino({ level: "silent" }), apiPrefix: "/api/v1", corsOrigins: [] });
  return {
    app,
    mailer,
    advance: (ms: number) => {
      offsetMs += ms;
    },
  };
}


describe("Lupa dan reset password", () => {
  let ctx: ReturnType<typeof buildResetApp>;
  const requestReset = (email = "rani@email.com") => request(ctx.app).post("/api/v1/auth/password-reset/request").send({ email });
  const verify = (token: string) => request(ctx.app).post("/api/v1/auth/password-reset/verify").send({ token });
  const confirm = (token: string, password: string) =>
    request(ctx.app).post("/api/v1/auth/password-reset/confirm").send({ token, password });
  /** Meminta link reset untuk Rani lalu mengambil token dari email yang terkirim. */
  async function resetToken(): Promise<string> {
    await requestReset().expect(202);
    const token = ctx.mailer.lastResetToken("rani@email.com");
    if (!token) throw new Error("Email reset tidak terkirim");
    return token;
  }

  beforeEach(async () => {
    ctx = buildResetApp();
    await request(ctx.app).post("/api/v1/auth/register").send(rani).expect(201);
  });

  describe("POST /password-reset/request", () => {
    it("202 tanpa body dan mengirim email berisi link ke layar Reset password", async () => {
      const res = await requestReset(" Rani@Email.com ").expect(202);
      expect(res.text).toBe("");

      expect(ctx.mailer.sent).toHaveLength(1);
      const [email] = ctx.mailer.sent;
      expect(email?.to).toBe("rani@email.com");
      expect(email?.text).toMatch(/http:\/\/localhost:3200\/reset-password\?token=[\w-]{43}/);
    });

    it("email yang tidak terdaftar juga dibalas 202, tapi tidak ada email yang dikirim", async () => {
      const res = await requestReset("budi@email.com").expect(202);
      expect(res.text).toBe("");
      expect(ctx.mailer.sent).toHaveLength(0);
    });

    it("400 VALIDATION_ERROR kalau format email salah", async () => {
      const res = await requestReset("rani-email.com").expect(400);
      expect(res.body.error.details.fieldErrors).toHaveProperty("email");
    });

    it("permintaan kedua dalam 30 detik tidak mengirim email lagi, setelah 30 detik dikirim lagi", async () => {
      await requestReset().expect(202);
      await requestReset().expect(202);
      expect(ctx.mailer.sent).toHaveLength(1);

      ctx.advance(31_000);
      await requestReset().expect(202);
      expect(ctx.mailer.sent).toHaveLength(2);
    });

    it("permintaan ke-6 dari IP yang sama dalam 15 menit dibalas 429", async () => {
      const fromIp = () => request(ctx.app).post("/api/v1/auth/password-reset/request").set("X-Forwarded-For", "203.0.113.10");
      for (let i = 0; i < 5; i++) await fromIp().send({ email: `orang${i}@email.com` }).expect(202);
      const res = await fromIp().send({ email: "rani@email.com" }).expect(429);
      expect(res.body.error).toEqual({ code: "TOO_MANY_REQUESTS", message: "Terlalu banyak permintaan reset password. Coba lagi nanti." });
    });
  });

  describe("POST /password-reset/verify", () => {
    it("200 dengan email pemilik token, dan token belum terpakai", async () => {
      const token = await resetToken();
      expect((await verify(token).expect(200)).body).toEqual({ data: { email: "rani@email.com" } });
      await verify(token).expect(200);
    });

    it("400 INVALID_RESET_TOKEN untuk token kosong atau tidak dikenal", async () => {
      for (const token of ["", "token-asal"]) {
        const res = await verify(token).expect(400);
        expect(res.body.error).toEqual({
          code: "INVALID_RESET_TOKEN",
          message: "Link reset sudah kedaluwarsa atau sudah dipakai. Minta link baru, ya.",
        });
      }
    });

    it("token yang sudah lewat 30 menit ditolak", async () => {
      const token = await resetToken();
      ctx.advance(30 * 60_000 + 1_000);
      expect((await verify(token).expect(400)).body.error.code).toBe("INVALID_RESET_TOKEN");
    });

    it("link lama tidak berlaku lagi setelah pengguna meminta link baru", async () => {
      const oldToken = await resetToken();
      ctx.advance(31_000);
      const newToken = await resetToken();
      await verify(oldToken).expect(400);
      await verify(newToken).expect(200);
    });
  });

  describe("POST /password-reset/confirm", () => {
    it("204, lalu login dengan password baru berhasil dan password lama ditolak", async () => {
      const token = await resetToken();
      const res = await confirm(token, "passwordBaru99").expect(204);
      expect(res.text).toBe("");

      await request(ctx.app).post("/api/v1/auth/login").send({ email: "rani@email.com", password: "passwordBaru99" }).expect(200);
      await request(ctx.app).post("/api/v1/auth/login").send({ email: "rani@email.com", password: "rahasia123" }).expect(401);
    });

    it("token hanya bisa dipakai sekali", async () => {
      const token = await resetToken();
      await confirm(token, "passwordBaru99").expect(204);
      expect((await confirm(token, "passwordLain77").expect(400)).body.error.code).toBe("INVALID_RESET_TOKEN");
      await verify(token).expect(400);
    });

    it("password yang melanggar aturan dibalas 400 di field password, dan token masih bisa dipakai", async () => {
      const token = await resetToken();
      const res = await confirm(token, "tanpaangka").expect(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      expect(res.body.error.details.fieldErrors.password).toEqual(["Password harus mengandung huruf dan angka"]);

      await confirm(token, "passwordBaru99").expect(204);
    });

    it("token yang tidak dikenal dibalas INVALID_RESET_TOKEN", async () => {
      expect((await confirm("token-asal", "passwordBaru99").expect(400)).body.error.code).toBe("INVALID_RESET_TOKEN");
    });

    it("400 VALIDATION_ERROR kalau token atau password tidak dikirim", async () => {
      const res = await request(ctx.app).post("/api/v1/auth/password-reset/confirm").send({}).expect(400);
      expect(Object.keys(res.body.error.details.fieldErrors).sort()).toEqual(["password", "token"]);
    });

    it("sesi lama dikeluarkan: token login yang dibuat sebelum reset dibalas 401, token baru diterima", async () => {
      const login = await request(ctx.app).post("/api/v1/auth/login").send(rani).expect(200);
      const userId = (await request(ctx.app).get("/api/v1/auth/me").set("Authorization", `Bearer ${login.body.data.access_token}`).expect(200)).body
        .data.id;
      // Token yang dibuat 1 menit sebelum reset. iat berpresisi detik, jadi token dari login di atas
      // bisa jatuh di detik yang sama dengan reset dan tidak bisa dipakai untuk menguji ini.
      const oldToken = await new SignJWT()
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(userId)
        .setIssuedAt(Math.floor(Date.now() / 1000) - 60)
        .setExpirationTime("1h")
        .sign(new TextEncoder().encode(JWT_SECRET));
      await request(ctx.app).get("/api/v1/transactions").set("Authorization", `Bearer ${oldToken}`).expect(200);

      await confirm(await resetToken(), "passwordBaru99").expect(204);

      const rejected = await request(ctx.app).get("/api/v1/transactions").set("Authorization", `Bearer ${oldToken}`).expect(401);
      expect(rejected.body.error).toEqual({ code: "UNAUTHORIZED", message: "Sesi kamu sudah habis. Silakan masuk lagi." });

      const relogin = await request(ctx.app).post("/api/v1/auth/login").send({ email: "rani@email.com", password: "passwordBaru99" }).expect(200);
      await request(ctx.app).get("/api/v1/auth/me").set("Authorization", `Bearer ${relogin.body.data.access_token}`).expect(200);
    });
  });
});

/** Masuk dengan Google (API-CONTRACT.md bagian 4.16). Google diganti versi palsu: setiap `code` punya identitas sendiri. */
function buildGoogleApp(options: { configured?: boolean } = {}) {
  const identities = new Map<string, GoogleIdentity>();
  const google: GoogleIdentityProvider = {
    authorizationUrl: ({ state, codeChallenge }) => `https://google.test/auth?state=${state}&code_challenge=${codeChallenge}`,
    exchangeCode: async ({ code }) => {
      const identity = identities.get(code);
      if (!identity) throw new GoogleSignInFailedError();
      return identity;
    },
  };
  const users = new InMemoryUserRepository();
  const mailer = new InMemoryMailer();
  const container = createContainer({
    transactionRepository: new InMemoryTransactionRepository(),
    categoryRepository: new InMemoryCategoryRepository(),
    accountRepository: new InMemoryAccountRepository(),
    budgetRepository: new InMemoryBudgetRepository(),
    userRepository: users,
    passwordResetTokenRepository: new InMemoryPasswordResetTokenRepository(),
    mailer,
    jwtSecret: JWT_SECRET,
    google: options.configured === false ? null : google,
  });
  const app = createApp({ container, logger: pino({ level: "silent" }), apiPrefix: "/api/v1", corsOrigins: [] });
  return { app, identities, users, mailer };
}

describe("Masuk dengan Google", () => {
  const raniGoogle: GoogleIdentity = { googleId: "google-rani", email: "Rani@Email.com", emailVerified: true, name: "Rani Google" };
  const VERIFIER = "v".repeat(43);
  let ctx: ReturnType<typeof buildGoogleApp>;

  const signIn = (code: string) => request(ctx.app).post("/api/v1/auth/google").send({ code, code_verifier: VERIFIER });
  const login = (password: string) => request(ctx.app).post("/api/v1/auth/login").send({ email: "rani@email.com", password });
  const me = (token: string) => request(ctx.app).get("/api/v1/auth/me").set("Authorization", `Bearer ${token}`);

  beforeEach(() => {
    ctx = buildGoogleApp();
    ctx.identities.set("kode-rani", raniGoogle);
  });

  it("start memberi nilai acak baru setiap kali, dan challenge di URL adalah hash dari code_verifier", async () => {
    const first = await request(ctx.app).post("/api/v1/auth/google/start").expect(200);
    const second = await request(ctx.app).post("/api/v1/auth/google/start").expect(200);
    const { authorization_url, state, code_verifier } = first.body.data;

    const params = new URL(authorization_url).searchParams;
    expect(params.get("state")).toBe(state);
    expect(params.get("code_challenge")).toBe(createHash("sha256").update(code_verifier).digest("base64url"));
    expect(authorization_url).not.toContain(code_verifier);
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(second.body.data.state).not.toBe(state);
    expect(second.body.data.code_verifier).not.toBe(code_verifier);
  });

  it("user baru: akun dibuat, syarat layanan dicatat, dan login kedua masuk ke akun yang sama", async () => {
    const first = await signIn("kode-rani").expect(200);
    expect(first.body.data).toEqual({ access_token: expect.any(String), expires_in: 86_400, is_new_user: true });
    const profile = (await me(first.body.data.access_token).expect(200)).body.data;
    expect(profile).toMatchObject({ name: "Rani Google", email: "rani@email.com", google_connected: true });
    expect((await ctx.users.findById(profile.id))?.termsAcceptedAt).toBeInstanceOf(Date);

    // Email di akun Google berganti, tapi ID-nya sama.
    ctx.identities.set("kode-kedua", { ...raniGoogle, email: "rani.baru@email.com" });
    const second = await signIn("kode-kedua").expect(200);
    expect(second.body.data.is_new_user).toBe(false);
    expect((await me(second.body.data.access_token).expect(200)).body.data.id).toBe(profile.id);
  });

  it("akun Google tanpa password tidak bisa dimasuki lewat form login, termasuk dengan password palsu internal", async () => {
    await signIn("kode-rani").expect(200);
    for (const password of ["rahasia123", "password-palsu-untuk-menyamakan-waktu"]) {
      expect((await login(password).expect(401)).body.error.code).toBe("INVALID_CREDENTIALS");
    }
  });

  it("email yang sudah terdaftar dihubungkan: password lama dan sesi lama tidak berlaku lagi", async () => {
    const registered = (await request(ctx.app).post("/api/v1/auth/register").send(rani).expect(201)).body.data;
    const oldToken = await new SignJWT()
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(registered.id)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 60)
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(JWT_SECRET));
    await me(oldToken).expect(200);

    const res = await signIn("kode-rani").expect(200);
    expect(res.body.data.is_new_user).toBe(false);
    const profile = (await me(res.body.data.access_token).expect(200)).body.data;
    expect(profile).toMatchObject({ id: registered.id, name: "Rani Putri", google_connected: true });

    await login("rahasia123").expect(401);
    await me(oldToken).expect(401);
  });

  it("setelah terhubung, password baru bisa dibuat lewat Lupa password dan Google tetap berlaku", async () => {
    await signIn("kode-rani").expect(200);
    await request(ctx.app).post("/api/v1/auth/password-reset/request").send({ email: "rani@email.com" }).expect(202);
    const token = ctx.mailer.lastResetToken("rani@email.com");
    await request(ctx.app).post("/api/v1/auth/password-reset/confirm").send({ token, password: "passwordBaru99" }).expect(204);

    await login("passwordBaru99").expect(200);
    await signIn("kode-rani").expect(200);
  });

  it("email Google yang belum terverifikasi ditolak, dan akun yang sudah ada tidak berubah", async () => {
    await request(ctx.app).post("/api/v1/auth/register").send(rani).expect(201);
    ctx.identities.set("kode-palsu", { ...raniGoogle, emailVerified: false });
    expect((await signIn("kode-palsu").expect(400)).body.error.code).toBe("GOOGLE_SIGN_IN_FAILED");
    await login("rahasia123").expect(200);
  });

  it("akun Google lain dengan email yang sama ditolak dengan 409", async () => {
    await signIn("kode-rani").expect(200);
    ctx.identities.set("kode-lain", { ...raniGoogle, googleId: "google-orang-lain" });
    expect((await signIn("kode-lain").expect(409)).body.error.code).toBe("GOOGLE_ACCOUNT_MISMATCH");
  });

  it("body yang tidak lengkap dan code yang salah dibalas 400, lalu 429 setelah 5 kali gagal", async () => {
    const empty = await request(ctx.app).post("/api/v1/auth/google").send({}).expect(400);
    expect(Object.keys(empty.body.error.details.fieldErrors).sort()).toEqual(["code", "code_verifier"]);
    for (let i = 0; i < 4; i++) expect((await signIn("kode-salah").expect(400)).body.error.code).toBe("GOOGLE_SIGN_IN_FAILED");
    await signIn("kode-salah").expect(429);
  });

  it("503 GOOGLE_UNAVAILABLE kalau kredensial Google kosong", async () => {
    ctx = buildGoogleApp({ configured: false });
    expect((await request(ctx.app).post("/api/v1/auth/google/start").expect(503)).body.error.code).toBe("GOOGLE_UNAVAILABLE");
    expect((await signIn("kode-rani").expect(503)).body.error.code).toBe("GOOGLE_UNAVAILABLE");
  });
});
