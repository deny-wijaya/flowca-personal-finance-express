import { z } from "zod";
import type { QuickDraft, QuickEntryResult } from "../domain/quick-entry.ts";
import { RECEIPT_MEDIA_TYPES, type ReceiptResult } from "../domain/receipt.ts";

/** Schema request dan response Catat cepat sesuai API-CONTRACT.md bagian 4.14 dan 4.15. */

/** Panjang maksimal (200 karakter) dicek di use case setelah spasi di awal dan akhir dibuang. */
export const parseQuickEntryBodySchema = z.object({
  text: z.string({ message: "Kalimat wajib diisi" }),
});

/** Ukuran maksimal (1,5 MB setelah di-decode) dicek di use case. */
export const readReceiptBodySchema = z.object({
  image_base64: z
    .string({ message: "Foto nota wajib diisi" })
    .min(1, "Foto nota wajib diisi")
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "Foto nota harus berupa base64 tanpa awalan data:"),
  media_type: z.enum(RECEIPT_MEDIA_TYPES, { message: "Format foto harus JPEG, PNG, atau WebP" }),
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

export function toReceiptResultDto(result: ReceiptResult) {
  return {
    intent: result.intent,
    source: result.source,
    draft: result.draft ? toQuickDraftDto(result.draft) : null,
    receipt_date: result.receiptDate,
    note: result.note,
  };
}

export type ReceiptResultDto = ReturnType<typeof toReceiptResultDto>;
