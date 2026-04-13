type MaintenanceDraftCategory = "Plomberie" | "Electricite" | "Serrurerie" | "Chauffage" | "Peinture" | "Autre";
type MaintenanceDraftPriority = "Basse" | "Normale" | "Haute" | "Urgente";

export type MaintenanceTicketDraft = {
  tenantId: string;
  propertyId: string;
  title: string;
  description: string;
  category: MaintenanceDraftCategory;
  priority: MaintenanceDraftPriority;
  imageUrl: string | null;
  createdAt: string;
  selectedProviderId?: string | null;
  selectedProviderName?: string | null;
  selectedProviderCategory?: MaintenanceDraftCategory | null;
  selectedSlotId?: string | null;
  selectedSlotStartAt?: string | null;
  selectedSlotEndAt?: string | null;
  selectedServiceId?: string | null;
  selectedServiceLabel?: string | null;
  selectedQuoteAmount?: number | null;
  selectedCustomDescription?: string | null;
};

const STORAGE_KEY = "activeMaintenanceDraft";

export function readMaintenanceTicketDraft() {
  const raw = sessionStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as MaintenanceTicketDraft;
  } catch {
    sessionStorage.removeItem(STORAGE_KEY);
    return null;
  }
}

export function writeMaintenanceTicketDraft(draft: MaintenanceTicketDraft) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
}

export function clearMaintenanceTicketDraftProviderSelection() {
  const draft = readMaintenanceTicketDraft();
  if (!draft) {
    return;
  }

  writeMaintenanceTicketDraft({
    ...draft,
    selectedProviderId: null,
    selectedProviderName: null,
    selectedProviderCategory: null,
    selectedSlotId: null,
    selectedSlotStartAt: null,
    selectedSlotEndAt: null,
    selectedServiceId: null,
    selectedServiceLabel: null,
    selectedQuoteAmount: null,
    selectedCustomDescription: null,
  });
}

export function clearMaintenanceTicketDraft() {
  sessionStorage.removeItem(STORAGE_KEY);
}

export function getMaintenanceTicketDraftStorageKey() {
  return STORAGE_KEY;
}