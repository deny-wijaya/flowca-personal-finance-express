import { createApp } from "./app.ts";
import { loadEnv } from "./config/env.ts";
import { createContainer } from "./di/container.ts";
import { createLogger } from "./shared/logger/logger.ts";

/** Entry point: baca env, rakit dependency, lalu jalankan server HTTP. */
const env = loadEnv();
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
  corsOrigins: env.CORS_ORIGINS,
});

const server = app.listen(env.PORT, (error) => {
  if (error) {
    logger.fatal({ err: error }, "Server gagal start");
    process.exit(1);
  }
  logger.info(`API siap di http://localhost:${env.PORT}${env.API_PREFIX}`);
});

/**
 * Graceful shutdown: saat proses diminta berhenti (Ctrl+C atau deploy baru),
 * server berhenti menerima koneksi baru tetapi menyelesaikan request yang sedang berjalan.
 * Pool database baru ditutup setelah itu, karena request yang sedang berjalan mungkin masih butuh database.
 */
function shutdown(signal: NodeJS.Signals) {
  logger.info(`${signal} diterima, server dimatikan...`);
  server.close(async () => {
    await container.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
