import mongoose, { Schema, type Document } from "mongoose";

/**
 * Proof of Work ATR — the second ATR type on the Operation ATR page (the first being the
 * media-availability ATR in the sites module). Operations notes which client a proof of
 * work was for, the city it relates to and the sales person behind it. Every field the
 * user fills is optional.
 */
export interface IPowAtr extends Document {
  powNo: string;
  clientName: string;
  state: string;
  city: string;
  salesPersonName: string;
  remarks: string;

  createdBy: mongoose.Types.ObjectId | null;
  createdByName: string;
  createdByRole: string;

  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

const powAtrSchema = new Schema<IPowAtr>(
  {
    powNo: { type: String, required: true, unique: true, index: true },
    clientName: { type: String, trim: true, default: "" },
    state: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    salesPersonName: { type: String, trim: true, default: "" },
    remarks: { type: String, trim: true, default: "" },

    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    createdByName: { type: String, default: "" },
    createdByRole: { type: String, default: "" },

    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

powAtrSchema.index({ createdAt: -1 });

export const PowAtr = mongoose.model<IPowAtr>("PowAtr", powAtrSchema);
