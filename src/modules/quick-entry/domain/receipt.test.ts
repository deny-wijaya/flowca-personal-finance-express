import { describe, expect, it } from "vitest";
import { base64ByteLength } from "./receipt.ts";

describe("base64ByteLength", () => {
  it("menghitung ukuran asli tanpa men-decode gambar", () => {
    for (const text of ["", "a", "ab", "abc", "foto nota indomaret"]) {
      const base64 = Buffer.from(text).toString("base64");
      expect(base64ByteLength(base64)).toBe(Buffer.byteLength(text));
    }
  });
});
