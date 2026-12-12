import type { AiUsageLimiter } from "../domain/quick-entry.ts";

/**
 * Kuota AI per user per hari (zona Asia/Jakarta), disimpan di memori proses.
 * Hitungan hilang saat server restart dan tidak dibagi antar instance. Untuk satu instance itu cukup:
 * paling buruk user mendapat kuota baru setelah restart. Kalau nanti ada beberapa instance, pindahkan ke Redis.
 */
export class InMemoryAiUsageLimiter implements AiUsageLimiter {
  readonly #limitPerDay: number;
  readonly #usage = new Map<string, { day: string; count: number }>();

  constructor(limitPerDay: number) {
    this.#limitPerDay = limitPerDay;
  }

  async tryConsume(userId: string, now: Date): Promise<boolean> {
    // "en-CA" menghasilkan format YYYY-MM-DD, jadi bisa dibandingkan sebagai teks.
    const day = now.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
    const current = this.#usage.get(userId);
    const count = current?.day === day ? current.count : 0;
    if (count >= this.#limitPerDay) return false;
    this.#usage.set(userId, { day, count: count + 1 });
    return true;
  }
}
