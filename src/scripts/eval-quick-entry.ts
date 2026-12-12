import Anthropic from "@anthropic-ai/sdk";
import { loadEnv } from "../config/env.ts";
import { sanitizeDraft } from "../modules/quick-entry/application/parse-quick-entry.ts";
import type { QuickEntryInterpreter } from "../modules/quick-entry/domain/quick-entry.ts";
import { ClaudeQuickEntryInterpreter } from "../modules/quick-entry/infrastructure/claude-quick-entry-interpreter.ts";
import { RuleBasedQuickEntryInterpreter } from "../modules/quick-entry/infrastructure/rule-based-quick-entry-interpreter.ts";
import { EVAL_CASES, EVAL_CONTEXT, type EvalCase } from "./quick-entry-eval-cases.ts";

/**
 * Eval Catat cepat: mengirim semua kalimat di quick-entry-eval-cases.ts lalu menghitung yang benar.
 *
 *   npm run eval:quick-entry           # Claude (butuh ANTHROPIC_API_KEY, sekitar Rp150 per jalan)
 *   npm run eval:quick-entry -- --rule # parser regex saja, gratis, sebagai pembanding
 *
 * Sengaja tidak ikut `npm test`, supaya test otomatis tidak memakai saldo API.
 */
// Harga Claude Haiku 5.5 per 1 juta token (input, output), dalam dolar.
const PRICE_PER_MTOK = { input: 0.1, output: 0.5 };

const useRule = process.argv.includes("--rule");
const env = loadEnv();
const usage = { input: 0, output: 0 };

function createInterpreter(): QuickEntryInterpreter {
  if (useRule) return new RuleBasedQuickEntryInterpreter();
  if (!env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY kosong. Isi di .env, atau jalankan dengan --rule untuk parser regex.");
    process.exit(1);
  }
  return new ClaudeQuickEntryInterpreter({
    client: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }),
    model: env.QUICK_ENTRY_MODEL,
    onUsage: (u) => {
      usage.input += u.input_tokens;
      usage.output += u.output_tokens;
    },
  });
}

/** Mengembalikan daftar kesalahan. Kosong berarti benar. Draf dibandingkan berurutan. */
async function grade(interpreter: QuickEntryInterpreter, testCase: EvalCase): Promise<string[]> {
  const result = await interpreter.interpret(testCase.text, EVAL_CONTEXT);
  const drafts = result.drafts.map((draft) => sanitizeDraft(draft, EVAL_CONTEXT)).filter((draft) => draft !== undefined);
  const errors: string[] = [];
  if (result.intent !== testCase.intent) errors.push(`intent ${result.intent}, seharusnya ${testCase.intent}`);
  const expected = testCase.drafts ?? [];
  if (testCase.intent === "transaction" && drafts.length !== expected.length) {
    errors.push(`${drafts.length} draf, seharusnya ${expected.length}`);
  }
  expected.forEach((want, index) => {
    const got = drafts[index];
    if (!got) return;
    for (const field of ["type", "amount", "categoryId", "accountId", "day"] as const) {
      if (got[field] !== want[field]) errors.push(`draf ${index + 1} ${field} ${got[field]}, seharusnya ${want[field]}`);
    }
  });
  return errors;
}

const interpreter = createInterpreter();
let passed = 0;
for (const testCase of EVAL_CASES) {
  let errors: string[];
  try {
    errors = await grade(interpreter, testCase);
  } catch (error) {
    errors = [`error: ${error instanceof Error ? error.message : String(error)}`];
  }
  if (errors.length === 0) passed += 1;
  console.log(`${errors.length === 0 ? "BENAR" : "SALAH"}  ${testCase.text}${errors.length ? `\n       ${errors.join("; ")}` : ""}`);
}

console.log(`\n${useRule ? "Regex" : env.QUICK_ENTRY_MODEL}: ${passed}/${EVAL_CASES.length} benar`);
if (!useRule) {
  const dollars = (usage.input * PRICE_PER_MTOK.input + usage.output * PRICE_PER_MTOK.output) / 1_000_000;
  console.log(`Token: ${usage.input} input, ${usage.output} output, sekitar $${dollars.toFixed(4)}`);
}
