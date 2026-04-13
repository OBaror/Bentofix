/**
 * Ticket Lifecycle Utilities
 * Helpers pour intégrer l'automatisation de tickets dans l'application
 */

import { supabase } from '@/integrations/supabase/client';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

type Ticket = Database['public']['Tables']['tickets']['Row'];
type TicketStatus = Database['public']['Enums']['ticket_status'];

// ============================================================================
// STATUS ENUMS & CONSTANTS
// ============================================================================

// ── Bento-Flow canonical statuses ──────────────────────────────────────────
export const BENTO_STATUSES = {
  REPORTED: 'reported',
  RDV_PROPOSED: 'rdv_proposed',
  VALIDATION_REQUIRED: 'validation_required',
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
} as const;

// ── Legacy statuses (backward compatibility) ───────────────────────────────
export const TICKET_STATUSES = {
  OUVERT: 'ouvert',
  ASSIGNE: 'assigne',
  EN_ATTENTE_DEVIS: 'en_attente_devis',
  VALIDATION_REQUISE: 'validation_requise',
  EN_COURS: 'en_cours',
  RESOLU: 'resolu',
  ANNULE: 'annule',
  // Bento-Flow aliases (primary going forward)
  ...BENTO_STATUSES,
} as const;

export const BILLING_PARTIES = {
  LOCATAIRE: 'locataire',
  PROPRIETAIRE: 'proprietaire',
} as const;

export const RESPONSIBILITY = {
  OWNER: 'Owner',
  TENANT: 'Tenant',
} as const;

// ── Human-readable labels (FR) ─────────────────────────────────────────────
export const STATUS_LABELS_FR: Record<string, string> = {
  // Bento-Flow
  [BENTO_STATUSES.REPORTED]: '🔵 Signalé',
  [BENTO_STATUSES.RDV_PROPOSED]: '🟣 RDV Proposé',
  [BENTO_STATUSES.VALIDATION_REQUIRED]: '🟠 Validation Requise',
  [BENTO_STATUSES.IN_PROGRESS]: '🟢 En Cours',
  [BENTO_STATUSES.COMPLETED]: '✅ Terminé',
  // Legacy
  [TICKET_STATUSES.OUVERT]: '🔵 Signalé',
  [TICKET_STATUSES.ASSIGNE]: '🟡 Assigné',
  [TICKET_STATUSES.EN_ATTENTE_DEVIS]: '🟡 En Attente de Devis',
  [TICKET_STATUSES.VALIDATION_REQUISE]: '🟠 Validation Requise',
  [TICKET_STATUSES.EN_COURS]: '🟢 En Cours',
  [TICKET_STATUSES.RESOLU]: '✅ Résolu',
  [TICKET_STATUSES.ANNULE]: '❌ Annulé',
};

// ── Tailwind color classes per status ─────────────────────────────────────
export const STATUS_COLORS: Record<string, string> = {
  // Bento-Flow
  [BENTO_STATUSES.REPORTED]: 'text-sky-700 bg-sky-100 border-sky-200',
  [BENTO_STATUSES.RDV_PROPOSED]: 'text-violet-700 bg-violet-100 border-violet-200',
  [BENTO_STATUSES.VALIDATION_REQUIRED]: 'text-white bg-orange-500 border-orange-600',
  [BENTO_STATUSES.IN_PROGRESS]: 'text-blue-700 bg-blue-100 border-blue-200',
  [BENTO_STATUSES.COMPLETED]: 'text-emerald-700 bg-emerald-100 border-emerald-200',
  // Legacy
  [TICKET_STATUSES.OUVERT]: 'text-blue-600 bg-blue-50 border-blue-200',
  [TICKET_STATUSES.ASSIGNE]: 'text-yellow-600 bg-yellow-50 border-yellow-200',
  [TICKET_STATUSES.EN_ATTENTE_DEVIS]: 'text-yellow-600 bg-yellow-50 border-yellow-200',
  [TICKET_STATUSES.VALIDATION_REQUISE]: 'text-orange-600 bg-orange-50 border-orange-200',
  [TICKET_STATUSES.EN_COURS]: 'text-green-600 bg-green-50 border-green-200',
  [TICKET_STATUSES.RESOLU]: 'text-emerald-600 bg-emerald-50 border-emerald-200',
  [TICKET_STATUSES.ANNULE]: 'text-gray-600 bg-gray-50 border-gray-200',
};

// ── Statuses that indicate an "active" (non-terminal) ticket ──────────────
export const ACTIVE_TICKET_STATUSES = [
  BENTO_STATUSES.REPORTED,
  BENTO_STATUSES.RDV_PROPOSED,
  BENTO_STATUSES.VALIDATION_REQUIRED,
  BENTO_STATUSES.IN_PROGRESS,
  TICKET_STATUSES.OUVERT,
  TICKET_STATUSES.ASSIGNE,
  TICKET_STATUSES.EN_COURS,
] as const;

