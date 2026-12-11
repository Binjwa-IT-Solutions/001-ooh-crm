import { Request, Response } from 'express';
import { UnauthorizedError, ForbiddenError } from '../../core/errors/index.js';
import { LeadsService } from './leads.service.js';
import {
  createLeadInputSchema,
  updateLeadInputSchema,
  listLeadsSchema,
  leadQualificationSchema,
  intakeLeadSchema,
  changeStatusSchema,
  contactOutcomeSchema,
  contactRemarkSchema,
  logFollowUpSchema,
  managerApprovalSchema,
  uploadLeadDocumentSchema,
} from './leads.validator.js';

export class LeadsController {
  static async exportCsv(req: Request, res: Response) {
    if (req.ctx?.user.role !== 'admin' && req.ctx?.user.role !== 'manager') {
      throw new ForbiddenError('Only Admin or the General Manager can export leads data');
    }
    const filters = listLeadsSchema.partial().parse(req.query);
    const csvData = await LeadsService.exportLeads(filters, req.ctx!);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="leads_export_${Date.now()}.csv"`);
    res.status(200).send(csvData);
  }

  static async listAgents(_req: Request, res: Response) {
    const agents = await LeadsService.listAgents();
    res.status(200).json({ agents });
  }

  static async listTeamMembers(req: Request, res: Response) {
    const members = await LeadsService.listTeamMembers(req.ctx!);
    res.status(200).json({ members });
  }

  static async getCities(req: Request, res: Response) {
    const cities = await LeadsService.getDistinctCities(req.ctx!);
    res.status(200).json({ data: cities });
  }

  static async getStats(req: Request, res: Response) {
    const stats = await LeadsService.getLeadStats(req.ctx!);
    res.status(200).json(stats);
  }

  static async list(req: Request, res: Response) {
    const filters = listLeadsSchema.parse(req.query);
    const { leads, total } = await LeadsService.listLeads(filters, req.ctx!);

    res.status(200).json({
      data: leads,
      meta: {
        total,
        page: filters.page,
        limit: filters.limit,
      },
    });
  }

  static async get(req: Request, res: Response) {
    const lead = await LeadsService.getLead(req.params.id as string, req.ctx!, { teamRead: true });
    res.status(200).json(lead);
  }

  static async create(req: Request, res: Response) {
    const data = createLeadInputSchema.parse(req.body);
    const lead = await LeadsService.createLead(data, req.ctx!);
    res.status(201).json(lead);
  }

  static async intake(req: Request, res: Response) {
    const MEDIA_OCTUS_JUSTDIAL_CONTRACTS = [
      'PX522.X522.240910141830.I2T5',
      'PX731.X731.240909135920.L8P3',
      'PX731.X731.240910173600.G6J1',
      'PX612.X612.260616154238.Y5C8',
      'PX755.X755.240910174536.S5Q8',
      'PXX22.XX22.250823181454.W5P8',
      'PXX80.XX80.260916190228.S4J9',
    ];

    const rawData = req.body && Object.keys(req.body).length > 0 ? req.body : req.query;
    const isJustDial =
      req.path.includes('justdial') ||
      (req.query.source as string)?.toLowerCase() === 'justdial' ||
      Boolean(rawData.leadid) ||
      Boolean(rawData.parentid);

    const expectedSecret = process.env.WEBHOOK_SECRET || '3KwFNlUUzpHUBXWR8VfaCPFQ6uAPVBq9';
    const providedSecret =
      (req.headers['x-webhook-secret'] as string) ||
      (req.headers['x-api-key'] as string) ||
      (req.query.secret as string) ||
      (req.query.key as string);

    const isAuthorized =
      isJustDial ||
      (providedSecret && providedSecret === expectedSecret) ||
      (rawData.parentid && MEDIA_OCTUS_JUSTDIAL_CONTRACTS.includes(String(rawData.parentid)));

    if (!isAuthorized && expectedSecret && providedSecret !== expectedSecret) {
      throw new UnauthorizedError('Invalid or missing webhook secret token');
    }

    const hasLeadData = Boolean(
      rawData.mobile || rawData.phone || rawData.contactNumber ||
      rawData.name || rawData.leadid || rawData.email || rawData.text || rawData.message
    );

    if (!hasLeadData && req.method === 'GET') {
      if (isJustDial) {
        res.status(200).send('RECEIVED');
      } else {
        res.status(200).json({ status: 'ok', message: 'Webhook endpoint active' });
      }
      return;
    }

    const payload = intakeLeadSchema.parse(rawData);
    const source = (req.query.source as string) || (isJustDial ? 'JustDial' : payload.source) || 'Website';
    const lead = await LeadsService.intakeLead(source, payload);

    if (isJustDial || source.toLowerCase() === 'justdial') {
      res.status(200).send('RECEIVED');
    } else {
      res.status(201).json({ status: 'ok', leadId: lead._id, leadStatus: lead.status });
    }
  }

  static async update(req: Request, res: Response) {
    const data = updateLeadInputSchema.parse(req.body);
    const lead = await LeadsService.updateLead(req.params.id as string, data, req.ctx!);
    res.status(200).json(lead);
  }

  static async changeStatus(req: Request, res: Response) {
    const data = changeStatusSchema.parse(req.body);
    const lead = await LeadsService.changeStatus(req.params.id as string, data, req.ctx!);
    res.status(200).json(lead);
  }

  static async setContactOutcome(req: Request, res: Response) {
    const data = contactOutcomeSchema.parse(req.body);
    const lead = await LeadsService.setContactOutcome(req.params.id as string, data, req.ctx!);
    res.status(200).json(lead);
  }

  static async updateContactRemark(req: Request, res: Response) {
    const { remark } = contactRemarkSchema.parse(req.body);
    const lead = await LeadsService.updateContactRemark(req.params.id as string, remark, req.ctx!);
    res.status(200).json(lead);
  }

  static async claim(req: Request, res: Response) {
    const lead = await LeadsService.claimLead(req.params.id as string, req.ctx!);
    res.status(200).json(lead);
  }

  static async qualify(req: Request, res: Response) {
    const data = leadQualificationSchema.parse(req.body);
    const lead = await LeadsService.qualifyLead(req.params.id as string, data, req.ctx!);
    res.status(200).json(lead);
  }

  static async logCall(req: Request, res: Response) {
    const data = logFollowUpSchema.parse(req.body);
    const lead = await LeadsService.logFollowUpLead(req.params.id as string, data, req.ctx!);
    res.status(200).json(lead);
  }

  static async logFollowUp(req: Request, res: Response) {
    const data = logFollowUpSchema.parse(req.body);
    const lead = await LeadsService.logFollowUpLead(req.params.id as string, data, req.ctx!);
    res.status(200).json(lead);
  }

  static async managerApprove(req: Request, res: Response) {
    const data = managerApprovalSchema.parse(req.body);
    const lead = await LeadsService.managerApproveLead(req.params.id as string, data, req.ctx!);
    res.status(200).json(lead);
  }

  static async getActivity(req: Request, res: Response) {
    const activity = await LeadsService.getActivity(req.params.id as string, req.ctx!);
    res.status(200).json(activity);
  }

  static async uploadDocument(req: Request, res: Response) {
    const data = uploadLeadDocumentSchema.parse(req.body);
    const lead = await LeadsService.uploadDocument(
      req.params.id as string,
      req.file,
      data,
      req.ctx!,
    );
    res.status(201).json(lead);
  }

  static async deleteDocument(req: Request, res: Response) {
    const lead = await LeadsService.deleteDocument(
      req.params.id as string,
      req.params.docId as string,
      req.ctx!,
    );
    res.status(200).json(lead);
  }
}

