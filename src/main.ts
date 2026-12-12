import { loadEnv } from "./config/env.ts";
import { bootstrap } from "./di/bootstrap.ts";

/** Entry point lokal: baca env, rakit aplikasi, lalu jalankan server HTTP. Di Vercel entry point-nya api/index.js. */
const env = loadEnv();
const { app, container, logger } = bootstrap(env);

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
