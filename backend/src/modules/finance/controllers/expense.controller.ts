import type { Request, Response } from 'express';

import { UnauthorizedError } from '../../../core/errors/index.js';
import { createExpenseSchema, expenseService, listExpensesQuerySchema } from '../services/expense.service.js';

/** Payments → Expenses: the company's day-to-day expenses (not vendor payments). */
export class ExpenseController {
  static async create(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const input = createExpenseSchema.parse(req.body);
    const expense = await expenseService.create(input, req.ctx);
    res.status(201).json({ message: 'Expense recorded', expense });
  }

  static async list(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const query = listExpensesQuerySchema.parse(req.query);
    res.status(200).json(await expenseService.list(query));
  }

  static async getById(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    res.status(200).json({ expense: await expenseService.getById(String(req.params.id)) });
  }

  static async update(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const input = createExpenseSchema.parse(req.body);
    const expense = await expenseService.update(String(req.params.id), input, req.ctx);
    res.status(200).json({ message: 'Expense updated', expense });
  }

  /** Attach bill photo(s) / PDF(s); optional, sent after the expense is saved. */
  static async addBillFiles(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const expense = await expenseService.addBillFiles(String(req.params.id), files, req.ctx);
    res.status(200).json({ message: 'Bill attached', expense });
  }

  static async removeBillFile(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const key = String(req.query.key || '');
    const expense = await expenseService.removeBillFile(String(req.params.id), key, req.ctx);
    res.status(200).json({ message: 'Bill removed', expense });
  }

  static async reconcile(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const expense = await expenseService.reconcile(String(req.params.id), req.ctx);
    res.status(200).json({ message: 'Expense reconciled', expense });
  }

  static async remove(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    await expenseService.remove(String(req.params.id), req.ctx);
    res.status(200).json({ success: true, message: 'Expense deleted' });
  }
}
