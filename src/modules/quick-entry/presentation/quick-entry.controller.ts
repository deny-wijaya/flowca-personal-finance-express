import type { RequestHandler } from "express";
import { authOf } from "../../../shared/http/middlewares/require-auth.ts";
import { parseRequest } from "../../../shared/http/validate.ts";
import type { ParseQuickEntry } from "../application/parse-quick-entry.ts";
import type { ReadReceipt } from "../application/read-receipt.ts";
import { parseQuickEntryBodySchema, readReceiptBodySchema, toQuickEntryResultDto, toReceiptResultDto } from "./quick-entry.schemas.ts";

export type QuickEntryUseCases = {
  parseQuickEntry: ParseQuickEntry;
  readReceipt: ReadReceipt;
};

/** Controller /quick-entries. Router-nya dipasangi requireAuth, jadi `authOf(req).userId` selalu terisi. */
export function createQuickEntryController(useCases: QuickEntryUseCases) {
  const parse: RequestHandler = async (req, res) => {
    const { text } = parseRequest(parseQuickEntryBodySchema, req.body);
    const result = await useCases.parseQuickEntry.execute(authOf(req).userId, text);
    res.json({ data: toQuickEntryResultDto(result) });
  };

  const receipt: RequestHandler = async (req, res) => {
    const body = parseRequest(readReceiptBodySchema, req.body);
    const result = await useCases.readReceipt.execute(authOf(req).userId, { base64: body.image_base64, mediaType: body.media_type });
    res.json({ data: toReceiptResultDto(result) });
  };

  return { parse, receipt };
}

export type QuickEntryController = ReturnType<typeof createQuickEntryController>;
