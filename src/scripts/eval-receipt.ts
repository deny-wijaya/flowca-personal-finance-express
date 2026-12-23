import Anthropic from "@anthropic-ai/sdk";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { loadEnv } from "../config/env.ts";
import { buildReceiptResult } from "../modules/quick-entry/application/read-receipt.ts";
import type { ReceiptIntent, ReceiptMediaType } from "../modules/quick-entry/domain/receipt.ts";
import { ClaudeReceiptInterpreter } from "../modules/quick-entry/infrastructure/claude-receipt-interpreter.ts";
import { EVAL_CONTEXT } from "./quick-entry-eval-cases.ts";

/**
 * Eval baca foto nota: mengirim semua foto di eval-data/receipts/ ke Claude lalu menghitung yang benar.
 *
 *   npm run eval:receipt     # butuh ANTHROPIC_API_KEY, sekitar Rp8 per foto
 *
 * Setiap foto butuh file jawaban dengan nama yang sama, misalnya indomaret-1.jpg dan indomaret-1.json:
 *
 *   { "intent": "receipt", "total": 87500, "category_id": "cat_expense_belanja", "account_id": "acc_bca", "receipt_date": "2026-12-14" }
 *
 * receipt_date diisi null kalau nota tidak punya tanggal. Hanya field yang ditulis di file jawaban yang dinilai. Akun yang tersedia sama dengan eval Catat cepat:
 * acc_tunai (cash), acc_bca (bank), dan acc_gopay (ewallet). Untuk foto bukan nota, cukup { "intent": "not_receipt" }.
 * Folder eval-data/ ada di .gitignore, karena nota bisa memuat data pribadi.
 */
const RECEIPT_DIR = "eval-data/receipts";
// Harga Claude Haiku 5.5 per 1 juta token (input, output), dalam dolar.
const PRICE_PER_MTOK = { input: 0.1, output: 0.5 };
// Batas gambar base64 di Claude API. Foto yang lebih besar diperkecil dulu, misalnya: sips -Z 1600 foto.jpg
const MAX_API_IMAGE_BYTES = 5 * 1024 * 1024;
const MEDIA_TYPES: Record<string, ReceiptMediaType> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

type Expected = { intent: ReceiptIntent; total?: number; category_id?: string; account_id?: string; receipt_date?: string | null };

const env = loadEnv();
if (!env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY kosong. Isi di .env dulu.");
  process.exit(1);
}

const files = (await readdir(RECEIPT_DIR).catch(() => [] as string[])).filter((name) => path.extname(name).toLowerCase() in MEDIA_TYPES).sort();
if (files.length === 0) {
  console.error(`Belum ada foto di ${RECEIPT_DIR}/. Taruh foto nota (.jpg, .png, .webp) beserta file jawaban .json di sana.`);
  process.exit(1);
}

const usage = { input: 0, output: 0 };
const interpreter = new ClaudeReceiptInterpreter({
  client: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 60_000 }),
  model: env.QUICK_ENTRY_MODEL,
  onUsage: (u) => {
    usage.input += u.input_tokens;
    usage.output += u.output_tokens;
  },
});

/** Mengembalikan daftar kesalahan (kosong berarti benar) dan ringkasan yang dibaca Claude. */
async function grade(file: string): Promise<{ errors: string[]; detail?: string }> {
  const fullPath = path.join(RECEIPT_DIR, file);
  const jsonPath = fullPath.replace(/\.[^.]+$/, ".json");
  const expected = JSON.parse(await readFile(jsonPath, "utf8").catch(() => "null")) as Expected | null;
  if (!expected) return { errors: [`file jawaban ${path.basename(jsonPath)} tidak ada`] };
  if ((await stat(fullPath)).size > MAX_API_IMAGE_BYTES) return { errors: [`foto lebih dari 5 MB, perkecil dulu: sips -Z 1600 "${fullPath}"`] };

  const base64 = (await readFile(fullPath)).toString("base64");
  const scan = await interpreter.read({ base64, mediaType: MEDIA_TYPES[path.extname(file).toLowerCase()]! }, EVAL_CONTEXT);
  // Dinilai setelah validasi backend, sama seperti yang diterima frontend.
  const result = buildReceiptResult(scan, EVAL_CONTEXT, new Date());

  const errors: string[] = [];
  if (result.intent !== expected.intent) errors.push(`intent ${result.intent}, seharusnya ${expected.intent}`);
  const got = { total: result.draft?.amount, category_id: result.draft?.categoryId, account_id: result.draft?.accountId, receipt_date: result.receiptDate };
  for (const field of ["total", "category_id", "account_id", "receipt_date"] as const) {
    if (expected[field] !== undefined && got[field] !== expected[field]) errors.push(`${field} ${got[field]}, seharusnya ${expected[field]}`);
  }
  return { errors, detail: `${scan.merchant ?? "(toko tidak terbaca)"} · total ${scan.total ?? "-"} · ${result.note ?? "-"}` };
}

// Beberapa foto dikirim bersamaan supaya cepat, tapi dibatasi supaya tidak kena rate limit. Urutan cetak tetap.
const CONCURRENCY = 5;
const results: { errors: string[]; detail?: string }[] = [];
for (let start = 0; start < files.length; start += CONCURRENCY) {
  const batch = files.slice(start, start + CONCURRENCY).map((file) =>
    grade(file).catch((error: unknown) => ({ errors: [`error: ${error instanceof Error ? error.message : String(error)}`] })),
  );
  results.push(...(await Promise.all(batch)));
}

let passed = 0;
for (const [index, file] of files.entries()) {
  const { errors, detail } = results[index]!;
  if (errors.length === 0) passed += 1;
  console.log(`${errors.length === 0 ? "BENAR" : "SALAH"}  ${file}${detail ? `\n       ${detail}` : ""}${errors.length ? `\n       ${errors.join("; ")}` : ""}`);
}

const dollars = (usage.input * PRICE_PER_MTOK.input + usage.output * PRICE_PER_MTOK.output) / 1_000_000;
console.log(`\n${env.QUICK_ENTRY_MODEL}: ${passed}/${files.length} foto benar`);
console.log(`Token: ${usage.input} input, ${usage.output} output, sekitar $${dollars.toFixed(4)} ($${(dollars / files.length).toFixed(5)} per foto)`);
