import type { RequestHandler } from "express";
import { authOf } from "../../../shared/http/middlewares/require-auth.ts";
import { parseRequest } from "../../../shared/http/validate.ts";
import type { ParseQuickEntry } from "../application/parse-quick-entry.ts";
import { parseQuickEntryBodySchema, toQuickEntryResultDto } from "./quick-entry.schemas.ts";

export type QuickEntryUseCases = {
  parseQuickEntry: ParseQuickEntry;
};

/** Controller /quick-entries. Router-nya dipasangi requireAuth, jadi `authOf(req).userId` selalu terisi. */
export function createQuickEntryController(useCases: QuickEntryUseCases) {
  const parse: RequestHandler = async (req, res) => {
    const { text } = parseRequest(parseQuickEntryBodySchema, req.body);
    const result = await useCases.parseQuickEntry.execute(authOf(req).userId, text);
    res.json({ data: toQuickEntryResultDto(result) });
  };

  return { parse };
}

export type QuickEntryController = ReturnType<typeof createQuickEntryController>;
