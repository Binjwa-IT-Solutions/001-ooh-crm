import { Types } from 'mongoose';

import { AuthUser } from '../../core/auth/auth-model.js';
import type { RequestContext } from '../../core/context.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors/index.js';
import { isAdminLike } from '../../core/rbac/permissions.js';
import { CandidateModel } from '../candidates/candidates.model.js';
import { HrAtrEntry, type IHrAtrEntry } from './hr-atr.model.js';
import type { CreateHrAtrInput, ListHrAtrQuery, UpdateHrAtrInput } from './hr-atr.validator.js';

/**
 * HR ATR.
 *   HR            → writes and sees their own
 *   Admin / GM    → see everyone's (filter by person), read only
 * Interviews conducted are counted from the Interviews page, by the interviewer.
 */

export interface HrAtrEntryDto {
  id: string;
  date: string;
  category: string;
  title: string;
  details: string;
  callsMade: number;
  createdAt: string;
}

export interface HrAtrInterview {
  candidateId: string;
  candidateName: string;
  position: string;
  round: string;
  status: string;
  at: string;
}

export interface HrAtrDay {
  date: string;
  userId: string;
  userName: string;
  callsMade: number;
  interviewsConducted: number;
  interviews: HrAtrInterview[];
  entries: HrAtrEntryDto[];
}

/** 'YYYY-MM-DD' of a moment in India time (the process time zone is pinned to IST). */
export function istDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const startOf = (ymd: string) => new Date(`${ymd}T00:00:00`);
const endOf = (ymd: string) => new Date(`${ymd}T23:59:59.999`);

export const entryDto = (e: IHrAtrEntry): HrAtrEntryDto => ({
  id: String(e._id),
  date: e.date,
  category: e.category,
  title: e.title,
  details: e.details || '',
  callsMade: e.callsMade || 0,
  createdAt: e.createdAt.toISOString(),
});

interface InterviewSlot {
  userId: string;
  date: string;
  item: HrAtrInterview;
}

/** Joins entries and interviews into one row per person per day, newest day first. */
export function buildDays(
  entries: IHrAtrEntry[],
  interviews: InterviewSlot[],
  nameOf: (userId: string) => string,
): HrAtrDay[] {
  const days = new Map<string, HrAtrDay>();
  const dayOf = (userId: string, date: string) => {
    const key = `${date}|${userId}`;
    let d = days.get(key);
    if (!d) {
      d = { date, userId, userName: nameOf(userId), callsMade: 0, interviewsConducted: 0, interviews: [], entries: [] };
      days.set(key, d);
    }
    return d;
  };
  for (const e of entries) {
    const d = dayOf(String(e.userId), e.date);
    d.entries.push(entryDto(e));
    d.callsMade += e.callsMade || 0;
  }
  for (const i of interviews) {
    const d = dayOf(i.userId, i.date);
    d.interviews.push(i.item);
    d.interviewsConducted += 1;
  }
  for (const d of days.values()) d.entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date) || a.userName.localeCompare(b.userName));
}

/** Interviews taken by these people in the range (only ones already held, not future ones). */
async function interviewsIn(from: string, to: string, userIds: string[] | null): Promise<InterviewSlot[]> {
  const range = { $gte: startOf(from), $lte: endOf(to) };
  const candidates = await CandidateModel.find({
    deletedAt: null,
    $or: [{ interviewDate: range }, { 'interviewRounds.interviewDate': range }],
  })
    .select('name position interviewDate interviewedBy status interviewRounds')
    .lean();

  const now = new Date();
  const out: InterviewSlot[] = [];
  const want = userIds ? new Set(userIds) : null;
  for (const c of candidates as any[]) {
    // Every candidate has an initial round; an older one may only have the top-level fields.
    const rounds: Array<{ at: Date; by: unknown; name: string; status: string }> = c.interviewRounds?.length
      ? c.interviewRounds.map((r: any) => ({
          at: r.interviewDate,
          by: r.interviewedBy,
          name: r.roundName || `Round ${r.roundNumber ?? 1}`,
          status: r.status || c.status,
        }))
      : [{ at: c.interviewDate, by: c.interviewedBy, name: 'Round 1', status: c.status }];
    for (const r of rounds) {
      if (!r.at || !r.by) continue;
      const at = new Date(r.at);
      if (at > now || at < range.$gte || at > range.$lte) continue;
      const userId = String(r.by);
      if (want && !want.has(userId)) continue;
      out.push({
        userId,
        date: istDay(at),
        item: {
          candidateId: String(c._id),
          candidateName: c.name,
          position: c.position,
          round: r.name,
          status: r.status,
          at: at.toISOString(),
        },
      });
    }
  }
  return out;
}

