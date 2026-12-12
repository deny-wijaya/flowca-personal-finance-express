import { describe, expect, it } from "vitest";
import { InMemoryAiUsageLimiter } from "./in-memory-ai-usage-limiter.ts";

describe("InMemoryAiUsageLimiter", () => {
  it("menolak setelah kuota harian habis, lalu reset di hari berikutnya (WIB)", async () => {
    const limiter = new InMemoryAiUsageLimiter(2);
    const pagi = new Date("2026-12-14T08:00:00+07:00");
    expect(await limiter.tryConsume("usr_rani", pagi)).toBe(true);
    expect(await limiter.tryConsume("usr_rani", pagi)).toBe(true);
    expect(await limiter.tryConsume("usr_rani", pagi)).toBe(false);
    // 23.59 WIB masih hari yang sama, 00.01 WIB sudah hari baru (walaupun di UTC masih 14 Des).
    expect(await limiter.tryConsume("usr_rani", new Date("2026-12-14T23:59:00+07:00"))).toBe(false);
    expect(await limiter.tryConsume("usr_rani", new Date("2026-12-15T00:01:00+07:00"))).toBe(true);
  });

  it("menghitung kuota per user secara terpisah", async () => {
    const limiter = new InMemoryAiUsageLimiter(1);
    const now = new Date("2026-12-14T08:00:00+07:00");
    expect(await limiter.tryConsume("usr_rani", now)).toBe(true);
    expect(await limiter.tryConsume("usr_budi", now)).toBe(true);
    expect(await limiter.tryConsume("usr_rani", now)).toBe(false);
  });
});
