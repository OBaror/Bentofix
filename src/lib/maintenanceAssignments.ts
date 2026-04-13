import type { Database } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";

type MaintenanceTicket = Database["public"]["Tables"]["maintenance_tickets"]["Row"];

function getRpcClient() {
  return supabase as unknown as {
    rpc: <T>(fn: string, args: Record<string, unknown>) => Promise<{ data: T | null; error: { message: string } | null }>;
  };
}

export function isMaintenanceAssignmentPending(ticket: MaintenanceTicket | null | undefined) {
  return Boolean(
    ticket &&
      ticket.provider_id &&
      (ticket.quote_status ?? "pending") === "pending" &&
      ticket.status === "Prestataire assigné" &&
      !ticket.presta_accepts,
  );
}

export async function acceptMaintenanceAssignment(ticketId: string) {
  const { data, error } = await getRpcClient().rpc<MaintenanceTicket>("provider_accept_maintenance_assignment", {
    p_ticket_id: ticketId,
  });

  if (error || !data) {
    throw new Error(error?.message ?? "Impossible de confirmer la mission.");
  }

  return data;
}

export async function rejectMaintenanceAssignment(ticketId: string, reason = "Mission refusée par le prestataire") {
  const { data, error } = await getRpcClient().rpc<MaintenanceTicket>("provider_reject_maintenance_assignment", {
    p_ticket_id: ticketId,
    p_reason: reason,
  });

  if (error || !data) {
    throw new Error(error?.message ?? "Impossible de refuser la mission.");
  }

  return data;
}