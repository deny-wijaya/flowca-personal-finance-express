import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import type { QuickEntryContext } from "../domain/quick-entry.ts";
import { buildUserMessage, ClaudeQuickEntryInterpreter, QUICK_ENTRY_SYSTEM_PROMPT, type QuickEntryOutput } from "./claude-quick-entry-interpreter.ts";

const context: QuickEntryContext = {
  categories: [{ id: "cat_expense_makanan", name: "Makanan", type: "expense" }],
  accounts: [{ id: "acc_bca", name: "BCA", kind: "bank" }],
};

const output: QuickEntryOutput = {
  intent: "transaction",
  drafts: [{ name: "Kopi susu", type: "expense", amount: 22_000, category_id: "cat_expense_makanan", account_id: "acc_bca", day: "today" }],
};

/**
 * Client palsu: test ini tidak memanggil API sungguhan (tidak memakai saldo).
 * Yang dicek adalah isi request yang kita kirim dan cara kita membaca jawabannya.
 */
function fakeClient(response: { stop_reason: string; parsed_output: QuickEntryOutput | null }) {
  const requests: Record<string, unknown>[] = [];
  const client = {
    messages: {
      parse: async (request: Record<string, unknown>) => {
        requests.push(request);
        return { ...response, usage: { input_tokens: 900, output_tokens: 60 } };
      },
    },
  } as unknown as Anthropic;
  return { client, requests };
}

describe("ClaudeQuickEntryInterpreter", () => {
  it("mengirim system prompt tetap, data user di pesan user, dan mengubah jawaban ke camelCase", async () => {
    const { client, requests } = fakeClient({ stop_reason: "end_turn", parsed_output: output });
    const usages: unknown[] = [];
    const interpreter = new ClaudeQuickEntryInterpreter({ client, model: "claude-haiku-5-5", onUsage: (usage) => usages.push(usage) });

    const result = await interpreter.interpret("kopi susu 22 ribu pakai bca", context);

    expect(result).toEqual({
      intent: "transaction",
      drafts: [{ name: "Kopi susu", type: "expense", amount: 22_000, categoryId: "cat_expense_makanan", accountId: "acc_bca", day: "today" }],
    });
    expect(requests[0]).toMatchObject({
      model: "claude-haiku-5-5",
      max_tokens: 1024,
      thinking: { type: "disabled" },
      system: QUICK_ENTRY_SYSTEM_PROMPT,
      messages: [{ role: "user", content: buildUserMessage("kopi susu 22 ribu pakai bca", context) }],
    });
    expect(usages).toHaveLength(1);
  });

  it.each([
    ["refusal", { stop_reason: "refusal", parsed_output: null }],
    ["jawaban terpotong", { stop_reason: "max_tokens", parsed_output: null }],
  ])("melempar error kalau %s, supaya use case memakai regex", async (_label, response) => {
    const { client } = fakeClient(response);
    const interpreter = new ClaudeQuickEntryInterpreter({ client, model: "claude-haiku-5-5" });
    await expect(interpreter.interpret("kopi 22rb", context)).rejects.toThrow(/stop_reason/);
  });
});

describe("buildUserMessage", () => {
  it("menulis daftar kategori dan akun, lalu kalimat di dalam tag", () => {
    expect(buildUserMessage("kopi 22rb", context)).toBe(
      "Kategori (id | type | nama):\ncat_expense_makanan | expense | Makanan\n\nAkun (id | jenis | nama):\nacc_bca | bank | BCA\n\n<kalimat>kopi 22rb</kalimat>",
    );
  });
});
