import { Router } from "express";
import type { QuickEntryController } from "./quick-entry.controller.ts";

/** Endpoint Catat cepat. Router ini dipasang di `${API_PREFIX}/quick-entries` oleh app.ts. */
export function createQuickEntryRouter(controller: QuickEntryController): Router {
  const router = Router();
  // POST, bukan GET: kalimat user dikirim di body supaya tidak tercatat di log URL.
  router.post("/parse", controller.parse);
  return router;
}
