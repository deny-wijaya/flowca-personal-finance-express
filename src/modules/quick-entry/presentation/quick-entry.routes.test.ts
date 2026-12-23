import { pino } from "pino";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../../app.ts";
import { createContainer } from "../../../di/container.ts";
import { InMemoryMailer } from "../../auth/infrastructure/in-memory-mailer.ts";
import { InMemoryPasswordResetTokenRepository } from "../../auth/infrastructure/in-memory-password-reset-token-repository.ts";
import { InMemoryUserRepository } from "../../auth/infrastructure/in-memory-user-repository.ts";
import { JoseTokenIssuer } from "../../auth/infrastructure/jose-token-issuer.ts";
import { InMemoryAccountRepository } from "../../transaction/infrastructure/in-memory-account-repository.ts";
import { InMemoryBudgetRepository } from "../../transaction/infrastructure/in-memory-budget-repository.ts";
import { InMemoryCategoryRepository } from "../../transaction/infrastructure/in-memory-category-repository.ts";
import { InMemoryTransactionRepository } from "../../transaction/infrastructure/in-memory-transaction-repository.ts";
import type { QuickEntryInterpreter } from "../domain/quick-entry.ts";
import type { ReceiptInterpreter } from "../domain/receipt.ts";

/**
 * Test HTTP POST /api/v1/quick-entries/parse. Claude diganti interpreter palsu, jadi test ini
 * tidak memanggil API sungguhan dan tidak memakai saldo.
 */
const JWT_SECRET = "kunci-rahasia-test-yang-panjangnya-lebih-dari-32-karakter";

function buildApp(quickEntryAi: QuickEntryInterpreter | null, receiptAi: ReceiptInterpreter | null = null) {
  const categoryRepository = new InMemoryCategoryRepository();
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
    clock: { now: () => new Date("2026-12-14T10:00:00+07:00") },
    quickEntryAi,
    receiptAi,
    onAiError: () => {},
  });
  return createApp({ container, logger: pino({ level: "silent" }), apiPrefix: "/api/v1", corsOrigins: [] });
}

async function loginAs(app: ReturnType<typeof buildApp>, userId: string) {
  const { token } = await new JoseTokenIssuer({ secret: JWT_SECRET, expiresIn: 3600 }).issue(userId);
  return request.agent(app).set("Authorization", `Bearer ${token}`);
}

