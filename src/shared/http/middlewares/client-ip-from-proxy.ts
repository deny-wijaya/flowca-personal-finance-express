import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { RequestHandler } from "express";

/**
 * Mengganti `req.ip` dengan IP user yang dikirim server Next, untuk deploy di Vercel.
 *
 * Di lokal, IP user dibaca dari X-Forwarded-For lewat pengaturan "trust proxy" (lihat app.ts).
 * Di Vercel cara itu tidak bisa dipakai: Vercel menimpa X-Forwarded-For dengan IP server Next,
 * dan IP server Next berubah-ubah sehingga tidak bisa dimasukkan ke TRUST_PROXY. Tanpa middleware ini,
 * semua user terlihat datang dari IP yang sama, dan 5 login gagal dari satu orang mengunci login semua orang.
 *
 * Next mengirim dua header:
 * - X-Client-Ip: IP browser user.
 * - X-Proxy-Secret: rahasia bersama (env PROXY_SECRET), bukti bahwa request benar-benar dari server Next.
 *
 * X-Client-Ip hanya dipakai kalau X-Proxy-Secret cocok dan isinya alamat IP yang valid. Selain itu
 * `req.ip` tidak diubah, jadi orang yang memanggil API langsung tidak bisa memalsukan IP-nya.
 * Kalau `secret` kosong (lokal), middleware ini tidak melakukan apa-apa.
 */
export function createClientIpFromProxy(secret: string | undefined): RequestHandler {
  if (!secret) return (_req, _res, next) => next();
  const expected = digest(secret);

  return (req, _res, next) => {
    const sentSecret = req.get("x-proxy-secret");
    const clientIp = req.get("x-client-ip")?.trim();
    // Hash dulu supaya panjangnya selalu sama (syarat timingSafeEqual). timingSafeEqual dipakai supaya
    // lama perbandingan tidak membocorkan berapa karakter awal rahasia yang sudah benar.
    if (sentSecret && clientIp && isIP(clientIp) && timingSafeEqual(digest(sentSecret), expected)) {
      // req.ip di Express adalah getter di prototype. Properti milik objek req sendiri menimpanya,
      // jadi rate limit dan kode lain yang membaca req.ip otomatis mendapat IP user.
      Object.defineProperty(req, "ip", { value: clientIp, configurable: true, enumerable: true });
    }
    next();
  };
}

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}
