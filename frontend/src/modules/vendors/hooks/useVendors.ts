import { useCallback, useEffect, useState } from "react";
import {
  getVendors,
  getVendor,
  getVendorFilters,
  createVendor,
  updateVendor,
  deactivateVendor,
  getVendorSites,
  removeVendorDocument,
  uploadVendorDocuments,
  type VendorFilters,
} from "../api";

import type { PendingVendorFile, Vendor, VendorFormData, VendorSite } from "../types";
import { toVendorPayload } from "../validation";

export const useVendors = () => {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [filters, setFilters] = useState<VendorFilters>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sites, setSites] = useState<VendorSite[]>([]);

  const loadVendors = useCallback(async (currentFilters: VendorFilters = filters) => {
    setLoading(true);
    setError(null);

    try {
      const res = await getVendors(currentFilters);
      setVendors(res.data || []);
    } catch (err: any) {
      setError(err?.message || "Failed to load vendors");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  const loadFilters = async () => {
    return getVendorFilters();
  };

  const addVendor = async (data: VendorFormData): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      await createVendor(data);
      await loadVendors();
      return true;
    } catch (err: any) {
      setError(err?.message || "Failed to create vendor");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const editVendor = async (id: string, data: Partial<VendorFormData>): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      await updateVendor(id, data);
      await loadVendors();
      return true;
    } catch (err: any) {
      setError(err?.message || "Failed to update vendor");
      return false;
    } finally {
      setSaving(false);
    }
  };

  /**
   * Save from the vendor form: create or update, remove documents the user
   * took off, then upload the newly picked files. Throws (ApiError) so the form
   * can show field-level errors; it does not set the page-level error.
   */
  const saveVendorForm = async (params: {
    id?: string;
    form: VendorFormData;
    files: PendingVendorFile[];
    removedDocumentIds: string[];
  }): Promise<Vendor> => {
    setSaving(true);
    try {
      const payload = toVendorPayload(params.form);
      let saved: Vendor;
      if (params.id) {
        saved = (await updateVendor(params.id, payload)).data;
        for (const docId of params.removedDocumentIds) {
          await removeVendorDocument(params.id, docId);
        }
      } else {
        saved = (await createVendor(payload)).data;
      }
      if (params.files.length) {
        // The vendor is already saved; a failed upload must not make the user
        // submit again (that would create a duplicate). Report it instead.
        try {
          const res = await uploadVendorDocuments(saved._id, params.files);
          if (res?.data) saved = res.data;
        } catch (err: unknown) {
          const reason = err instanceof Error ? err.message : "upload failed";
          setError(
            `${saved.name} was saved, but the documents could not be uploaded (${reason}). Open Edit on this vendor and upload them again.`,
          );
        }
      }
      await loadVendors();
      return saved;
    } finally {
      setSaving(false);
    }
  };

  const deactivate = async (id: string) => {
    setSaving(true);
    setError(null);
    try {
      await deactivateVendor(id);
      await loadVendors();
    } catch (err: any) {
      setError(err?.message || "Failed to deactivate vendor");
    } finally {
      setSaving(false);
    }
  };

  const getSites = async (id: string) => {
    const res = await getVendorSites(id);
    setSites(res.data || []);
    return res.data || [];
  };

  const applyFilters = async (newFilters: VendorFilters) => {
    setFilters(newFilters);
    await loadVendors(newFilters);
  };

  const clearFilters = async () => {
    setFilters({});
    await loadVendors({});
  };

  useEffect(() => {
    loadVendors({});
  }, []);

  return {
    vendors,
    filters,
    loading,
    saving,
    error,
    sites,
    loadVendors,
    loadFilters,
    addVendor,
    editVendor,
    saveVendorForm,
    deactivate,
    getSites,
    applyFilters,
    clearFilters,
  };
};

export const useVendor = (id: string) => {
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchVendor = useCallback(async () => {
    if (!id) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await getVendor(id);
      setVendor(res.data || null);
    } catch (err: any) {
      setError(err?.message || "Failed to load vendor");
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchVendor();
  }, [fetchVendor]);

  return { vendor, isLoading, error, refetch: fetchVendor };
};