describe("POST /api/v1/quick-entries/parse", () => {
  let api: ReturnType<typeof request.agent>;
  let bcaId: string;

  describe("tanpa AI (ANTHROPIC_API_KEY kosong)", () => {
    beforeEach(async () => {
      const app = buildApp(null);
      api = await loginAs(app, "usr_rani");
      await api.post("/api/v1/accounts").send({ name: "Tunai", kind: "cash", opening_balance: 0 }).expect(201);
      bcaId = (await api.post("/api/v1/accounts").send({ name: "BCA", kind: "bank", opening_balance: 0 }).expect(201)).body.data.id;
    });

    it("membalas draf dalam format snake_case dengan source rule", async () => {
      const res = await api.post("/api/v1/quick-entries/parse").send({ text: "kopi susu 22 ribu pakai bca" }).expect(200);
      expect(res.body).toEqual({
        data: {
          intent: "transaction",
          source: "rule",
          drafts: [{ name: "Kopi susu", type: "expense", amount: 22_000, category_id: "cat_expense_makanan", account_id: bcaId, day: "today" }],
        },
      });
    });

    it("membalas need_amount untuk kalimat tanpa nominal", async () => {
      const res = await api.post("/api/v1/quick-entries/parse").send({ text: "resep rendang gimana?" }).expect(200);
      expect(res.body.data).toEqual({ intent: "need_amount", source: "rule", drafts: [] });
    });

    it.each([
      ["text tidak dikirim", {}],
      ["text kosong", { text: "  " }],
      ["text lebih dari 200 karakter", { text: `kopi 22rb ${"a".repeat(200)}` }],
    ])("menolak %s dengan 400 VALIDATION_ERROR", async (_label, body) => {
      const res = await api.post("/api/v1/quick-entries/parse").send(body).expect(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });
  });

  it("memakai hasil AI kalau AI dipasang", async () => {
    let accountId = "";
    const ai: QuickEntryInterpreter = {
      interpret: async (_text, context) => ({
        intent: "transaction",
        drafts: [{ name: "Makan siang", type: "expense", amount: 21_250, categoryId: "cat_expense_makanan", accountId: (accountId = context.accounts[0]!.id), day: "today" }],
      }),
    };
    api = await loginAs(buildApp(ai), "usr_rani");
    await api.post("/api/v1/accounts").send({ name: "Tunai", kind: "cash", opening_balance: 0 }).expect(201);
    const res = await api.post("/api/v1/quick-entries/parse").send({ text: "makan siang 85 ribu patungan berempat" }).expect(200);
    expect(res.body.data).toEqual({
      intent: "transaction",
      source: "ai",
      drafts: [{ name: "Makan siang", type: "expense", amount: 21_250, category_id: "cat_expense_makanan", account_id: accountId, day: "today" }],
    });
  });

  it("membalas 400 NO_ACCOUNT kalau user belum punya akun", async () => {
    api = await loginAs(buildApp(null), "usr_baru");
    const res = await api.post("/api/v1/quick-entries/parse").send({ text: "kopi 22rb" }).expect(400);
    expect(res.body.error.code).toBe("NO_ACCOUNT");
  });

  it("wajib login", async () => {
    await request(buildApp(null)).post("/api/v1/quick-entries/parse").send({ text: "kopi 22rb" }).expect(401);
  });
});

/** Test HTTP POST /api/v1/quick-entries/receipt dengan interpreter foto nota palsu. */
describe("POST /api/v1/quick-entries/receipt", () => {
  // Isi gambar tidak dibaca interpreter palsu, jadi cukup base64 apa saja.
  const smallImage = { image_base64: Buffer.from("foto nota").toString("base64"), media_type: "image/jpeg" };
  const indomaret: ReceiptInterpreter = {
    read: async (_image, context) => ({
      intent: "receipt",
      merchant: "Indomaret",
      total: 87_500,
      discount: null,
      tax: null,
      service: null,
      receiptDate: null,
      paymentHint: "Tunai",
      categoryId: "cat_expense_belanja",
      accountId: context.accounts[0]!.id,
      items: [],
    }),
  };

  async function setup(receiptAi: ReceiptInterpreter | null) {
    const agent = await loginAs(buildApp(null, receiptAi), "usr_rani");
    const accountId: string = (await agent.post("/api/v1/accounts").send({ name: "Tunai", kind: "cash", opening_balance: 0 }).expect(201)).body.data.id;
    return { agent, accountId };
  }

  it("membalas satu draf pengeluaran dalam format snake_case", async () => {
    const { agent, accountId } = await setup(indomaret);
    const res = await agent.post("/api/v1/quick-entries/receipt").send(smallImage).expect(200);
    expect(res.body).toEqual({
      data: {
        intent: "receipt",
        source: "ai",
        draft: { name: "Belanja di Indomaret", type: "expense", amount: 87_500, category_id: "cat_expense_belanja", account_id: accountId, day: "today" },
        receipt_date: null,
        note: "Dibayar dengan Tunai, jadi aku pilih Tunai.",
      },
    });
  });

  it("menerima body di atas 100 KB untuk route ini, tapi menolak di atas 2 MB", async () => {
    const { agent } = await setup(indomaret);
    const medium = { image_base64: "A".repeat(600_000), media_type: "image/jpeg" };
    await agent.post("/api/v1/quick-entries/receipt").send(medium).expect(200);

    const huge = { image_base64: "A".repeat(2_200_000), media_type: "image/jpeg" };
    const res = await agent.post("/api/v1/quick-entries/receipt").send(huge).expect(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it.each([
    ["foto tidak dikirim", { media_type: "image/jpeg" }],
    ["format foto tidak didukung", { image_base64: "AAAA", media_type: "image/gif" }],
    ["base64 dengan awalan data:", { image_base64: "data:image/jpeg;base64,AAAA", media_type: "image/jpeg" }],
    ["foto lebih dari 1,5 MB", { image_base64: "A".repeat(2_050_000), media_type: "image/jpeg" }],
  ])("menolak %s dengan 400 VALIDATION_ERROR", async (_label, body) => {
    const { agent } = await setup(indomaret);
    const res = await agent.post("/api/v1/quick-entries/receipt").send(body).expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("membalas 503 AI_UNAVAILABLE kalau interpreter foto nota belum dipasang", async () => {
    const { agent } = await setup(null);
    const res = await agent.post("/api/v1/quick-entries/receipt").send(smallImage).expect(503);
    expect(res.body.error.code).toBe("AI_UNAVAILABLE");
  });

  it("wajib login", async () => {
    await request(buildApp(null, indomaret)).post("/api/v1/quick-entries/receipt").send(smallImage).expect(401);
  });
});
