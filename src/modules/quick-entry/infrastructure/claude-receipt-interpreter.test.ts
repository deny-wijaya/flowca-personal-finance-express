import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import type { QuickEntryContext } from "../domain/quick-entry.ts";
import { buildReceiptMessage, ClaudeReceiptInterpreter, RECEIPT_SYSTEM_PROMPT, type ReceiptOutput } from "./claude-receipt-interpreter.ts";

const context: QuickEntryContext = {
  categories: [
    { id: "cat_expense_belanja", name: "Belanja", type: "expense" },
    { id: "cat_income_gaji", name: "Gaji", type: "income" },
  ],
  accounts: [{ id: "acc_bca", name: "BCA", kind: "bank" }],
};

const output: ReceiptOutput = {
  intent: "receipt",
  merchant: "Indomaret",
  total: 87_500,
  discount: 5_000,
  tax: 8_671,
  service: null,
  receipt_date: "2026-12-14",
  payment_hint: "QRIS",
  category_id: "cat_expense_belanja",
  account_id: "acc_bca",
  items: Array.from({ length: 25 }, (_, index) => ({ name: `Item ${index + 1}`, amount: 1_000 })),
};

/** Client palsu: tidak memanggil API sungguhan. Yang dicek isi request dan cara membaca jawabannya. */
function fakeClient(response: { stop_reason: string; parsed_output: ReceiptOutput | null }) {
  const requests: Record<string, unknown>[] = [];
  const client = {
    messages: {
      parse: async (request: Record<string, unknown>) => {
        requests.push(request);
        return { ...response, usage: { input_tokens: 3_600, output_tokens: 300 } };
      },
    },
  } as unknown as Anthropic;
  return { client, requests };
}

describe("ClaudeReceiptInterpreter", () => {
  it("mengirim gambar sebelum teks, dan mengubah jawaban ke camelCase dengan maksimal 20 item", async () => {
    const { client, requests } = fakeClient({ stop_reason: "end_turn", parsed_output: output });
    const interpreter = new ClaudeReceiptInterpreter({ client, model: "claude-haiku-5-5" });

    const scan = await interpreter.read({ base64: "/9j/4AAQ", mediaType: "image/jpeg" }, context);

    expect(scan).toMatchObject({ intent: "receipt", merchant: "Indomaret", total: 87_500, discount: 5_000, tax: 8_671, service: null, receiptDate: "2026-12-14", paymentHint: "QRIS", accountId: "acc_bca" });
    expect(scan.items).toHaveLength(20);
    expect(requests[0]).toMatchObject({
      model: "claude-haiku-5-5",
      thinking: { type: "disabled" },
      system: RECEIPT_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "/9j/4AAQ" } },
            { type: "text", text: buildReceiptMessage(context) },
          ],
        },
      ],
    });
  });

  it("hanya mengirim kategori pengeluaran", () => {
    expect(buildReceiptMessage(context)).toContain("cat_expense_belanja");
    expect(buildReceiptMessage(context)).not.toContain("cat_income_gaji");
  });

  it.each([
    ["refusal", { stop_reason: "refusal", parsed_output: null }],
    ["jawaban terpotong", { stop_reason: "max_tokens", parsed_output: null }],
  ])("melempar error kalau %s", async (_label, response) => {
    const { client } = fakeClient(response);
    const interpreter = new ClaudeReceiptInterpreter({ client, model: "claude-haiku-5-5" });
    await expect(interpreter.read({ base64: "AAAA", mediaType: "image/png" }, context)).rejects.toThrow("stop_reason");
  });
});
