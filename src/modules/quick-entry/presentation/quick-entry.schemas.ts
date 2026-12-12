import { z } from "zod";
import type { QuickDraft, QuickEntryResult } from "../domain/quick-entry.ts";

/** Schema request dan response Catat cepat sesuai API-CONTRACT.md bagian 4.14. */

/** Panjang maksimal (200 karakter) dicek di use case setelah spasi di awal dan akhir dibuang. */
export const parseQuickEntryBodySchema = z.object({
  text: z.string({ message: "Kalimat wajib diisi" }),
});

function toQuickDraftDto(draft: QuickDraft) {
  return {
    name: draft.name,
    type: draft.type,
    amount: draft.amount,
    category_id: draft.categoryId,
    account_id: draft.accountId,
    day: draft.day,
  };
}

export function toQuickEntryResultDto(result: QuickEntryResult) {
  return { intent: result.intent, source: result.source, drafts: result.drafts.map(toQuickDraftDto) };
}

export type QuickEntryResultDto = ReturnType<typeof toQuickEntryResultDto>;
