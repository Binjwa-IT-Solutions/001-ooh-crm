import mongoose from "mongoose";

import {
  Site,
  ATRStatus,
  AvailabilityStatus,
  MediaType,
} from "./site.model.js";

import type { ISite } from "./site.model.js";

import {
  DEPARTMENT_MANAGER_ROLES,
  OPS_ROLES,
  SALES_ROLES,
  type Role,
} from "../../core/rbac/permissions.js";
import { employeeService } from "../employees/employees.service.js";
import { countVendorsCreatedByDay } from "../vendors/vendor.service.js";
import { AuthUser } from "../../core/auth/auth-model.js";

import type {
  CreateSiteInput,
  UpdateSiteInput,
  SiteQueryInput,
} from "./site.validator.js";

const EDIT_LIMIT = 48 * 60 * 60 * 1000;

/* ----------------------------------
   WHO SEES WHICH ATR
   - Admin, General Manager (manager), Finance: every ATR
   - Sales / Operations Manager: their own + their direct reports' ATRs
   - Sales / Operations Executive: only their own
   ATRs from before creators were recorded (createdBy null) stay visible to
   everyone who can open the ATR page, as before.
----------------------------------- */

export interface AtrViewer {
  id: string;
  name: string;
  role: string;
}

const SEE_ALL_ATR_ROLES = ["admin", "manager", "finance"];

/** ATRs from before the split can only be edited by those who could edit them before. */
const LEGACY_ATR_EDITOR_ROLES = ["admin", "manager", "ops", "ops_manager"];

/** Login ids whose ATRs this viewer may see; null = everyone's. */
export async function visibleCreatorIds(
  viewer: AtrViewer
): Promise<string[] | null> {
  if (SEE_ALL_ATR_ROLES.includes(viewer.role)) return null;
  if (DEPARTMENT_MANAGER_ROLES.includes(viewer.role as Role)) {
    const reports = await employeeService.getDirectReportUserIds(viewer.id);
    return [viewer.id, ...reports];
  }
  return [viewer.id];
}

/** Mongo clause limiting ATRs to what the viewer may see (empty = no limit). */
async function atrScope(
  viewer: AtrViewer | undefined
): Promise<Record<string, unknown>> {
  if (!viewer) return {};
  const ids = await visibleCreatorIds(viewer);
  if (ids === null) return {};
  return {
    $or: [
      {
        createdBy: {
          $in: ids
            .filter((id) => mongoose.Types.ObjectId.isValid(id))
            .map((id) => new mongoose.Types.ObjectId(id)),
        },
      },
      // Older ATRs with no recorded creator — unchanged, visible as before
      { createdBy: null },
    ],
  };
}

/* ----------------------------------
   TEAM PERFORMANCE — one row per person: Operation ATRs filled + vendors
   created in the chosen range, today's count and when they last filled one.
     Admin / GM / Finance: every Operations Executive / Manager (+ anyone else
                           who filled some), optionally one manager's team
     Operations Manager:   themselves + direct reports
     anyone else:          themselves only
   People with nothing in the period are listed too.
----------------------------------- */

export interface AtrTeamRow {
  userId: string;
  name: string;
  role: string;
  managerUserId: string | null;
  managerName: string | null;
  atrs: number;
  vendors: number;
  todayAtrs: number;
  todayVendors: number;
  lastAtrAt: Date | null;
}

const ymdOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const isYmd = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function getAtrTeam(
  viewer: AtrViewer,
  query: { from?: string; to?: string; teamOf?: string }
): Promise<{ rows: AtrTeamRow[]; managers: Array<{ userId: string; name: string }>; scope: "all" | "team" | "own" }> {
  let ids = await visibleCreatorIds(viewer);
  if (query.teamOf && mongoose.Types.ObjectId.isValid(query.teamOf)) {
    const team = [query.teamOf, ...(await employeeService.getDirectReportUserIds(query.teamOf))];
    ids = ids ? team.filter((id) => ids!.includes(id)) : team;
  }
  const idObjects = ids
    ?.filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  // The process runs in IST, so local midnight = IST midnight
  const now = new Date();
  const todayYmd = ymdOf(now);
  const fromYmd = isYmd(query.from) ? query.from! : "";
  const toYmd = isYmd(query.to) ? query.to! : "";
  // One query window covering both the chosen range and today
  const windowStart = fromYmd
    ? new Date(`${(fromYmd < todayYmd ? fromYmd : todayYmd)}T00:00:00`)
    : new Date(0);
  const windowEnd = new Date(`${(toYmd && toYmd > todayYmd ? toYmd : todayYmd)}T23:59:59.999`);
  const inRange = (day: string) => (!fromYmd || day >= fromYmd) && (!toYmd || day <= toYmd);

  const creatorMatch = idObjects ? { $in: idObjects } : { $ne: null };
  const [atrDays, vendorDays, lastAtr] = await Promise.all([
    Site.aggregate([
      { $match: { deletedAt: null, createdAt: { $gte: windowStart, $lte: windowEnd }, createdBy: creatorMatch } },
      {
        $group: {
          _id: {
            user: "$createdBy",
            day: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } },
          },
          count: { $sum: 1 },
        },
      },
    ]) as Promise<Array<{ _id: { user: mongoose.Types.ObjectId; day: string }; count: number }>>,
    countVendorsCreatedByDay(ids, windowStart, windowEnd),
    Site.aggregate([
      { $match: { deletedAt: null, createdBy: creatorMatch } },
      { $group: { _id: "$createdBy", last: { $max: "$createdAt" } } },
    ]) as Promise<Array<{ _id: mongoose.Types.ObjectId; last: Date }>>,
  ]);

  const stats = new Map<string, { atrs: number; vendors: number; todayAtrs: number; todayVendors: number }>();
  const stat = (id: string) => {
    let s = stats.get(id);
    if (!s) {
      s = { atrs: 0, vendors: 0, todayAtrs: 0, todayVendors: 0 };
      stats.set(id, s);
    }
    return s;
  };
  for (const a of atrDays) {
    const s = stat(String(a._id.user));
    if (inRange(a._id.day)) s.atrs += a.count;
    if (a._id.day === todayYmd) s.todayAtrs += a.count;
  }
  for (const v of vendorDays) {
    const s = stat(v.userId);
    if (inRange(v.day)) s.vendors += v.count;
    if (v.day === todayYmd) s.todayVendors += v.count;
  }
  const lastBy = new Map(lastAtr.map((l) => [String(l._id), l.last]));

  // Who to list
  let people: string[];
  if (ids) {
    people = ids;
  } else {
    const ops = await AuthUser.find({ role: { $in: OPS_ROLES }, status: "Active", deletedAt: null }).select("_id").lean();
    const active = [...stats.entries()].filter(([, s]) => s.atrs > 0 || s.vendors > 0).map(([id]) => id);
    people = [...new Set([...ops.map((u) => String(u._id)), ...active])];
  }

  const valid = people.filter((id) => mongoose.Types.ObjectId.isValid(id));
  const [info, users] = await Promise.all([
    employeeService.getReportingInfoForUsers(valid),
    AuthUser.find({ _id: { $in: valid.map((id) => new mongoose.Types.ObjectId(id)) } }).select("name role").lean(),
  ]);
  const userById = new Map(users.map((u) => [String(u._id), u]));

  const rows: AtrTeamRow[] = valid
    .filter((id) => userById.has(id))
    .map((id) => {
      const u = userById.get(id)!;
      const i = info.get(id);
      const s = stats.get(id);
      return {
        userId: id,
        name: i?.fullName || u.name || "Unknown user",
        role: u.role,
        managerUserId: i?.managerUserId ?? null,
        managerName: i?.managerName ?? null,
        atrs: s?.atrs ?? 0,
        vendors: s?.vendors ?? 0,
        todayAtrs: s?.todayAtrs ?? 0,
        todayVendors: s?.todayVendors ?? 0,
        lastAtrAt: lastBy.get(id) ?? null,
      };
    })
    .sort((a, b) => b.atrs - a.atrs || b.vendors - a.vendors || a.name.localeCompare(b.name));

  // Team filter choices for those who see everyone: every Operations Manager
  let managers: Array<{ userId: string; name: string }> = [];
  if (SEE_ALL_ATR_ROLES.includes(viewer.role)) {
    const list = await AuthUser.find({ role: "ops_manager", status: "Active", deletedAt: null }).select("name").lean();
    const mInfo = await employeeService.getReportingInfoForUsers(list.map((m) => String(m._id)));
    managers = list
      .map((m) => ({ userId: String(m._id), name: mInfo.get(String(m._id))?.fullName || m.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  const seeAll = SEE_ALL_ATR_ROLES.includes(viewer.role);
  return {
    rows,
    managers,
    scope: seeAll ? "all" : DEPARTMENT_MANAGER_ROLES.includes(viewer.role as Role) ? "team" : "own",
  };
}

/** Sales roles → Sales tab, Ops roles → Operations tab; Admin / GM choose (default Operations). */
function atrTeamFor(
  role: string | undefined,
  requested?: "sales" | "operations"
): "sales" | "operations" {
  if (SALES_ROLES.includes(role as Role)) return "sales";
  if (OPS_ROLES.includes(role as Role)) return "operations";
  return requested ?? "operations";
}

/* ----------------------------------
   DATE
----------------------------------- */

function normalizeDate(
  value: string | Date
): Date {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid date");
  }

  return date;
}

/* ----------------------------------
   DURATION
----------------------------------- */

function calculateDuration(
  startDate: Date,
  endDate: Date
): number {
  const start = new Date(startDate);
  const end = new Date(endDate);

  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);

  return (
    Math.floor(
      (end.getTime() - start.getTime()) /
        (1000 * 60 * 60 * 24)
    ) + 1
  );
}

/* ----------------------------------
   ESCAPE REGEX
----------------------------------- */

function escapeRegex(
  value: string
): string {
  return value.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );
}

