import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/useAuth';
import { supabase } from '@/integrations/supabase/client';
import {
  AlertCircle,
  CheckCircle,
  Clock,
  DollarSign,
  Eye,
  Filter,
  RefreshCw,
  User,
} from 'lucide-react';

interface TicketItem {
  id: string;
  title: string;
  description: string | null;
  status: string;
  category: string;
  is_emergency: boolean;
  billing_party: string | null;
  requires_owner_validation: boolean;
  property_title: string | null;
  property_address: string | null;
  tenant_name: string | null;
  tenant_phone: string | null;
  provider_name: string | null;
  created_at: string;
  status_changed_at: string | null;
}

type StatusFilter = 'all' | 'pending' | 'validation' | 'active' | 'completed';

const STATUS_LABELS: Record<string, string> = {
  ouvert: '🔵 Signalé',
  assigne: '🟡 Assigné',
  en_attente_devis: '🟡 En Attente Devis',
  validation_requise: '🟠 Validation Requise',
  en_cours: '🟢 En Cours',
  resolu: '✅ Résolu',
  annule: '❌ Annulé',
};

const STATUS_COLORS: Record<string, string> = {
  ouvert: 'bg-blue-100 text-blue-800 border-blue-300',
  assigne: 'bg-yellow-100 text-yellow-800 border-yellow-300',
  en_attente_devis: 'bg-yellow-100 text-yellow-800 border-yellow-300',
  validation_requise: 'bg-orange-100 text-orange-800 border-orange-300',
  en_cours: 'bg-green-100 text-green-800 border-green-300',
  resolu: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  annule: 'bg-gray-100 text-gray-800 border-gray-300',
};

