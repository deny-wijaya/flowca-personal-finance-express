import { pino } from "pino";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../app.ts";
import { createContainer } from "../../../di/container.ts";
import { InMemoryUserRepository } from "../../auth/infrastructure/in-memory-user-repository.ts";
import { InMemoryPasswordResetTokenRepository } from "../../auth/infrastructure/in-memory-password-reset-token-repository.ts";
import { InMemoryMailer } from "../../auth/infrastructure/in-memory-mailer.ts";
import { JoseTokenIssuer } from "../../auth/infrastructure/jose-token-issuer.ts";
import { InMemoryAccountRepository } from "../infrastructure/in-memory-account-repository.ts";
import { InMemoryBudgetRepository } from "../infrastructure/in-memory-budget-repository.ts";
import { InMemoryCategoryRepository } from "../infrastructure/in-memory-category-repository.ts";
import { InMemoryTransactionRepository } from "../infrastructure/in-memory-transaction-repository.ts";

/**
 * Test end-to-end level HTTP: request asli masuk ke Express, lewat middleware,
 * controller, use case, sampai repository in-memory. Tidak membuka port sungguhan.
 * Semua endpoint /transactions wajib login, jadi setiap request memakai `api`,
 * yaitu supertest agent yang selalu mengirim header Authorization dengan token yang valid.
 */
const JWT_SECRET = "kunci-rahasia-test-yang-panjangnya-lebih-dari-32-karakter";

function buildApp() {
  const categoryRepository: InMemoryCategoryRepository = new InMemoryCategoryRepository(() => transactionRepository.ledger());
  const accountRepository: InMemoryAccountRepository = new InMemoryAccountRepository(() => transactionRepository.ledger());
  const transactionRepository = new InMemoryTransactionRepository([], categoryRepository, accountRepository);
  const container = createContainer({
    transactionRepository,
    categoryRepository,
    accountRepository,
    budgetRepository: new InMemoryBudgetRepository(categoryRepository),
    userRepository: new InMemoryUserRepository(),
    passwordResetTokenRepository: new InMemoryPasswordResetTokenRepository(),
    mailer: new InMemoryMailer(),
    jwtSecret: JWT_SECRET,
    clock: { now: () => new Date("2026-11-14T10:00:00+07:00") },
  });
  return createApp({ container, logger: pino({ level: "silent" }), apiPrefix: "/api/v1", corsOrigins: [] });
}

const gojek = {
  id: "seed-1",
  type: "expense",
  amount: 64_000,
  category_id: "cat_expense_transportasi",
  // Diisi di beforeEach dengan akun milik user yang sedang login.
  account_id: "",
  note: "Gojek ke kantor",
  occurred_at: "2026-11-06T09:00:00+07:00",
};

/** Membuat akun lewat API dan mengembalikan id-nya. */
async function createAccount(agent: ReturnType<typeof request.agent>, name: string, openingBalance = 0): Promise<string> {
  const res = await agent.post("/api/v1/accounts").send({ name, kind: "bank", opening_balance: openingBalance }).expect(201);
  return res.body.data.id;
}