/* ----------------------------------
   ATR NUMBER HELPERS
----------------------------------- */

function getAtrNumber(
  atrNo: string
): number {
  const number = Number(
    atrNo.replace(/^ATR-/i, "")
  );

  return Number.isNaN(number)
    ? 0
    : number;
}

async function getLastAtrNumber(): Promise<number> {
  const atrs = await Site.find({
    atrNo: {
      $regex: /^ATR-\d+$/i,
    },
    deletedAt: null,
  })
    .select("atrNo")
    .lean();

  let maxNumber = 0;

  for (const atr of atrs) {
    const number = getAtrNumber(
      atr.atrNo
    );

    if (number > maxNumber) {
      maxNumber = number;
    }
  }

  return maxNumber;
}

/* ----------------------------------
   GENERATE ATR NO
----------------------------------- */

export async function generateAtrNo(): Promise<string> {
  const lastNumber =
    await getLastAtrNumber();

  return `ATR-${String(
    lastNumber + 1
  ).padStart(3, "0")}`;
}

/* ----------------------------------
   BACKFILL OLD ATRS
----------------------------------- */

export async function backfillAtrNumbers() {
  const oldAtrs = await Site.find({
    $or: [
      {
        atrNo: {
          $exists: false,
        },
      },
      {
        atrNo: null,
      },
      {
        atrNo: "",
      },
    ],
    deletedAt: null,
  })
    .sort({
      createdAt: 1,
    })
    .select("_id atrNo")
    .lean();

  if (!oldAtrs.length) {
    return {
      updated: 0,
    };
  }

  const lastNumber =
    await getLastAtrNumber();

  const operations =
    oldAtrs.map(
      (atr, index) => ({
        updateOne: {
          filter: {
            _id: atr._id,
          },
          update: {
            $set: {
              atrNo: `ATR-${String(
                lastNumber + index + 1
              ).padStart(3, "0")}`,
            },
          },
        },
      })
    );

  if (operations.length) {
    await Site.bulkWrite(
      operations
    );
  }

  return {
    updated: operations.length,
  };
}

/* ----------------------------------
   CREATE ATR
----------------------------------- */

