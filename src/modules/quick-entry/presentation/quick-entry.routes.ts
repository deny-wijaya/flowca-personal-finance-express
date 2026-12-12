import { Router, type RequestHandler } from "express";
import type { QuickEntryController } from "./quick-entry.controller.ts";

/** Endpoint Catat cepat. Router ini dipasang di `${API_PREFIX}/quick-entries` oleh app.ts. */
export function createQuickEntryRouter(controller: QuickEntryController, options: { receiptLimit: RequestHandler }): Router {
  const router = Router();
  // POST, bukan GET: kalimat user dikirim di body supaya tidak tercatat di log URL.
  router.post("/parse", controller.parse);
  // Body JSON route ini boleh sampai 2 MB. Parser-nya dipasang di app.ts sebelum parser global 100 KB.
  router.post("/receipt", options.receiptLimit, controller.receipt);
  return router;
}