describe("/api/v1/transactions", () => {
  let app: ReturnType<typeof buildApp>;
  let api: ReturnType<typeof request.agent>;
  beforeEach(async () => {
    app = buildApp();
    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_test");
    api = request.agent(app).set("Authorization", `Bearer ${token}`);
    gojek.account_id = await createAccount(api, "BCA");
  });

  it("transaksi milik user lain dibalas 404, persis seperti transaksi yang tidak ada", async () => {
    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_budi");
    const budi = request.agent(app).set("Authorization", `Bearer ${token}`);
    const { body } = await api.post("/api/v1/transactions").send(gojek).expect(201);
    const id = body.data.id;

    const list = await budi.get("/api/v1/transactions").expect(200);
    expect(list.body).toEqual({ data: [], page: { limit: 20, next_cursor: null } });

    const viaGet = await budi.get(`/api/v1/transactions/${id}`).expect(404);
    const unknown = await budi.get("/api/v1/transactions/trx_tidak_ada").expect(404);
    expect(viaGet.body.error.code).toBe(unknown.body.error.code);
    await budi.patch(`/api/v1/transactions/${id}`).send({ amount: 1 }).expect(404);
    await budi.delete(`/api/v1/transactions/${id}`).expect(404);

    // Milik Rani tetap utuh.
    const mine = await api.get(`/api/v1/transactions/${id}`).expect(200);
    expect(mine.body.data.amount).toBe(64_000);
  });

  it("tanpa token membalas 401 UNAUTHORIZED", async () => {
    const res = await request(app).get("/api/v1/transactions").expect(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("token palsu membalas 401 UNAUTHORIZED", async () => {
    const res = await request(app).get("/api/v1/transactions").set("Authorization", "Bearer bukan.token.asli").expect(401);
    expect(res.body.error).toEqual({ code: "UNAUTHORIZED", message: "Sesi kamu sudah habis. Silakan masuk lagi." });
  });

  it("GET mengembalikan transaksi dengan id seed-1", async () => {
    const created = await api.post("/api/v1/transactions").send(gojek).expect(201);

    const idWrong = created.body.data.id

    const res = await api.get(`/api/v1/transactions/${idWrong}`).expect(200);
    expect(created.body.data.id).toBe(res.body.data.id)
  });

  it("POST membuat transaksi dan GET mengembalikannya dalam envelope { data }", async () => {
    const created = await api.post("/api/v1/transactions").send(gojek).expect(201);
    expect(created.body.data).toMatchObject({ amount: 64_000, occurred_at: "2026-11-06T02:00:00.000Z" });

    const list = await api.get("/api/v1/transactions").query({ type: "expense" }).expect(200);
    expect(list.body.data).toHaveLength(1);
  });

  it("POST dengan body tidak lengkap membalas 400 VALIDATION_ERROR per field", async () => {
    const res = await api.post("/api/v1/transactions").send({ type: "expense" }).expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.fieldErrors).toHaveProperty("amount");
  });

  it("POST dengan kategori yang salah membalas 400 dari aturan domain", async () => {
    const res = await api.post("/api/v1/transactions").send({ ...gojek, category_id: "cat_income_gaji" }).expect(400);
    expect(res.body.error.details.fieldErrors.category_id).toEqual(["Kategori Gaji tidak bisa dipakai untuk pengeluaran"]);
  });

  it("POST dengan JSON rusak membalas 400 INVALID_JSON", async () => {
    const res = await api
      .post("/api/v1/transactions")
      .set("Content-Type", "application/json")
      .send("{amount:")
      .expect(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });

  it("PATCH lalu DELETE transaksi", async () => {
    const { body } = await api.post("/api/v1/transactions").send(gojek).expect(201);
    const id = body.data.id;

    const patched = await api.patch(`/api/v1/transactions/${id}`).send({ amount: 70_000 }).expect(200);
    expect(patched.body.data.amount).toBe(70_000);

    await api.delete(`/api/v1/transactions/${id}`).expect(204);
    await api.delete(`/api/v1/transactions/${id}`).expect(404);
  });

  describe("pagination dan pencarian", () => {
    // Transaksi ke-n tercatat pukul 08.0n, jadi transaksi dengan n terbesar adalah yang terbaru.
    async function seed(count: number) {
      for (let n = 1; n <= count; n++) {
        await api
          .post("/api/v1/transactions")
          .send({ ...gojek, note: `Gojek ke-${n}`, occurred_at: `2026-11-02T08:${String(n).padStart(2, "0")}:00+07:00` })
          .expect(201);
      }
    }

    it("halaman pertama berisi limit item terbaru, next_cursor membuka halaman berikutnya", async () => {
      await seed(5);

      const first = await api.get("/api/v1/transactions").query({ limit: 2 }).expect(200);
      expect(first.body.data.map((t: { note: string }) => t.note)).toEqual(["Gojek ke-5", "Gojek ke-4"]);
      expect(first.body.page).toEqual({ limit: 2, next_cursor: expect.any(String) });

      const second = await api.get("/api/v1/transactions").query({ limit: 2, cursor: first.body.page.next_cursor }).expect(200);
      expect(second.body.data.map((t: { note: string }) => t.note)).toEqual(["Gojek ke-3", "Gojek ke-2"]);

      const last = await api.get("/api/v1/transactions").query({ limit: 2, cursor: second.body.page.next_cursor }).expect(200);
      expect(last.body.data.map((t: { note: string }) => t.note)).toEqual(["Gojek ke-1"]);
      expect(last.body.page.next_cursor).toBeNull();
    });

    it("tanpa limit memakai bawaan 20", async () => {
      await seed(21);
      const res = await api.get("/api/v1/transactions").expect(200);
      expect(res.body.data).toHaveLength(20);
      expect(res.body.page.limit).toBe(20);
      expect(res.body.page.next_cursor).not.toBeNull();
    });

    it("menolak limit di luar 1-100 dan cursor yang rusak", async () => {
      for (const limit of ["0", "101", "abc", "2.5"]) {
        const res = await api.get("/api/v1/transactions").query({ limit }).expect(400);
        expect(res.body.error.details.fieldErrors.limit).toEqual(["limit harus bilangan bulat 1 sampai 100"]);
      }
      for (const cursor of ["bukan-cursor", Buffer.from(JSON.stringify({ o: "kemarin" })).toString("base64url")]) {
        const res = await api.get("/api/v1/transactions").query({ cursor }).expect(400);
        expect(res.body.error.details.fieldErrors.cursor).toEqual(["Cursor tidak valid"]);
      }
    });

    it("q mencari di catatan dan kategori tanpa membedakan huruf besar kecil, category_id mencocokkan persis", async () => {
      await seed(2);
      await api
        .post("/api/v1/transactions")
        .send({ type: "income", amount: 12_500_000, category_id: "cat_income_gaji", account_id: gojek.account_id, note: "Gaji bulanan", occurred_at: "2026-11-01T09:00:00+07:00" })
        .expect(201);

      const byQ = await api.get("/api/v1/transactions").query({ q: "GOJEK KE-2" }).expect(200);
      expect(byQ.body.data.map((t: { note: string }) => t.note)).toEqual(["Gojek ke-2"]);

      const byCategory = await api.get("/api/v1/transactions").query({ category_id: "cat_income_gaji" }).expect(200);
      expect(byCategory.body.data.map((t: { note: string }) => t.note)).toEqual(["Gaji bulanan"]);

      const empty = await api.get("/api/v1/transactions").query({ q: "   " }).expect(400);
      expect(empty.body.error.details.fieldErrors.q).toEqual(["Kata pencarian tidak boleh kosong"]);
    });
  });

  it("endpoint yang tidak ada membalas 404 ROUTE_NOT_FOUND", async () => {
    const res = await api.get("/api/v1/laporan").expect(404);
    expect(res.body.error.code).toBe("ROUTE_NOT_FOUND");
  });
});

describe("/api/v1/summary", () => {
  let api: ReturnType<typeof request.agent>;
  beforeEach(async () => {
    const app = buildApp();
    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_test");
    api = request.agent(app).set("Authorization", `Bearer ${token}`);
    gojek.account_id = await createAccount(api, "BCA");
  });

  const november = { from: "2026-11-01T00:00:00+07:00", to: "2026-11-30T23:59:59.999+07:00" };

  it("membalas ringkasan periode dengan nama field snake_case", async () => {
    await api.post("/api/v1/transactions").send(gojek).expect(201);
    await api
      .post("/api/v1/transactions")
      .send({ type: "income", amount: 12_500_000, category_id: "cat_income_gaji", account_id: gojek.account_id, occurred_at: "2026-11-01T09:00:00+07:00" })
      .expect(201);

    const res = await api.get("/api/v1/summary").query(november).expect(200);

    expect(res.body).toEqual({
      data: {
        total_income: 12_500_000,
        total_expense: 64_000,
        net_cashflow: 12_436_000,
        transaction_count: 2,
        income_count: 1,
        expense_count: 1,
        expense_by_category: [{ category_id: "cat_expense_transportasi", category: "Transportasi", amount: 64_000 }],
      },
    });
  });

  it("menolak request tanpa from dan to", async () => {
    const res = await api.get("/api/v1/summary").expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(res.body.error.details.fieldErrors)).toEqual(["from", "to"]);
  });

  it("menolak from yang lebih besar dari to", async () => {
    const res = await api.get("/api/v1/summary").query({ from: november.to, to: november.from }).expect(400);
    expect(res.body.error.details.fieldErrors.from).toEqual(["`from` harus sebelum `to`"]);
  });

  it("wajib login", async () => {
    const res = await request(buildApp()).get("/api/v1/summary").query(november).expect(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });
});

describe("/api/v1/categories", () => {
  let app: ReturnType<typeof buildApp>;
  let api: ReturnType<typeof request.agent>;
  beforeEach(async () => {
    app = buildApp();
    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_test");
    api = request.agent(app).set("Authorization", `Bearer ${token}`);
    gojek.account_id = await createAccount(api, "BCA");
  });

  it("GET mengembalikan kategori bawaan per jenis dengan objek page", async () => {
    const res = await api.get("/api/v1/categories").query({ type: "income", limit: 100 }).expect(200);
    expect(res.body.data[0]).toEqual({ id: "cat_income_gaji", name: "Gaji", type: "income", is_default: true });
    expect(res.body.data).toHaveLength(6);
    expect(res.body.page).toEqual({ limit: 100, next_cursor: null });
  });

  it("POST membuat kategori kustom, lalu kategori itu bisa dipakai transaksi dan tampil namanya", async () => {
    const created = await api.post("/api/v1/categories").send({ name: " Kos ", type: "expense" }).expect(201);
    expect(created.body.data).toMatchObject({ name: "Kos", type: "expense", is_default: false });

    const trx = await api.post("/api/v1/transactions").send({ ...gojek, category_id: created.body.data.id }).expect(201);
    expect(trx.body.data).toMatchObject({ category_id: created.body.data.id, category: "Kos" });

    const list = await api.get("/api/v1/categories").query({ type: "expense" }).expect(200);
    expect(list.body.data.at(-1).name).toBe("Kos");
  });

  it("POST nama yang sudah ada dibalas 409 CATEGORY_ALREADY_EXISTS di field name", async () => {
    await api.post("/api/v1/categories").send({ name: "Kos", type: "expense" }).expect(201);
    const res = await api.post("/api/v1/categories").send({ name: "kos", type: "expense" }).expect(409);
    expect(res.body.error).toEqual({
      code: "CATEGORY_ALREADY_EXISTS",
      message: "Kategori kos sudah ada",
      details: { fieldErrors: { name: ["Kategori kos sudah ada"] } },
    });
  });

  it("POST menolak nama kosong dan jenis yang salah", async () => {
    const empty = await api.post("/api/v1/categories").send({ name: "   ", type: "expense" }).expect(400);
    expect(empty.body.error.details.fieldErrors.name).toEqual(["Nama kategori wajib diisi"]);
    const badType = await api.post("/api/v1/categories").send({ name: "Kos", type: "transfer" }).expect(400);
    expect(badType.body.error.details.fieldErrors.type).toEqual(["Jenis harus income atau expense"]);
  });

  it("kategori kustom user lain tidak terlihat dan tidak bisa dipakai", async () => {
    const created = await api.post("/api/v1/categories").send({ name: "Kos", type: "expense" }).expect(201);
    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_budi");
    const budi = request.agent(app).set("Authorization", `Bearer ${token}`);

    const list = await budi.get("/api/v1/categories").query({ type: "expense" }).expect(200);
    expect(list.body.data.map((c: { name: string }) => c.name)).not.toContain("Kos");
    const res = await budi.post("/api/v1/transactions").send({ ...gojek, category_id: created.body.data.id }).expect(400);
    expect(res.body.error.details.fieldErrors.category_id).toEqual(["Kategori tidak ditemukan"]);
  });

  it("PATCH mengganti nama kategori kustom, dan transaksinya ikut menampilkan nama baru", async () => {
    const { body } = await api.post("/api/v1/categories").send({ name: "kos", type: "expense" }).expect(201);
    const id = body.data.id;
    const trx = await api.post("/api/v1/transactions").send({ ...gojek, category_id: id }).expect(201);

    // Hanya mengubah huruf besar kecil tidak dianggap bentrok dengan dirinya sendiri.
    const res = await api.patch(`/api/v1/categories/${id}`).send({ name: " Kos " }).expect(200);
    expect(res.body.data).toEqual({ id, name: "Kos", type: "expense", is_default: false });
    const detail = await api.get(`/api/v1/transactions/${trx.body.data.id}`).expect(200);
    expect(detail.body.data.category).toBe("Kos");
  });

  it("PATCH menolak nama kosong, nama dobel, kategori bawaan, dan kategori user lain", async () => {
    const { body } = await api.post("/api/v1/categories").send({ name: "Kos", type: "expense" }).expect(201);
    const url = `/api/v1/categories/${body.data.id}`;
    const empty = await api.patch(url).send({ name: " " }).expect(400);
    expect(empty.body.error.details.fieldErrors.name).toEqual(["Nama kategori wajib diisi"]);
    const dup = await api.patch(url).send({ name: "makanan" }).expect(409);
    expect(dup.body.error.code).toBe("CATEGORY_ALREADY_EXISTS");
    const builtIn = await api.patch("/api/v1/categories/cat_expense_makanan").send({ name: "Jajan" }).expect(400);
    expect(builtIn.body.error.message).toBe("Kategori bawaan tidak bisa diubah");

    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_budi");
    const budi = request.agent(app).set("Authorization", `Bearer ${token}`);
    await budi.patch(url).send({ name: "Punya Budi" }).expect(404);
    await budi.delete(url).expect(404);
  });

  it("DELETE menolak kategori yang masih dipakai dengan 409, lalu berhasil setelah transaksinya dihapus", async () => {
    const { body } = await api.post("/api/v1/categories").send({ name: "Kos", type: "expense" }).expect(201);
    const url = `/api/v1/categories/${body.data.id}`;
    const trx = await api.post("/api/v1/transactions").send({ ...gojek, category_id: body.data.id }).expect(201);

    const used = await api.delete(url).expect(409);
    expect(used.body.error.code).toBe("CATEGORY_IN_USE");
    await api.delete(`/api/v1/transactions/${trx.body.data.id}`).expect(204);
    await api.delete(url).expect(204);
    await api.delete(url).expect(404);
    await api.delete("/api/v1/categories/cat_expense_makanan").expect(400);
  });

  it("wajib login", async () => {
    await request(app).get("/api/v1/categories").expect(401);
    await request(app).delete("/api/v1/categories/cat_1").expect(401);
  });
});

describe("/api/v1/accounts", () => {
  let app: ReturnType<typeof buildApp>;
  let api: ReturnType<typeof request.agent>;
  beforeEach(async () => {
    app = buildApp();
    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_test");
    api = request.agent(app).set("Authorization", `Bearer ${token}`);
  });

  it("POST membuat akun, GET mengembalikan saldo saat ini yang ikut berubah oleh transaksi", async () => {
    const created = await api.post("/api/v1/accounts").send({ name: " BCA ", kind: "bank", opening_balance: 2_000_000 }).expect(201);
    expect(created.body.data).toMatchObject({ name: "BCA", kind: "bank", opening_balance: 2_000_000, balance: 2_000_000 });
    expect(created.body.data.id).toMatch(/^acc_/);

    await api.post("/api/v1/transactions").send({ ...gojek, account_id: created.body.data.id }).expect(201);

    const list = await api.get("/api/v1/accounts").expect(200);
    expect(list.body).toEqual({
      data: [{ ...created.body.data, balance: 2_000_000 - 64_000 }],
      page: { limit: 20, next_cursor: null },
    });
  });

  it("transaksi membawa account_id dan nama akun, dan bisa difilter per akun", async () => {
    const bca = await createAccount(api, "BCA");
    const tunai = await createAccount(api, "Tunai");
    const trx = await api.post("/api/v1/transactions").send({ ...gojek, account_id: tunai }).expect(201);
    expect(trx.body.data).toMatchObject({ account_id: tunai, account: "Tunai" });
    await api.post("/api/v1/transactions").send({ ...gojek, account_id: bca }).expect(201);

    const filtered = await api.get("/api/v1/transactions").query({ account_id: tunai }).expect(200);
    expect(filtered.body.data.map((t: { id: string }) => t.id)).toEqual([trx.body.data.id]);
  });

  it("POST /transactions tanpa account_id atau dengan akun milik user lain dibalas 400", async () => {
    // undefined tidak ikut dikirim di JSON, jadi body ini sama dengan body tanpa account_id.
    const missing = await api.post("/api/v1/transactions").send({ ...gojek, account_id: undefined }).expect(400);
    expect(missing.body.error.details.fieldErrors.account_id).toEqual(["Akun wajib diisi"]);

    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_budi");
    const budi = request.agent(app).set("Authorization", `Bearer ${token}`);
    const milikBudi = await createAccount(budi, "Dompet Budi");
    const foreign = await api.post("/api/v1/transactions").send({ ...gojek, account_id: milikBudi }).expect(400);
    expect(foreign.body.error.details.fieldErrors.account_id).toEqual(["Akun tidak ditemukan"]);

    const budiList = await budi.get("/api/v1/accounts").expect(200);
    expect(budiList.body.data.map((a: { name: string }) => a.name)).toEqual(["Dompet Budi"]);
  });

  it("POST transfer dibalas TransactionDto dengan to_account, dan saldo kedua akun ikut berubah", async () => {
    const mandiri = await createAccount(api, "Mandiri", 5_000_000);
    const bca = await createAccount(api, "BCA");
    const transfer = { type: "transfer", amount: 2_000_000, account_id: mandiri, to_account_id: bca, note: "Pindah dana darurat", occurred_at: "2026-11-10T10:00:00+07:00" };

    const res = await api.post("/api/v1/transactions").send(transfer).expect(201);
    expect(res.body.data).toMatchObject({
      type: "transfer",
      category_id: null,
      category: null,
      account_id: mandiri,
      account: "Mandiri",
      to_account_id: bca,
      to_account: "BCA",
    });

    // Dibandingkan sebagai objek per nama, karena dua akun yang dibuat di milidetik yang sama diurutkan berdasarkan id acak.
    const accounts: { name: string; balance: number }[] = (await api.get("/api/v1/accounts").expect(200)).body.data;
    expect(Object.fromEntries(accounts.map((a) => [a.name, a.balance]))).toEqual({ Mandiri: 3_000_000, BCA: 2_000_000 });

    const summary = await api.get("/api/v1/summary").query({ from: "2026-11-01T00:00:00+07:00", to: "2026-11-30T23:59:59+07:00" }).expect(200);
    expect(summary.body.data).toMatchObject({ total_income: 0, total_expense: 0, transaction_count: 0 });
  });

  it("POST transfer yang salah bentuk dibalas 400 di field yang tepat", async () => {
    const mandiri = await createAccount(api, "Mandiri");
    const base = { type: "transfer", amount: 10_000, account_id: mandiri, occurred_at: "2026-11-10T10:00:00+07:00" };
    const fieldErrorOf = async (body: object) => (await api.post("/api/v1/transactions").send(body).expect(400)).body.error.details.fieldErrors;

    expect(await fieldErrorOf(base)).toEqual({ to_account_id: ["Pilih akun tujuan"] });
    expect(await fieldErrorOf({ ...base, to_account_id: mandiri })).toEqual({ to_account_id: ["Akun tujuan harus berbeda dari akun asal"] });
    expect(await fieldErrorOf({ ...base, to_account_id: "acc_tidak_ada" })).toEqual({ to_account_id: ["Akun tidak ditemukan"] });
    expect(await fieldErrorOf({ ...base, to_account_id: "acc_x", category_id: "cat_expense_lainnya" })).toEqual({ category_id: ["Transfer tidak memakai kategori"] });
    expect(await fieldErrorOf({ ...gojek, account_id: mandiri, to_account_id: mandiri })).toEqual({ to_account_id: ["Akun tujuan hanya untuk transfer"] });
    expect(await fieldErrorOf({ ...gojek, account_id: mandiri, category_id: undefined })).toEqual({ category_id: ["Kategori wajib diisi"] });
  });

  it("POST nama dobel dibalas 409 ACCOUNT_ALREADY_EXISTS, jenis dan saldo yang salah dibalas 400", async () => {
    await createAccount(api, "BCA");
    const dup = await api.post("/api/v1/accounts").send({ name: "bca", kind: "bank", opening_balance: 0 }).expect(409);
    expect(dup.body.error).toEqual({
      code: "ACCOUNT_ALREADY_EXISTS",
      message: "Akun bca sudah ada",
      details: { fieldErrors: { name: ["Akun bca sudah ada"] } },
    });

    const badKind = await api.post("/api/v1/accounts").send({ name: "Dana", kind: "saham", opening_balance: 0 }).expect(400);
    expect(badKind.body.error.details.fieldErrors.kind).toEqual(["Jenis akun harus cash, bank, ewallet, atau credit"]);
    const badBalance = await api.post("/api/v1/accounts").send({ name: "Dana", kind: "ewallet", opening_balance: "seratus" }).expect(400);
    expect(badBalance.body.error.details.fieldErrors.opening_balance).toEqual(["Saldo awal wajib berupa angka"]);
  });

  it("PATCH mengubah sebagian field, dan saldo ikut bergeser mengikuti saldo awal", async () => {
    const id = await createAccount(api, "BCA", 1_000_000);
    await api.post("/api/v1/transactions").send({ ...gojek, account_id: id }).expect(201);

    const renamed = await api.patch(`/api/v1/accounts/${id}`).send({ name: " bca  tabungan " }).expect(200);
    expect(renamed.body.data).toMatchObject({ id, name: "bca tabungan", kind: "bank", opening_balance: 1_000_000, balance: 936_000 });
    const corrected = await api.patch(`/api/v1/accounts/${id}`).send({ kind: "ewallet", opening_balance: 0 }).expect(200);
    expect(corrected.body.data).toMatchObject({ name: "bca tabungan", kind: "ewallet", opening_balance: 0, balance: -64_000 });
  });

  it("PATCH menolak body kosong, nama dobel, saldo salah, dan akun user lain", async () => {
    const id = await createAccount(api, "BCA");
    await createAccount(api, "GoPay");
    await api.patch(`/api/v1/accounts/${id}`).send({}).expect(400);
    const dup = await api.patch(`/api/v1/accounts/${id}`).send({ name: "gopay" }).expect(409);
    expect(dup.body.error).toMatchObject({ code: "ACCOUNT_ALREADY_EXISTS", details: { fieldErrors: { name: ["Akun gopay sudah ada"] } } });
    const bad = await api.patch(`/api/v1/accounts/${id}`).send({ opening_balance: 1.5 }).expect(400);
    expect(bad.body.error.details.fieldErrors.opening_balance).toEqual(["Saldo awal harus bilangan bulat"]);

    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_budi");
    const budi = request.agent(app).set("Authorization", `Bearer ${token}`);
    await budi.patch(`/api/v1/accounts/${id}`).send({ name: "Punya Budi" }).expect(404);
    await budi.delete(`/api/v1/accounts/${id}`).expect(404);
  });

  it("DELETE menolak akun asal dan tujuan transfer dengan 409, dan menghapus akun yang tidak dipakai", async () => {
    const from = await createAccount(api, "BCA", 1_000_000);
    const to = await createAccount(api, "GoPay");
    const unused = await createAccount(api, "Dompet lama");
    await api
      .post("/api/v1/transactions")
      .send({ type: "transfer", amount: 50_000, account_id: from, to_account_id: to, occurred_at: gojek.occurred_at })
      .expect(201);

    for (const id of [from, to]) {
      const res = await api.delete(`/api/v1/accounts/${id}`).expect(409);
      expect(res.body.error.code).toBe("ACCOUNT_IN_USE");
    }
    await api.delete(`/api/v1/accounts/${unused}`).expect(204);
    await api.delete(`/api/v1/accounts/${unused}`).expect(404);
  });

  it("wajib login", async () => {
    await request(app).get("/api/v1/accounts").expect(401);
    await request(app).delete("/api/v1/accounts/acc_1").expect(401);
  });
});

describe("/api/v1/budgets", () => {
  let app: ReturnType<typeof buildApp>;
  let api: ReturnType<typeof request.agent>;
  beforeEach(async () => {
    app = buildApp();
    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_test");
    api = request.agent(app).set("Authorization", `Bearer ${token}`);
  });

  it("PUT membuat anggaran, PUT kedua mengganti nominalnya, GET mengembalikan satu anggaran", async () => {
    const created = await api.put("/api/v1/budgets/cat_expense_makanan").send({ amount: 1_500_000 }).expect(200);
    expect(created.body.data).toEqual({ category_id: "cat_expense_makanan", category: "Makanan", amount: 1_500_000 });

    await api.put("/api/v1/budgets/cat_expense_makanan").send({ amount: 2_000_000 }).expect(200);

    const list = await api.get("/api/v1/budgets").expect(200);
    expect(list.body).toEqual({
      data: [{ category_id: "cat_expense_makanan", category: "Makanan", amount: 2_000_000 }],
      page: { limit: 20, next_cursor: null },
    });
  });

  it("anggaran bisa memakai kategori kustom milik sendiri", async () => {
    const kos = await api.post("/api/v1/categories").send({ name: "Kos", type: "expense" }).expect(201);
    const res = await api.put(`/api/v1/budgets/${kos.body.data.id}`).send({ amount: 1_500_000 }).expect(200);
    expect(res.body.data.category).toBe("Kos");
  });

  it("menolak nominal tidak valid, kategori pemasukan, dan kategori yang tidak ada", async () => {
    for (const amount of [0, -5_000, 1.5]) {
      const res = await api.put("/api/v1/budgets/cat_expense_makanan").send({ amount }).expect(400);
      expect(res.body.error.details.fieldErrors.amount).toEqual(["Nominal anggaran harus bilangan bulat lebih dari 0"]);
    }
    const income = await api.put("/api/v1/budgets/cat_income_gaji").send({ amount: 1_000 }).expect(400);
    expect(income.body.error.details.fieldErrors.category_id).toEqual(["Anggaran hanya untuk kategori pengeluaran"]);
    const unknown = await api.put("/api/v1/budgets/cat_tidak_ada").send({ amount: 1_000 }).expect(404);
    expect(unknown.body.error).toEqual({ code: "NOT_FOUND", message: "Kategori tidak ditemukan" });
  });

  it("DELETE menghapus anggaran, DELETE kedua dibalas 404", async () => {
    await api.put("/api/v1/budgets/cat_expense_hiburan").send({ amount: 300_000 }).expect(200);
    await api.delete("/api/v1/budgets/cat_expense_hiburan").expect(204);
    await api.delete("/api/v1/budgets/cat_expense_hiburan").expect(404);
    expect((await api.get("/api/v1/budgets").expect(200)).body.data).toEqual([]);
  });

  it("anggaran user lain tidak terlihat dan kategori kustom user lain tidak bisa dianggarkan", async () => {
    await api.put("/api/v1/budgets/cat_expense_makanan").send({ amount: 1_500_000 }).expect(200);
    const kos = await api.post("/api/v1/categories").send({ name: "Kos", type: "expense" }).expect(201);
    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_budi");
    const budi = request.agent(app).set("Authorization", `Bearer ${token}`);

    expect((await budi.get("/api/v1/budgets").expect(200)).body.data).toEqual([]);
    await budi.put(`/api/v1/budgets/${kos.body.data.id}`).send({ amount: 1_000 }).expect(404);
    await budi.delete("/api/v1/budgets/cat_expense_makanan").expect(404);
  });

  it("wajib login", async () => {
    await request(app).get("/api/v1/budgets").expect(401);
  });
});

describe("aksi massal /api/v1/transactions/bulk-*", () => {
  let app: ReturnType<typeof buildApp>;
  let api: ReturnType<typeof request.agent>;
  let ids: string[];
  beforeEach(async () => {
    app = buildApp();
    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_test");
    api = request.agent(app).set("Authorization", `Bearer ${token}`);
    gojek.account_id = await createAccount(api, "BCA");
    ids = [];
    for (const note of ["Gojek 1", "Gojek 2", "Gojek 3"]) {
      ids.push((await api.post("/api/v1/transactions").send({ ...gojek, note }).expect(201)).body.data.id);
    }
  });

  it("bulk-delete menghapus semua id yang dipilih, id dobel dihitung sekali", async () => {
    const res = await api.post("/api/v1/transactions/bulk-delete").send({ ids: [ids[0], ids[1], ids[1]] }).expect(200);
    expect(res.body).toEqual({ data: { deleted: 2 } });
    const left = await api.get("/api/v1/transactions").expect(200);
    expect(left.body.data.map((t: { id: string }) => t.id)).toEqual([ids[2]]);
  });

  it("bulk-delete dengan satu id yang tidak ada dibalas 404 dan tidak menghapus apa pun", async () => {
    const res = await api.post("/api/v1/transactions/bulk-delete").send({ ids: [ids[0], "trx_tidak_ada"] }).expect(404);
    expect(res.body.error).toEqual({ code: "NOT_FOUND", message: "Sebagian transaksi tidak ditemukan. Tidak ada yang diubah." });
    expect((await api.get("/api/v1/transactions").expect(200)).body.data).toHaveLength(3);
  });

  it("bulk-update memindahkan akun dan mengganti kategori sekaligus", async () => {
    const tunai = await createAccount(api, "Tunai");
    await api
      .post("/api/v1/transactions/bulk-update")
      .send({ ids: [ids[0], ids[1]], changes: { account_id: tunai, category_id: "cat_expense_belanja" } })
      .expect(200, { data: { updated: 2 } });

    const moved = await api.get("/api/v1/transactions").query({ account_id: tunai }).expect(200);
    expect(moved.body.data.map((t: { category: string; account: string }) => [t.category, t.account])).toEqual([
      ["Belanja", "Tunai"],
      ["Belanja", "Tunai"],
    ]);
  });

  it("bulk-update menolak kategori yang jenisnya tidak cocok dengan salah satu transaksi, tanpa mengubah apa pun", async () => {
    const gaji = await api
      .post("/api/v1/transactions")
      .send({ ...gojek, type: "income", category_id: "cat_income_gaji", note: "Gaji" })
      .expect(201);
    const res = await api
      .post("/api/v1/transactions/bulk-update")
      .send({ ids: [ids[0], gaji.body.data.id], changes: { category_id: "cat_expense_belanja" } })
      .expect(400);
    expect(res.body.error.details.fieldErrors.category_id).toEqual(["Kategori Belanja tidak bisa dipakai untuk pemasukan"]);
    expect((await api.get(`/api/v1/transactions/${ids[0]}`).expect(200)).body.data.category).toBe("Transportasi");
  });

  it("validasi body: ids kosong, lebih dari 100, changes kosong, dan akun milik user lain", async () => {
    const empty = await api.post("/api/v1/transactions/bulk-delete").send({ ids: [] }).expect(400);
    expect(empty.body.error.details.fieldErrors.ids).toEqual(["Pilih minimal satu transaksi"]);
    const tooMany = await api.post("/api/v1/transactions/bulk-delete").send({ ids: Array.from({ length: 101 }, (_, i) => `trx_${i}`) }).expect(400);
    expect(tooMany.body.error.details.fieldErrors.ids).toEqual(["Maksimal 100 transaksi sekali proses"]);
    const noChanges = await api.post("/api/v1/transactions/bulk-update").send({ ids, changes: {} }).expect(400);
    expect(noChanges.body.error.details.fieldErrors.changes).toEqual(["Pilih kategori atau akun yang mau diubah"]);

    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_budi");
    const budiAccount = await createAccount(request.agent(app).set("Authorization", `Bearer ${token}`), "Dompet Budi");
    const foreign = await api.post("/api/v1/transactions/bulk-update").send({ ids, changes: { account_id: budiAccount } }).expect(400);
    expect(foreign.body.error.details.fieldErrors.account_id).toEqual(["Akun tidak ditemukan"]);
  });

  it("transaksi milik user lain tidak bisa ikut dihapus", async () => {
    const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue("usr_budi");
    const budi = request.agent(app).set("Authorization", `Bearer ${token}`);
    await budi.post("/api/v1/transactions/bulk-delete").send({ ids }).expect(404);
    expect((await api.get("/api/v1/transactions").expect(200)).body.data).toHaveLength(3);
  });
});