export async function createSite(
  data: CreateSiteInput,
  /** Who is filling the ATR — recorded for "my ATRs" and daily performance. */
  creator?: AtrViewer
): Promise<ISite> {
  // Dates are optional now (only CSV imports / old clients send them).
  const startDate = data.startDate
    ? normalizeDate(data.startDate)
    : null;

  const endDate = data.endDate
    ? normalizeDate(data.endDate)
    : null;

  if (startDate && endDate && endDate < startDate) {
    throw new Error(
      "End date must be on or after start date"
    );
  }

  // Typed duration wins; otherwise derive it from the dates when both exist.
  const duration =
    data.duration ??
    (startDate && endDate
      ? calculateDuration(startDate, endDate)
      : null);

  const atrNo =
    await generateAtrNo();

  const existing =
    await Site.findOne({
      atrNo,
      deletedAt: null,
    }).lean();

  if (existing) {
    throw new Error(
      `ATR ${atrNo} already exists`
    );
  }

  const atr = new Site({
    atrNo,

    clientName:
      data.clientName,

    salesPersonName:
      data.salesPersonName,

    salesPersonContact:
      data.salesPersonContact || data.vendorContact || "",

    vendorContact:
      data.vendorContact || data.salesPersonContact || "",

    state:
      data.state.trim(),

    city:
      data.city.trim(),

    location:
      data.location?.trim() ?? "",

    mediaType:
      data.mediaType,

    quantity:
      data.quantity,

    startDate,

    endDate,

    duration,

    vendorName:
      data.vendorName.trim(),

    vendorSearchRequired:
      data.vendorSearchRequired ?? false,

    availability:
      data.availability ??
      AvailabilityStatus.AVAILABLE,

    status:
      data.status ??
      ATRStatus.ON_CALL,

    createdBy:
      creator && mongoose.Types.ObjectId.isValid(creator.id)
        ? new mongoose.Types.ObjectId(creator.id)
        : null,

    createdByName:
      creator?.name ?? "",

    createdByRole:
      creator?.role ?? "",

    atrTeam:
      atrTeamFor(creator?.role, data.atrTeam),

    deletedAt: null,
  });

  await atr.save();

  return atr;
}

/* ----------------------------------
   GET ALL ATR
----------------------------------- */

export async function getSites(
  filters: SiteQueryInput = {},
  viewer?: AtrViewer
) {
  await backfillAtrNumbers();

  const query: any = {
    deletedAt: null,
  };

  /* ROLE SCOPE — combined with $and so it can't clash with the search $or */

  const scope = await atrScope(viewer);
  if (Object.keys(scope).length) {
    query.$and = [scope];
  }

  /* STATE */

  if (filters.state?.trim()) {
    query.state = {
      $regex: escapeRegex(
        filters.state.trim()
      ),
      $options: "i",
    };
  }

  /* CITY */

  if (filters.city?.trim()) {
    query.city = {
      $regex: escapeRegex(
        filters.city.trim()
      ),
      $options: "i",
    };
  }

  /* VENDOR */

  if (filters.vendorName?.trim()) {
    query.vendorName = {
      $regex: escapeRegex(
        filters.vendorName.trim()
      ),
      $options: "i",
    };
  }

  /* SALES PERSON */

  if (
    filters.salesPersonName?.trim()
  ) {
    query.salesPersonName = {
      $regex: escapeRegex(
        filters.salesPersonName.trim()
      ),
      $options: "i",
    };
  }

  /* MEDIA TYPE */

  if (filters.mediaType) {
    query.mediaType =
      filters.mediaType;
  }

  /* AVAILABILITY */

  if (filters.availability) {
    query.availability =
      filters.availability;
  }

  /* STATUS */

  if (filters.status) {
    query.status =
      filters.status;
  }

  /* SEARCH */

  if (filters.search?.trim()) {
    const search =
      escapeRegex(
        filters.search.trim()
      );

    query.$or = [
      {
        atrNo: {
          $regex: search,
          $options: "i",
        },
      },
      {
        clientName: {
          $regex: search,
          $options: "i",
        },
      },
      {
        salesPersonName: {
          $regex: search,
          $options: "i",
        },
      },
      {
        salesPersonContact: {
          $regex: search,
          $options: "i",
        },
      },
      {
        vendorContact: {
          $regex: search,
          $options: "i",
        },
      },
      {
        state: {
          $regex: search,
          $options: "i",
        },
      },
      {
        city: {
          $regex: search,
          $options: "i",
        },
      },
      {
        location: {
          $regex: search,
          $options: "i",
        },
      },
      {
        vendorName: {
          $regex: search,
          $options: "i",
        },
      },
    ];
  }

  return Site.find(query)
    .sort({
      createdAt: -1,
    })
    .lean();
}

