import { describe, expect, it } from "vitest";
import { hasAmountHint } from "./quick-entry.ts";

describe("hasAmountHint", () => {
  it.each([
    ["angka dengan satuan", "kopi 22rb"],
    ["nominal titik ribuan", "bayar kos 1.500.000"],
    ["kata bilangan", "dua puluh ribu buat parkir"],
    ["bahasa gaul", "jajan goceng"],
    ["huruf besar", "Gajian SEJUTA"],
    ["bentuk se- (ribu saja tidak cocok karena \\b)", "parkir seribu"],
  ])("lolos untuk %s: %s", (_label, text) => {
    expect(hasAmountHint(text)).toBe(true);
  });

  it.each([
    ["di luar topik", "resep rendang gimana?"],
    ["transaksi tanpa nominal", "beli bensin tadi"],
    ["kata yang mengandung 'rb' di tengah", "beli pakan kerbau"],
    ["teks kosong", ""],
  ])("ditolak untuk %s: %s", (_label, text) => {
    expect(hasAmountHint(text)).toBe(false);
  });
});
