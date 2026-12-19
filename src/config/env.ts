import { z } from "zod";

/**
 * Satu-satunya file yang membaca `process.env`.
 * Env divalidasi saat server start, jadi salah konfigurasi langsung ketahuan
 * sebelum server menerima request pertama.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  API_PREFIX: z.string().startsWith("/").default("/api/v1"),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3200")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  // Wajib, tanpa default: server harus berhenti kalau lupa diisi, bukan diam-diam memakai database lain.
  // Supabase memberi connection string berawalan postgresql://, Docker lokal memakai postgres://. Keduanya sama.
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "DATABASE_URL harus diawali postgres:// atau postgresql://"),
  // Kunci tanda tangan JWT. Siapa pun yang tahu nilai ini bisa membuat token palsu, jadi wajib panjang dan rahasia.
  JWT_SECRET: z.string().min(32, "JWT_SECRET minimal 32 karakter. Buat dengan: openssl rand -base64 48"),
  // Masa berlaku access token dalam detik. Bawaannya 1 hari.
  JWT_EXPIRES_IN: z.coerce.number().int().positive().default(86_400),
  // Alamat yang boleh mengirim header X-Forwarded-For (IP asli user dari server Next).
  // "loopback" = hanya dari mesin yang sama (127.0.0.1 / ::1). Lihat pengaturan "trust proxy" Express.
  TRUST_PROXY: z.string().min(1).default("loopback"),
  // Rahasia bersama dengan server Next, untuk deploy di Vercel. Di Vercel, header X-Forwarded-For selalu
  // ditimpa dengan IP server Next, jadi Next mengirim IP user di header X-Client-Ip bersama header
  // X-Proxy-Secret berisi nilai ini. Kosongkan di lokal: IP user tetap dibaca dari X-Forwarded-For.
  PROXY_SECRET: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined)
    .refine((value) => value === undefined || value.length >= 32, "PROXY_SECRET minimal 32 karakter. Buat dengan: openssl rand -base64 48"),
  // Alamat frontend. Dipakai untuk link "buat password baru" di email reset password.
  APP_URL: z.url("APP_URL harus berupa URL, contoh: http://localhost:3200").default("http://localhost:3200"),
  // Server SMTP untuk mengirim email. Di lokal: Mailpit dari compose.yaml, inbox-nya di http://localhost:8025.
  SMTP_URL: z.string().regex(/^smtps?:\/\//, "SMTP_URL harus diawali smtp:// atau smtps://").default("smtp://localhost:1025"),
  // Nama dan alamat pengirim email.
  MAIL_FROM: z.string().min(1).default("Flowca <no-reply@flowca.local>"),
  // Kredensial OAuth dari Google Cloud Console. Boleh kosong: tombol Google lalu dibalas 503.
  // Redirect URI yang didaftarkan di sana harus `${APP_URL}/auth/callback`.
  GOOGLE_CLIENT_ID: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  GOOGLE_CLIENT_SECRET: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  // Key Claude API untuk Catat cepat. Boleh kosong: Catat cepat lalu memakai parser regex saja, tanpa biaya.
  // Jangan pernah dikirim ke frontend.
  ANTHROPIC_API_KEY: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  // Model Claude untuk Catat cepat (PLAN-QUICK-ENTRY-AI.md).
  QUICK_ENTRY_MODEL: z.string().min(1).default("claude-haiku-5-5"),
  // Batas panggilan Claude per user per hari. Setelah habis, Catat cepat memakai regex sampai besok.
  QUICK_ENTRY_DAILY_LIMIT: z.coerce.number().int().positive().default(100),
  // Batas foto nota yang dibaca Claude per user per hari (PLAN-RECEIPT-AI.md). Setelah habis, endpoint membalas 503.
  RECEIPT_DAILY_LIMIT: z.coerce.number().int().positive().default(20),
}).refine((env) => Boolean(env.GOOGLE_CLIENT_ID) === Boolean(env.GOOGLE_CLIENT_SECRET), {
  path: ["GOOGLE_CLIENT_SECRET"],
  message: "GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET harus diisi berdua atau dikosongkan berdua",
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    console.error("Env tidak valid:", z.flattenError(parsed.error).fieldErrors);
    throw new Error("Konfigurasi env tidak valid. Cek file .env (lihat .env.example).");
  }
  return parsed.data;
}