/* ----------------------------------
   GET ONE ATR
----------------------------------- */

export async function getSiteById(
  id: string,
  viewer?: AtrViewer
) {
  if (
    !mongoose.Types.ObjectId.isValid(
      id
    )
  ) {
    throw new Error(
      "Invalid ATR ID"
    );
  }

  await backfillAtrNumbers();

  const atr =
    await Site.findOne({
      _id: id,
      deletedAt: null,
      ...(await atrScope(viewer)),
    }).lean();

  if (!atr) {
    throw new Error(
      "ATR not found"
    );
  }

  return atr;
}

/* ----------------------------------
   UPDATE ATR
   ONLY 48 HOURS
----------------------------------- */

export async function updateSite(
  id: string,
  data: UpdateSiteInput,
  viewer?: AtrViewer
) {
  if (
    !mongoose.Types.ObjectId.isValid(
      id
    )
  ) {
    throw new Error(
      "Invalid ATR ID"
    );
  }

  // Only ATRs the user can see can be edited
  const existing =
    await Site.findOne({
      _id: id,
      deletedAt: null,
      ...(await atrScope(viewer)),
    }).lean();

  if (!existing) {
    throw new Error(
      "ATR not found"
    );
  }

  // Older ATRs (no recorded creator) stay editable only by those who could edit them before
  if (
    viewer &&
    !existing.createdBy &&
    !LEGACY_ATR_EDITOR_ROLES.includes(viewer.role)
  ) {
    throw new Error(
      "Only Operations or Admin can edit ATRs created before the Sales / Operations split"
    );
  }

  /* 48 HOURS CHECK */

  const createdAt =
    new Date(
      existing.createdAt
    ).getTime();

  const age =
    Date.now() - createdAt;

  if (age >= EDIT_LIMIT) {
    throw new Error(
      "Edit time expired. ATR can only be edited within 48 hours of creation."
    );
  }

  /* DATE (optional) */

  let startDate =
    existing.startDate ?? null;

  let endDate =
    existing.endDate ?? null;

  if (
    data.startDate !== undefined
  ) {
    startDate = data.startDate
      ? normalizeDate(data.startDate)
      : null;
  }

  if (
    data.endDate !== undefined
  ) {
    endDate = data.endDate
      ? normalizeDate(data.endDate)
      : null;
  }

  if (startDate && endDate && endDate < startDate) {
    throw new Error(
      "End date must be on or after start date"
    );
  }

  /* DURATION — a typed value (or blank to clear) wins; else follow the dates */

  const datesChanged =
    data.startDate !== undefined ||
    data.endDate !== undefined;

  const duration =
    data.duration !== undefined
      ? data.duration
      : datesChanged && startDate && endDate
        ? calculateDuration(startDate, endDate)
        : existing.duration ?? null;

  /* UPDATE */

  const updateData: any = {
    ...data,
    startDate,
    endDate,
    duration,
  };

  if (
    data.vendorContact !== undefined &&
    data.salesPersonContact === undefined
  ) {
    updateData.salesPersonContact =
      data.vendorContact;
  }

  if (
    data.salesPersonContact !== undefined &&
    data.vendorContact === undefined
  ) {
    updateData.vendorContact =
      data.salesPersonContact;
  }

  /* ATR NO CANNOT CHANGE */

  delete updateData.atrNo;

  /* TRIM TEXT VALUES */

  if (typeof updateData.state === "string") {
    updateData.state =
      updateData.state.trim();
  }

  if (typeof updateData.city === "string") {
    updateData.city =
      updateData.city.trim();
  }

  if (
    typeof updateData.location ===
    "string"
  ) {
    updateData.location =
      updateData.location.trim();
  }

  if (
    typeof updateData.vendorName ===
    "string"
  ) {
    updateData.vendorName =
      updateData.vendorName.trim();
  }

  const updated =
    await Site.findOneAndUpdate(
      {
        _id: id,
        deletedAt: null,
      },
      {
        $set: updateData,
      },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean();

  if (!updated) {
    throw new Error(
      "ATR not found"
    );
  }

  return updated;
}

/* ----------------------------------
   GET STATES
   DYNAMIC FROM MONGODB
----------------------------------- */

export async function getSiteStates(
  search = ""
): Promise<string[]> {
  const query: any = {
    deletedAt: null,
  };

  if (search.trim()) {
    query.state = {
      $regex: escapeRegex(
        search.trim()
      ),
      $options: "i",
    };
  }

  const states =
    await Site.distinct(
      "state",
      query
    );

  return states
    .filter(Boolean)
    .map((state) =>
      String(state).trim()
    )
    .filter(Boolean)
    .sort((a, b) =>
      a.localeCompare(b)
    );
}

/* ----------------------------------
   GET CITIES
   BASED ON STATE
----------------------------------- */

export async function getSiteCities(
  state: string,
  search = ""
): Promise<string[]> {
  const cleanState =
    state?.trim();

  if (!cleanState) {
    throw new Error(
      "State is required"
    );
  }

  const query: any = {
    deletedAt: null,

    state: {
      $regex: `^${escapeRegex(
        cleanState
      )}$`,
      $options: "i",
    },
  };

  if (search.trim()) {
    query.city = {
      $regex: escapeRegex(
        search.trim()
      ),
      $options: "i",
    };
  }

  const cities =
    await Site.distinct(
      "city",
      query
    );

  return cities
    .filter(Boolean)
    .map((city) =>
      String(city).trim()
    )
    .filter(Boolean)
    .sort((a, b) =>
      a.localeCompare(b)
    );
}

/* ----------------------------------
   CSV IMPORT
----------------------------------- */

export async function importSitesFromCsv(
  csv: string
) {
  const lines = csv
    .trim()
    .split(/\r?\n/)
    .map((line) =>
      line.trim()
    )
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error(
      "CSV must contain header and data"
    );
  }

  const headers =
    lines[0]
      .split(",")
      .map((header) =>
        header.trim()
      );

  const imported: ISite[] = [];

  const errors: {
    row: number;
    message: string;
  }[] = [];

  for (
    let i = 1;
    i < lines.length;
    i++
  ) {
    try {
      const values =
        lines[i]
          .split(",")
          .map((value) =>
            value.trim()
          );

      const row: any = {};

      headers.forEach(
        (header, index) => {
          row[header] =
            values[index];
        }
      );

      const input =
        createSiteDataFromCsv(row);

      const atr =
        await createSite(input);

      imported.push(atr);
    } catch (error: any) {
      errors.push({
        row: i + 1,
        message:
          error?.message ||
          "Invalid row",
      });
    }
  }

  return {
    success:
      errors.length === 0,

    imported:
      imported.length,

    data: imported,

    errors,
  };
}