export function OwnerTicketDashboard() {
  const { user } = useAuth();
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [selectedTicket, setSelectedTicket] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Fetch all tickets for owner's properties
  const fetchTickets = useCallback(async () => {
    try {
      if (!user?.id) {
        setTickets([]);
        return;
      }

      // Get properties owned by this user
      const { data: properties } = await supabase
        .from('properties')
        .select('id')
        .eq('owner_id', user.id);

      if (!properties?.length) {
        setTickets([]);
        return;
      }

      const propertyIds = properties.map((p) => p.id);

      // Fetch tickets in live view (status NOT completed/cancelled)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from('owner_dashboard_tickets')
        .select('*')
        .in('property_id', propertyIds)
        .order('status_changed_at', { ascending: false });

      if (error) {
        console.error('Error fetching owner tickets:', error);
      } else {
        setTickets(((data as TicketItem[] | null) ?? []));
      }
    } catch (err) {
      console.error('Unexpected error:', err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [user?.id]);

  useEffect(() => {
    fetchTickets();

    // Real-time subscription to ticket changes
    const subscription = supabase
      .channel('owner-dashboard')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'owner_dashboard_tickets',
        },
        () => {
          fetchTickets();
        }
      )
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  }, [fetchTickets]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchTickets();
  };

  const handleValidateBudget = async (ticketId: string, approved: boolean) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).rpc('owner_approve_budget', {
        p_ticket_id: ticketId,
        p_approved: approved,
        p_reason: approved ? 'Budget approuvé' : 'Budget rejeté',
      });

      if (error) {
        console.error('Error updating budget:', error);
        alert('Erreur lors de la mise à jour');
      } else {
        await fetchTickets();
      }
    } catch (err) {
      console.error('Unexpected error:', err);
    }
  };

  // Filter tickets
  const filteredTickets = tickets.filter((ticket) => {
    if (filter === 'all') return true;
    if (filter === 'pending') return ticket.status === 'ouvert';
    if (filter === 'validation') return ticket.requires_owner_validation;
    if (filter === 'active') return !['resolu', 'annule'].includes(ticket.status);
    if (filter === 'completed')
      return ['resolu', 'annule'].includes(ticket.status);
    return true;
  });

  if (isLoading) {
    return (
      <div className="space-y-4 p-6">
        <div className="animate-pulse space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-gray-200 rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Gestion des Tickets</h1>
          <p className="text-gray-600 mt-1">
            Suivi en temps réel de tous les tickets signalés
          </p>
        </div>
        <button
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          Actualiser
        </button>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard
          label="À Signaler"
          count={tickets.filter((t) => t.status === 'ouvert').length}
          icon={AlertCircle}
          color="blue"
        />
        <StatCard
          label="Validations"
          count={tickets.filter((t) => t.requires_owner_validation).length}
          icon={DollarSign}
          color="orange"
        />
        <StatCard
          label="En Cours"
          count={tickets.filter((t) => t.status === 'en_cours').length}
          icon={Clock}
          color="green"
        />
        <StatCard
          label="Tous les Tickets"
          count={tickets.length}
          icon={Eye}
          color="gray"
        />
      </div>

      {/* Filter Bar */}
      <div className="flex gap-2 flex-wrap">
        {(['all', 'pending', 'validation', 'active', 'completed'] as StatusFilter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-4 py-2 rounded-full font-medium transition ${
              filter === f
                ? 'bg-blue-600 text-white'
                : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
            }`}
          >
            {f === 'all'
              ? 'Tous'
              : f === 'pending'
                ? 'Signalés'
                : f === 'validation'
                  ? 'À Valider'
                  : f === 'active'
                    ? 'Actifs'
                    : 'Fermés'}
          </button>
        ))}
      </div>

      {/* Tickets List */}
      {filteredTickets.length === 0 ? (
        <div className="text-center py-12 bg-gray-50 rounded-lg">
          <Eye className="w-12 h-12 text-gray-400 mx-auto mb-4" />
          <h3 className="text-gray-700 font-semibold">Aucun ticket</h3>
          <p className="text-gray-600">Aucun ticket ne correspond à ce filtre</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTickets.map((ticket) => (
            <TicketCard
              key={ticket.id}
              ticket={ticket}
              isSelected={selectedTicket === ticket.id}
              onSelect={() =>
                setSelectedTicket(selectedTicket === ticket.id ? null : ticket.id)
              }
              onValidate={handleValidateBudget}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Stat Card Component
 */
interface StatCardProps {
  label: string;
  count: number;
  icon: React.ComponentType<{ className?: string }>;
  color: 'blue' | 'orange' | 'green' | 'gray';
}

function StatCard({ label, count, icon: Icon, color }: StatCardProps) {
  const bgClass = {
    blue: 'bg-blue-50',
    orange: 'bg-orange-50',
    green: 'bg-green-50',
    gray: 'bg-gray-50',
  }[color];

  const iconClass = {
    blue: 'text-blue-600',
    orange: 'text-orange-600',
    green: 'text-green-600',
    gray: 'text-gray-600',
  }[color];

  return (
    <div className={`${bgClass} p-4 rounded-lg border`}>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-gray-600">{label}</p>
          <p className="text-2xl font-bold mt-1">{count}</p>
        </div>
        <Icon className={`w-8 h-8 ${iconClass}`} />
      </div>
    </div>
  );
}

/**
 * Ticket Card Component
 */
interface TicketCardProps {
  ticket: TicketItem;
  isSelected: boolean;
  onSelect: () => void;
  onValidate: (ticketId: string, approved: boolean) => void;
}

function TicketCard({ ticket, isSelected, onSelect, onValidate }: TicketCardProps) {
  const statusLabel = STATUS_LABELS[ticket.status] || ticket.status;
  const statusColorClass = STATUS_COLORS[ticket.status] || 'bg-gray-100';

  const getUrgencyIcon = (isEmergency: boolean) => {
    return isEmergency ? '🚨' : '📋';
  };

  return (
    <div
      onClick={onSelect}
      className={`border rounded-lg overflow-hidden cursor-pointer transition ${
        isSelected ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'
      }`}
    >
      {/* Card Header */}
      <div className="p-4 bg-white">
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <h3 className="font-semibold text-gray-900">
              {getUrgencyIcon(ticket.is_emergency)} {ticket.title}
            </h3>
            <p className="text-sm text-gray-600 mt-1">{ticket.property_title}</p>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-sm font-medium border whitespace-nowrap ml-4 ${statusColorClass}`}
          >
            {statusLabel}
          </span>
        </div>
      </div>

      {/* Expanded Details */}
      {isSelected && (
        <div className="border-t bg-gray-50 p-4 space-y-4">
          {/* Description */}
          {ticket.description && (
            <div>
              <h4 className="text-sm font-semibold text-gray-700 mb-1">Description</h4>
              <p className="text-sm text-gray-600">{ticket.description}</p>
            </div>
          )}

          {/* Tenant Info */}
          <div className="bg-white p-3 rounded border border-gray-200">
            <div className="flex items-center gap-2 mb-2">
              <User className="w-4 h-4 text-gray-600" />
              <h4 className="text-sm font-semibold text-gray-700">Locataire</h4>
            </div>
            <p className="text-sm text-gray-600">
              {ticket.tenant_name || 'Inconnu'}
              {ticket.tenant_phone && ` • ${ticket.tenant_phone}`}
            </p>
          </div>

          {/* Provider Info (if assigned) */}
          {ticket.provider_name && (
            <div className="bg-white p-3 rounded border border-gray-200">
              <div className="flex items-center gap-2 mb-2">
                <User className="w-4 h-4 text-gray-600" />
                <h4 className="text-sm font-semibold text-gray-700">Prestataire Assigné</h4>
              </div>
              <p className="text-sm text-gray-600">{ticket.provider_name}</p>
            </div>
          )}

          {/* Billing Info */}
          {ticket.billing_party && (
            <div className="bg-white p-3 rounded border border-gray-200">
              <div className="flex items-center gap-2 mb-2">
                <DollarSign className="w-4 h-4 text-gray-600" />
                <h4 className="text-sm font-semibold text-gray-700">Facturation</h4>
              </div>
              <p className="text-sm text-gray-600">
                À charge du{' '}
                {ticket.billing_party === 'proprietaire' ? 'propriétaire' : 'locataire'}
              </p>
            </div>
          )}

          {/* Validation Required */}
          {ticket.requires_owner_validation && (
            <div className="bg-orange-50 border border-orange-200 rounded p-4">
              <h4 className="font-semibold text-orange-900 mb-3">
                Validation du Budget Requise
              </h4>
              <p className="text-sm text-orange-800 mb-4">
                Le devis est prêt et requiert votre approbation avant de procéder.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => onValidate(ticket.id, true)}
                  className="flex-1 px-4 py-2 bg-green-600 text-white rounded font-medium hover:bg-green-700 flex items-center justify-center gap-2"
                >
                  <CheckCircle className="w-4 h-4" />
                  Approuver
                </button>
                <button
                  onClick={() => onValidate(ticket.id, false)}
                  className="flex-1 px-4 py-2 bg-red-600 text-white rounded font-medium hover:bg-red-700"
                >
                  Rejeter
                </button>
              </div>
            </div>
          )}

          {/* Timeline */}
          <div className="bg-white p-3 rounded border border-gray-200 text-xs text-gray-600">
            <div className="space-y-1">
              <p>
                <strong>Créé:</strong> {new Date(ticket.created_at).toLocaleDateString()}
              </p>
              {ticket.status_changed_at && (
                <p>
                  <strong>Dernière modification:</strong>{' '}
                  {new Date(ticket.status_changed_at).toLocaleDateString()}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