// ── Categories and their responsible party ────────────────────────────────
export const TENANT_RESPONSIBILITY_CATEGORIES = [
  'serrurerie',
  'peinture',
  'chauffage',
  'gros_oeuvre',
  'chauffe_eau',
  'toiture',
  'vetuste',
  'autre',
] as const;

// ============================================================================
// TICKET QUERIES
// ============================================================================

/**
 * Récupère tous les tickets d'un utilisateur
 */
export async function getUserTickets(userId: string) {
  const { data, error } = await supabase
    .from('tickets')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching user tickets:', error);
    return [];
  }
  return data || [];
}

/**
 * Récupère les tickets ouverts d'un utilisateur
 */
export async function getUserOpenTickets(userId: string) {
  const { data, error } = await supabase
    .from('tickets')
    .select('*')
    .eq('user_id', userId)
    .in('status', [
      BENTO_STATUSES.REPORTED,
      BENTO_STATUSES.RDV_PROPOSED,
      BENTO_STATUSES.VALIDATION_REQUIRED,
      BENTO_STATUSES.IN_PROGRESS,
      TICKET_STATUSES.OUVERT,
      TICKET_STATUSES.ASSIGNE,
      TICKET_STATUSES.EN_COURS,
    ] as unknown as TicketStatus[])
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching open tickets:', error);
    return [];
  }
  return data || [];
}

/**
 * Récupère un ticket avec tout son contexte
 */
export async function getTicketFullContext(ticketId: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('get_ticket_full_context', {
    p_ticket_id: ticketId,
  });

  if (error) {
    console.error('Error fetching ticket context:', error);
    return null;
  }
  return data;
}

/**
 * Récupère l'historique d'un ticket
 */
export async function getTicketHistory(ticketId: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from('ticket_history')
    .select('*')
    .eq('ticket_id', ticketId)
    .order('changed_at', { ascending: false });

  if (error) {
    console.error('Error fetching ticket history:', error);
    return [];
  }
  return data || [];
}

// ============================================================================
// TICKET ACTIONS
// ============================================================================

/**
 * Crée et ouvre un ticket pour un locataire
 */
export async function createAndOpenTicket(
  title: string,
  category: string,
  propertyId: string,
  description?: string,
  isEmergency?: boolean,
  photoUrl?: string,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc(
    'tenant_create_and_open_ticket',
    {
      p_title: title,
      p_description: description || '',
      p_category: category,
      p_property_id: propertyId,
      p_is_emergency: isEmergency || false,
      p_photo_url: photoUrl || null,
    },
  );

  if (error) {
    console.error('Error creating ticket:', error);
    throw error;
  }

  return data;
}

/**
 * Transition un ticket vers un nouveau statut
 */
export async function transitionTicket(
  ticketId: string,
  newStatus: string,
  userId: string,
  reason?: string,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('transition_ticket_status', {
    p_ticket_id: ticketId,
    p_new_status: newStatus,
    p_triggered_by: userId,
    p_reason: reason || '',
  });

  if (error) {
    console.error('Error transitioning ticket:', error);
    throw error;
  }

  return data;
}

/**
 * Auto-transition quand un devis est prêt
 */
export async function transitionOnQuoteReady(
  ticketId: string,
  quoteId: string,
  quoteAmount: number,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc(
    'auto_transition_on_quote_ready',
    {
      p_ticket_id: ticketId,
      p_quote_id: quoteId,
      p_quote_amount: quoteAmount,
    },
  );

  if (error) {
    console.error('Error transitioning on quote ready:', error);
    throw error;
  }

  return data;
}

/**
 * Le propriétaire approuve ou rejette le budget
 */
export async function approveBudget(
  ticketId: string,
  approved: boolean,
  reason?: string,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('owner_approve_budget', {
    p_ticket_id: ticketId,
    p_approved: approved,
    p_reason: reason || '',
  });

  if (error) {
    console.error('Error approving budget:', error);
    throw error;
  }

  return data;
}

// ============================================================================
// REALTIME SUBSCRIPTIONS
// ============================================================================

/**
 * S'abonner aux changements de tickets d'un utilisateur
 */
export function subscribeToUserTickets(
  userId: string,
  callback: (changes: RealtimePostgresChangesPayload<Partial<Ticket>>) => void,
) {
  const subscription = supabase
    .channel(`user-tickets-${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'tickets',
        filter: `user_id=eq.${userId}`,
      },
      callback,
    )
    .subscribe();

  return () => {
    subscription.unsubscribe();
  };
}

/**
 * S'abonner au dashboard d'un propriétaire
 */
export function subscribeToOwnerDashboard(
  callback: (changes: RealtimePostgresChangesPayload<Record<string, unknown>>) => void,
) {
  const subscription = supabase
    .channel('owner-dashboard')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'owner_dashboard_tickets',
      },
      callback,
    )
    .subscribe();

  return () => {
    subscription.unsubscribe();
  };
}

/**
 * S'abonner aux changements de statut d'un ticket spécifique
 */
export function subscribeToTicketStatus(
  ticketId: string,
  callback: (changes: RealtimePostgresChangesPayload<Partial<Ticket>>) => void,
) {
  const subscription = supabase
    .channel(`ticket-${ticketId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'tickets',
        filter: `id=eq.${ticketId}`,
      },
      callback,
    )
    .subscribe();

  return () => {
    subscription.unsubscribe();
  };
}

