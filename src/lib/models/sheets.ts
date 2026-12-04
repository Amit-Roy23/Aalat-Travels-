// Google Sheets connected for automatic lead import.
import { Schema, model, models, type Model } from "mongoose";
import { LEAD_SOURCE_VALUES } from "../constants";

const { ObjectId } = Schema.Types;
function getModel<T>(name: string, schema: Schema<T>): Model<T> {
  return (models[name] as Model<T>) || model<T>(name, schema);
}

const LeadSheetSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    mode: { type: String, enum: ["link", "script"], default: "link" }, // link: the CRM reads the sheet; script: the sheet sends its rows
    url: { type: String, default: "" },
    csvUrl: { type: String, default: "" },
    pushToken: { type: String, required: true, unique: true }, // secret for the Apps Script push / "sync now" hook
    mapping: { type: Schema.Types.Mixed, default: {} }, // lead field → column header
    defaultSource: { type: String, enum: LEAD_SOURCE_VALUES, default: "sheet" },
    intervalMinutes: { type: Number, default: 15, min: 5, max: 1440 },
    startWith: { type: String, enum: ["all", "new"], default: "new" }, // first sync: import existing rows, or only rows added later
    active: { type: Boolean, default: true },
    lastSyncAt: Date,
    firstSyncDone: { type: Boolean, default: false },
    lastStatus: { type: String, enum: ["never", "ok", "error"], default: "never" },
    lastError: { type: String, default: "" },
    lastResult: { rows: Number, created: Number, updated: Number, skipped: Number, noContact: Number, pending: Number },
    totals: { created: { type: Number, default: 0 }, updated: { type: Number, default: 0 } },
    syncLockUntil: Date,
    createdBy: { type: ObjectId, ref: "User" },
  },
  { timestamps: true },
);
export const LeadSheet = getModel("LeadSheet", LeadSheetSchema);

// Rows already taken in from a sheet (by phone / email), so edits or re-reads never create duplicates.
const SheetRowSchema = new Schema(
  {
    sheet: { type: ObjectId, ref: "LeadSheet", required: true },
    key: { type: String, required: true },
    lead: { type: ObjectId, ref: "Lead" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
SheetRowSchema.index({ sheet: 1, key: 1 }, { unique: true });
export const SheetRow = getModel("SheetRow", SheetRowSchema);
