import type { Request, Response } from "express";

import { UnauthorizedError, ValidationError } from "../../../core/errors/index.js";
import { DOCUMENT_TYPES } from "../../vendors/vendor.validator.js";
import { clientService } from "../services/client.service.js";
import { createClientSchema } from "../validators/client.validator.js";

/** Finance "parties" (clients) — created from the Create Sales Invoice form. */
export const clientController = {
  async list(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const data = await clientService.list(search);
    res.json({ success: true, data });
  },

  async options(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const search = typeof req.query.search === "string" ? req.query.search.slice(0, 100) : undefined;
    const data = await clientService.pickerOptions(search);
    res.json({ success: true, data });
  },

  async create(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const input = createClientSchema.parse(req.body);
    const data = await clientService.create(input, req.ctx);
    res.status(201).json({ success: true, message: "Party created successfully", data });
  },

  async addDocuments(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw new ValidationError("Choose at least one file to upload");

    // One type per file, in the same order ("types" repeated, or a single value for all).
    const rawTypes = req.body.types ?? req.body.type;
    const types: unknown[] = Array.isArray(rawTypes) ? rawTypes : [rawTypes];
    const data = await clientService.addDocuments(
      String(req.params.id),
      files.map((file, i) => {
        const type = types[i] ?? types[0];
        return {
          file,
          type: (DOCUMENT_TYPES as readonly unknown[]).includes(type) ? String(type) : "Other",
        };
      }),
    );
    res.json({ success: true, data });
  },
};