export const hrAtrService = {
  /** Own entries for HR; everyone's (or one person's) for Admin / GM. */
  async list(query: ListHrAtrQuery, ctx: RequestContext) {
    const today = istDay(new Date());
    const to = query.to || today;
    const from = query.from || to.slice(0, 8) + '01';
    if (from > to) throw new ValidationError('Pick a From date on or before the To date');

    const all = isAdminLike(ctx.user.role);
    let userIds: string[] | null = all ? null : [ctx.user.id];
    if (all && query.userId && Types.ObjectId.isValid(query.userId)) userIds = [query.userId];

    const filter: Record<string, unknown> = { deletedAt: null, date: { $gte: from, $lte: to } };
    if (userIds) filter.userId = { $in: userIds.map((id) => new Types.ObjectId(id)) };
    const [entries, interviews] = await Promise.all([
      HrAtrEntry.find(filter).sort({ date: -1, createdAt: 1 }),
      interviewsIn(from, to, userIds),
    ]);

    const ids = [...new Set([...entries.map((e) => String(e.userId)), ...interviews.map((i) => i.userId)])];
    const users = ids.length
      ? await AuthUser.find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }).select('name').lean()
      : [];
    const names = new Map(users.map((u: any) => [String(u._id), u.name as string]));

    const days = buildDays(entries, interviews, (id) => names.get(id) || 'Unknown');
    return {
      range: { from, to },
      days,
      totals: {
        callsMade: days.reduce((s, d) => s + d.callsMade, 0),
        interviewsConducted: days.reduce((s, d) => s + d.interviewsConducted, 0),
        entries: entries.length,
        daysWorked: new Set(days.map((d) => d.date)).size,
      },
    };
  },

  /** Admin / GM: HR people to pick in the filter. */
  async people(ctx: RequestContext) {
    if (!isAdminLike(ctx.user.role)) return [];
    const ids = await HrAtrEntry.distinct('userId', { deletedAt: null });
    const hr = await AuthUser.find({
      $or: [{ role: 'hr' }, { _id: { $in: ids } }],
      status: 'Active',
      deletedAt: null,
    })
      .select('name')
      .sort({ name: 1 })
      .lean();
    return hr.map((u: any) => ({ id: String(u._id), name: u.name as string }));
  },

  async create(input: CreateHrAtrInput, ctx: RequestContext): Promise<HrAtrEntryDto> {
    if (input.date > istDay(new Date())) throw new ValidationError("You can't add work for a future date");
    const userId = new Types.ObjectId(ctx.user.id);
    const doc = await HrAtrEntry.create({ ...input, userId, createdBy: userId, updatedBy: userId });
    return entryDto(doc);
  },

  async update(id: string, input: UpdateHrAtrInput, ctx: RequestContext): Promise<HrAtrEntryDto> {
    const doc = await findOwn(id, ctx);
    if (input.date && input.date > istDay(new Date())) throw new ValidationError("You can't add work for a future date");
    doc.set({ ...input, updatedBy: new Types.ObjectId(ctx.user.id) });
    await doc.save();
    return entryDto(doc);
  },

  async remove(id: string, ctx: RequestContext): Promise<void> {
    const doc = await findOwn(id, ctx);
    doc.deletedAt = new Date();
    doc.updatedBy = new Types.ObjectId(ctx.user.id);
    await doc.save();
  },
};

/** Entries can only be changed by the person who wrote them. */
async function findOwn(id: string, ctx: RequestContext) {
  if (!Types.ObjectId.isValid(id)) throw new NotFoundError('Entry not found');
  const doc = await HrAtrEntry.findOne({ _id: new Types.ObjectId(id), deletedAt: null });
  if (!doc) throw new NotFoundError('Entry not found');
  if (String(doc.userId) !== ctx.user.id) throw new ForbiddenError('You can only change your own entries');
  return doc;
}