/**
 * S'abonner à l'historique d'un ticket
 */
export function subscribeToTicketHistory(
  ticketId: string,
  callback: (changes: RealtimePostgresChangesPayload<Record<string, unknown>>) => void,
) {
  const subscription = supabase
    .channel(`ticket-history-${ticketId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'ticket_history',
        filter: `ticket_id=eq.${ticketId}`,
      },
      callback,
    )
    .subscribe();

  return () => {
    subscription.unsubscribe();
  };
}

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Vérifie si un utilisateur peut chercher des prestataires
 */
export async function canUserSearchProviders(userId: string): Promise<boolean> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('can_search_providers', {
    p_user_id: userId,
  });

  if (error) {
    console.error('Error checking provider search access:', error);
    return false;
  }

  return Boolean(data);
}

/**
 * Obtient le label de statut français
 */
export function getStatusLabel(status: string): string {
  return STATUS_LABELS_FR[status] || status;
}

/**
 * Obtient les classes de couleur pour un statut
 */
export function getStatusColorClass(status: string): string {
  return STATUS_COLORS[status] || 'text-gray-600 bg-gray-50 border-gray-200';
}

/**
 * Vérifie si un ticket est fermé (résolu ou annulé)
 */
export function isTicketClosed(status: string): boolean {
  return [TICKET_STATUSES.RESOLU, TICKET_STATUSES.ANNULE, BENTO_STATUSES.COMPLETED].includes(
    status as never,
  );
}

/**
 * Vérifie si un ticket est actif
 */
export function isTicketActive(status: string): boolean {
  return !isTicketClosed(status);
}

/**
 * Vérifie si un ticket nécessite action du propriétaire
 */
export function requiresOwnerAction(ticket: Pick<Ticket, 'status'>): boolean {
  return (
    ticket.status === 'validation_required' ||
    ticket.status === 'waiting_validation'
  );
}

/**
 * Formate une date en français
 */
export function formatDateFR(date: string | Date): string {
  return new Intl.DateTimeFormat('fr-FR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(date));
}

/**
 * Détermine le label de facturation
 */
export function getBillingLabel(billingParty: string | null): string {
  if (billingParty === BILLING_PARTIES.PROPRIETAIRE)
    return '💰 À charge du propriétaire';
  if (billingParty === BILLING_PARTIES.LOCATAIRE)
    return '💰 À charge du locataire';
  return 'En attente de devis';
}

/**
 * Calcule les jours depuis création
 */
export function daysSinceCreation(createdAt: string): number {
  const now = new Date();
  const created = new Date(createdAt);
  const diffTime = Math.abs(now.getTime() - created.getTime());
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

/**
 * Vérifie si un ticket est en urgence depuis X jours
 */
export function isTicketUrgent(ticket: Pick<Ticket, 'is_emergency' | 'created_at'>): boolean {
  if (!ticket.is_emergency) return false;
  const days = daysSinceCreation(ticket.created_at);
  return days > 2; // Urgent après 2 jours
}

// ============================================================================
// MOCK DATA FOR DEVELOPMENT
// ============================================================================

export const MOCK_TICKET = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  title: "Fuite d'eau dans la salle de bain",
  description: "L'eau coule du plafond côté droit de la douche",
  category: 'plomberie',
  status: TICKET_STATUSES.EN_ATTENTE_DEVIS,
  user_id: 'user-123',
  owner_id: 'owner-123',
  property_id: 'prop-123',
  is_emergency: true,
  billing_party: BILLING_PARTIES.PROPRIETAIRE,
  requires_owner_validation: true,
  created_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
  status_changed_at: new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString(),
};

export const MOCK_OWNER_TICKETS = [
  {
    id: '550e8400-e29b-41d4-a716-446655440001',
    title: 'Fuite salle de bain',
    status: TICKET_STATUSES.VALIDATION_REQUISE,
    requires_owner_validation: true,
    tenant_name: 'Jean Dupont',
    property_title: 'Apt 4B - 23 Rue de la Paix',
    created_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: '550e8400-e29b-41d4-a716-446655440002',
    title: 'Radiateur ne fonctionne pas',
    status: TICKET_STATUSES.EN_COURS,
    requires_owner_validation: false,
    tenant_name: 'Marie Martin',
    property_title: 'Apt 2A - 23 Rue de la Paix',
    created_at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: '550e8400-e29b-41d4-a716-446655440003',
    title: 'Ampoule cassée',
    status: TICKET_STATUSES.OUVERT,
    requires_owner_validation: false,
    tenant_name: 'Paul Bernard',
    property_title: 'Apt 1C - 23 Rue de la Paix',
    created_at: new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString(),
  },
];
