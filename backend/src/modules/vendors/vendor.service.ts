import { Types } from "mongoose";
import { Vendor } from "./vendor.model.js";
import { fileService } from "../../core/files/index.js";
import { NotFoundError } from "../../core/errors/index.js";
import { Site } from "../sites/site.model.js";

export const getVendors = async (filters: any = {}) => {
  const {
    search,
    city,
    status,
    registrationStatus,
    vendorType,
  } = filters;

  const query: any = {};

  if (search) {
    query.$or = [
      { name: { $regex: search, $options: "i" } },
      { "primaryContact.name": { $regex: search, $options: "i" } },
      { "primaryContact.email": { $regex: search, $options: "i" } },
      { gstNumber: { $regex: search, $options: "i" } },
      { panNumber: { $regex: search, $options: "i" } },
    ];
  }

  if (city) query.citiesServed = city;
  if (status) query.status = status;
  if (registrationStatus) query.registrationStatus = registrationStatus;
  if (vendorType) query.vendorType = vendorType;

  // Who added each vendor, for the "Created By" column
  return Vendor.find(query).sort({ createdAt: -1 }).populate("createdBy", "name role");
};

export const getVendorFilters = async () => {
  const [cities, dbRegistrationStatuses, vendorTypes, statuses] =
    await Promise.all([
      Vendor.distinct("citiesServed"),
      Vendor.distinct("registrationStatus"),
      Vendor.distinct("vendorType"),
      Vendor.distinct("status"),
    ]);

  const defaultRegistrationStatuses = [
    "Registered",
    "Unregistered",
    "Pending",
  ];
  const registrationStatuses = Array.from(
    new Set([
      ...defaultRegistrationStatuses,
      ...dbRegistrationStatuses.filter(Boolean),
    ])
  );

  return {
    cities,
    registrationStatuses,
    vendorTypes,
    statuses,
  };
};

export const getVendorById = async (id: string) => {
  const vendor = await Vendor.findById(id);

  if (!vendor) {
    throw new Error("Vendor not found");
  }

  return vendor;
};

/* Compatibility function for Purchase Orders / existing modules */
export const findActiveVendorById = async (id: string) => {
  const vendor = await Vendor.findOne({
    _id: id,
    status: "Active",
  });

  if (!vendor) {
    throw new Error("Active vendor not found");
  }

  return vendor;
};

/**
 * Vendors added per person per day (IST), for the ATR page's team performance.
 * creatorIds null = everyone. Vendors from before creators were recorded are skipped.
 */
export const countVendorsCreatedByDay = async (
  creatorIds: string[] | null,
  from: Date,
  to: Date,
): Promise<Array<{ userId: string; day: string; count: number }>> => {
  const match: Record<string, unknown> = {
    deletedAt: null,
    createdAt: { $gte: from, $lte: to },
    createdBy: creatorIds
      ? { $in: creatorIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)) }
      : { $ne: null },
  };
  const rows = await Vendor.aggregate([
    { $match: match },
    {
      $group: {
        _id: {
          user: "$createdBy",
          day: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } },
        },
        count: { $sum: 1 },
      },
    },
  ]);
  return rows.map((r) => ({ userId: String(r._id.user), day: r._id.day, count: r.count }));
};

export const createVendor = async (data: any) => {
  return Vendor.create(data);
};

export const updateVendor = async (id: string, data: any) => {
  const vendor = await Vendor.findByIdAndUpdate(
    id,
    data,
    {
      returnDocument: 'after',
      runValidators: true,
    }
  );

  if (!vendor) {
    throw new Error("Vendor not found");
  }

  return vendor;
};

export const setVendorStatus = async (
  id: string,
  status: "Active" | "Inactive" | "Blacklist"
) => {
  const vendor = await Vendor.findByIdAndUpdate(
    id,
    { status },
    { returnDocument: 'after', runValidators: true }
  );

  if (!vendor) {
    throw new Error("Vendor not found");
  }

  return vendor;
};

export const setRegistrationStatus = async (
  id: string,
  registrationStatus: "Registered" | "Unregistered" | "Pending"
) => {
  const vendor = await Vendor.findByIdAndUpdate(
    id,
    { registrationStatus },
    { returnDocument: 'after', runValidators: true }
  );

  if (!vendor) {
    throw new Error("Vendor not found");
  }

  return vendor;
};

/** Stores each uploaded file and attaches them all to the vendor in one update. */
export const addDocuments = async (
  id: string,
  uploads: { file: Express.Multer.File; type: string }[]
) => {
  if (!(await Vendor.exists({ _id: id }))) {
    throw new NotFoundError("Vendor not found");
  }

  const documents = [];
  for (const { file, type } of uploads) {
    const stored = await fileService.save(file, { folder: "vendors" });
    documents.push({
      type,
      name: file.originalname,
      url: stored.url,
      fileKey: stored.key,
    });
  }

  const vendor = await Vendor.findByIdAndUpdate(
    id,
    { $push: { documents: { $each: documents } } },
    { returnDocument: 'after', runValidators: true }
  );

  if (!vendor) {
    throw new NotFoundError("Vendor not found");
  }

  return vendor;
};

export const removeDocument = async (
  id: string,
  documentId: string
) => {
  const existing = await Vendor.findById(id);
  if (!existing) {
    throw new NotFoundError("Vendor not found");
  }
  const doc = existing.documents.find(
    (d) => String((d as { _id?: unknown })._id) === documentId
  );

  const vendor = await Vendor.findByIdAndUpdate(
    id,
    {
      $pull: {
        documents: { _id: documentId },
      },
    },
    { returnDocument: 'after' }
  );

  // Files stored through fileService have a "folder/date/uuid" key; best-effort cleanup.
  if (doc?.fileKey?.includes("/")) {
    await fileService.remove(doc.fileKey).catch(() => undefined);
  }

  return vendor;
};

export const getSitesByVendor = async (vendorId: string) => {
  return Site.find({ vendorId }).sort({ createdAt: -1 });
};

/* Compatibility for old modules */
export const deleteVendor = async (id: string) => {
  return setVendorStatus(id, "Inactive");
};