/* ----------------------------------
   CSV CONVERTER
----------------------------------- */

function createSiteDataFromCsv(
  row: any
): CreateSiteInput {
  return {
    clientName:
      row.clientName,

    salesPersonName:
      row.salesPersonName,

    salesPersonContact:
      row.salesPersonContact || row.vendorContact,

    vendorContact:
      row.vendorContact || row.salesPersonContact,

    state:
      row.state,

    city:
      row.city,

    location:
      row.location,

    mediaType:
      row.mediaType as MediaType,

    quantity:
      Number(row.quantity),

    startDate:
      row.startDate,

    endDate:
      row.endDate,

    vendorName:
      row.vendorName,

    availability:
      row.availability ||
      AvailabilityStatus.AVAILABLE,

    status:
      row.status ||
      ATRStatus.ON_CALL,
  };
}

/* ----------------------------------
   CHECK ATR EXIST
----------------------------------- */

export async function checkSitesExist(
  siteIds: string[],
  session?: mongoose.ClientSession
) {
  const validIds =
    siteIds.filter((id) =>
      mongoose.Types.ObjectId.isValid(
        id
      )
    );

  if (
    validIds.length !==
    siteIds.length
  ) {
    return {
      valid: false,

      missingIds:
        siteIds.filter(
          (id) =>
            !mongoose.Types.ObjectId.isValid(
              id
            )
        ),
    };
  }

  let query: any =
    Site.find({
      _id: {
        $in: validIds.map(
          (id) =>
            new mongoose.Types.ObjectId(
              id
            )
        ),
      },

      deletedAt: null,
    }).select("_id");

  if (session) {
    query =
      query.session(session);
  }

  const sites =
    await query.lean();

  const found =
    new Set(
      sites.map(
        (site: any) =>
          site._id.toString()
      )
    );

  const missingIds =
    validIds.filter(
      (id) =>
        !found.has(id)
    );

  return {
    valid:
      missingIds.length === 0,

    missingIds,
  };
}

