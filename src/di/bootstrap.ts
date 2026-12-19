import { createApp } from "../app.ts";
import type { Env } from "../config/env.ts";
import { createLogger } from "../shared/logger/logger.ts";
import { createContainer } from "./container.ts";

/**
 * Merakit logger, container, dan aplikasi Express dari env, tanpa menjalankan `listen()`.
 * Dipakai oleh dua entry point:
 * - `src/main.ts` di lokal, yang lalu membuka port dan menangani graceful shutdown.
 * - `api/index.js` di Vercel, yang menyerahkan aplikasi ke Vercel sebagai function. Di sana Vercel
 *   yang menerima request, jadi tidak ada `listen()` dan tidak ada graceful shutdown.
 */
export function bootstrap(env: Env) {
  const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === "development" });
  const container = createContainer({
    // Koneksi ke Postgres yang putus dicatat sebagai warning; Express tetap hidup dan membalas 500 sampai Postgres kembali.
    onDatabaseError: (error) => logger.warn({ err: error }, "Koneksi database terputus"),
    databaseUrl: env.DATABASE_URL,
    jwtSecret: env.JWT_SECRET,
    jwtExpiresIn: env.JWT_EXPIRES_IN,
    appUrl: env.APP_URL,
    smtpUrl: env.SMTP_URL,
    mailFrom: env.MAIL_FROM,
    onMailError: (error) => logger.error({ err: error }, "Email gagal dikirim"),
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
    onGoogleError: (error) => logger.error({ err: error }, "Masuk dengan Google gagal"),
    anthropicApiKey: env.ANTHROPIC_API_KEY,
    quickEntryModel: env.QUICK_ENTRY_MODEL,
    quickEntryDailyLimit: env.QUICK_ENTRY_DAILY_LIMIT,
    receiptDailyLimit: env.RECEIPT_DAILY_LIMIT,
    // User tetap dilayani regex, tapi error Claude (saldo habis, key salah, timeout) harus terlihat di log.
    onAiError: (error) => logger.warn({ err: error }, "Claude gagal, Catat cepat memakai regex"),
  });
  const app = createApp({
    container,
    logger,
    apiPrefix: env.API_PREFIX,
    trustProxy: env.TRUST_PROXY,
    proxySecret: env.PROXY_SECRET,
    corsOrigins: env.CORS_ORIGINS,
  });
  return { app, container, logger };
}
