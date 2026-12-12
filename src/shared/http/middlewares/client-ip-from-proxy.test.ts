import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createClientIpFromProxy } from "./client-ip-from-proxy.ts";

const SECRET = "rahasia-bersama-next-dan-express-minimal-32-karakter";

/** App kecil yang membalas req.ip, supaya hasil middleware bisa dicek langsung. */
function appWith(secret: string | undefined) {
  const app = express();
  app.use(createClientIpFromProxy(secret));
  app.get("/ip", (req, res) => {
    res.json({ ip: req.ip });
  });
  return app;
}

describe("createClientIpFromProxy", () => {
  it("memakai X-Client-Ip saat X-Proxy-Secret cocok", async () => {
    const res = await request(appWith(SECRET)).get("/ip").set("X-Proxy-Secret", SECRET).set("X-Client-Ip", "36.71.80.12");
    expect(res.body.ip).toBe("36.71.80.12");
  });

  it("menerima alamat IPv6", async () => {
    const res = await request(appWith(SECRET)).get("/ip").set("X-Proxy-Secret", SECRET).set("X-Client-Ip", "2001:db8::1");
    expect(res.body.ip).toBe("2001:db8::1");
  });

  it("mengabaikan X-Client-Ip saat X-Proxy-Secret salah", async () => {
    const res = await request(appWith(SECRET)).get("/ip").set("X-Proxy-Secret", "tebakan").set("X-Client-Ip", "36.71.80.12");
    expect(res.body.ip).not.toBe("36.71.80.12");
  });

  it("mengabaikan X-Client-Ip tanpa X-Proxy-Secret", async () => {
    const res = await request(appWith(SECRET)).get("/ip").set("X-Client-Ip", "36.71.80.12");
    expect(res.body.ip).not.toBe("36.71.80.12");
  });

  it("mengabaikan X-Client-Ip yang bukan alamat IP", async () => {
    const res = await request(appWith(SECRET)).get("/ip").set("X-Proxy-Secret", SECRET).set("X-Client-Ip", "bukan-ip");
    expect(res.body.ip).not.toBe("bukan-ip");
  });

  it("tidak melakukan apa-apa saat secret kosong (lokal)", async () => {
    const res = await request(appWith(undefined)).get("/ip").set("X-Proxy-Secret", SECRET).set("X-Client-Ip", "36.71.80.12");
    expect(res.body.ip).not.toBe("36.71.80.12");
  });
});