/* ----------------------------------
   CHECK ATR ACTIVE
----------------------------------- */

export async function checkSitesActive(
  siteIds: string[],
  session?: mongoose.ClientSession
) {
  const validIds =
    siteIds.filter((id) =>
      mongoose.Types.ObjectId.isValid(
        id
      )
    );

  if (
    validIds.length !==
    siteIds.length
  ) {
    return {
      valid: false,
      inactiveCodes: [],
    };
  }

  let query: any =
    Site.find({
      _id: {
        $in: validIds.map(
          (id) =>
            new mongoose.Types.ObjectId(
              id
            )
        ),
      },

      deletedAt: null,
    }).select(
      "_id atrNo status availability"
    );

  if (session) {
    query =
      query.session(session);
  }

  const sites =
    await query.lean();

  const invalid =
    sites.filter(
      (site: any) =>
        site.status !==
          ATRStatus.APPROVED ||
        site.availability ===
          AvailabilityStatus.BOOKED
    );

  return {
    valid:
      invalid.length === 0,

    inactiveCodes:
      invalid.map(
        (site: any) =>
          site.atrNo
      ),
  };
}

/* ----------------------------------
   GET ATR BY IDS
----------------------------------- */

export async function getSitesByIds(
  siteIds: string[],
  fields?: string
) {
  const validIds =
    siteIds.filter((id) =>
      mongoose.Types.ObjectId.isValid(
        id
      )
    );

  if (!validIds.length) {
    return [];
  }

  let query: any =
    Site.find({
      _id: {
        $in: validIds.map(
          (id) =>
            new mongoose.Types.ObjectId(
              id
            )
        ),
      },

      deletedAt: null,
    });

  if (fields) {
    query =
      query.select(fields);
  }

  return query.lean();
}

/* ----------------------------------
   GET ATR BY VENDOR
----------------------------------- */

export async function getSitesByVendor(
  vendorName: string
) {
  if (!vendorName?.trim()) {
    throw new Error(
      "Vendor name is required"
    );
  }

  await backfillAtrNumbers();

  return Site.find({
    vendorName: {
      $regex: escapeRegex(
        vendorName.trim()
      ),
      $options: "i",
    },

    deletedAt: null,
  })
    .select(
      "atrNo clientName salesPersonName salesPersonContact vendorContact state city location mediaType quantity startDate endDate duration vendorName availability status"
    )
    .sort({
      atrNo: 1,
    })
    .lean();
}

/* ----------------------------------
   AVAILABLE ATRS IN CITY
----------------------------------- */

export async function getAvailableSitesInCity(
  city: string,
  excludeIds: string[] = []
) {
  if (!city?.trim()) {
    throw new Error(
      "City is required"
    );
  }

  const query: any = {
    city: {
      $regex:
        `^${escapeRegex(
          city.trim()
        )}$`,
      $options: "i",
    },

    availability:
      AvailabilityStatus.AVAILABLE,

    deletedAt: null,
  };

  if (excludeIds.length) {
    query._id = {
      $nin: excludeIds,
    };
  }

  return Site.find(query)
    .sort({
      startDate: 1,
    })
    .lean();
}

