import { api } from "@/shared/api/client";

/** A Proof of Work ATR (second ATR type on the Operation ATR page). All fields optional. */
export interface PowAtr {
  _id: string;
  powNo: string;
  clientName: string;
  state: string;
  city: string;
  salesPersonName: string;
  remarks: string;
  createdBy: string | null;
  createdByName: string;
  createdByRole: string;
  createdAt: string;
  updatedAt: string;
}

export interface PowAtrInput {
  clientName?: string;
  state?: string;
  city?: string;
  salesPersonName?: string;
  remarks?: string;
}

export interface PowAtrQuery {
  search?: string;
  creatorId?: string;
  from?: string;
  to?: string;
}

export async function listPowAtrs(query: PowAtrQuery = {}): Promise<PowAtr[]> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value?.trim()) params.set(key, value.trim());
  }
  const qs = params.toString();
  const res = await api.get<{ success: boolean; data: PowAtr[] }>(`/api/pow-atrs${qs ? `?${qs}` : ""}`);
  return res.data || [];
}

export async function createPowAtr(input: PowAtrInput): Promise<PowAtr> {
  const res = await api.post<{ success: boolean; data: PowAtr }>("/api/pow-atrs", input);
  return res.data;
}

export async function updatePowAtr(id: string, input: PowAtrInput): Promise<PowAtr> {
  const res = await api.patch<{ success: boolean; data: PowAtr }>(`/api/pow-atrs/${id}`, input);
  return res.data;
}
