/**
 * EXAMPLE PAGE: Complete Ticket Lifecycle Integration
 * 
 * This page demonstrates how to integrate all ticket lifecycle components
 * and utilities into a complete working page.
 * 
 * Use this as a template for tenant and owner pages:
 * - /tickets/create → CreateTicketForm
 * - /owner/tickets → OwnerTicketDashboard
 * - /marketplace → Wrapped in TicketGatekeeper
 */

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/useAuth';
import { useToast } from '@/hooks/use-toast';

// Import the new components
import { TicketGatekeeper, useCanSearchProviders } from '@/components/TicketGatekeeper';
import { OwnerTicketDashboard } from '@/components/OwnerTicketDashboard';
import { CreateTicketForm } from '@/components/CreateTicketForm';

// Import utilities
import type { Database } from '@/integrations/supabase/types';
import {
  getUserOpenTickets,
  subscribeToUserTickets,
  getStatusLabel,
  getStatusColorClass,
  formatDateFR,
} from '@/lib/ticketLifecycleUtils';

type Ticket = Database['public']['Tables']['tickets']['Row'];

/**
 * EXAMPLE 1: Tenant Pages with Gatekeeper
 * 
 * Shows how to use TicketGatekeeper to protect marketplace/provider search
 */
export function TenantMarketplacePageExample() {
  const { user, profile } = useAuth();
  const { canSearch, isChecking } = useCanSearchProviders(user?.id);

  if (isChecking) {
    return <div className="p-6 text-center">Vérification de l'accès...</div>;
  }

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-3xl font-bold">Marketplace Prestataires</h1>

      {/* The Gatekeeper: Content inside is hidden until user has open ticket */}
      <TicketGatekeeper onBlocked={() => console.log('User blocked from marketplace')}>
        <div className="bg-white p-6 rounded-lg border">
          <h2 className="text-2xl font-semibold mb-4">Trouver un Prestataire</h2>
          
          {/* Your marketplace content here */}
          {canSearch ? (
            <div className="space-y-4">
              <p className="text-gray-600">
                ✅ Vous pouvez maintenant chercher un prestataire
              </p>
              {/* 
                Add your provider listing, search, and booking components here
                Example: <ProviderSearch /> <ProviderList /> <BookingForm />
              */}
            </div>
          ) : (
            <p className="text-yellow-700 bg-yellow-50 p-4 rounded">
              Veuillez créer un ticket d'abord
            </p>
          )}
        </div>
      </TicketGatekeeper>

      {/* Also show quick link to create ticket */}
      {!canSearch && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-6 text-center">
          <h3 className="font-semibold text-blue-900 mb-2">
            Commencer par créer un ticket
          </h3>
          <p className="text-blue-700 mb-4">
            Décrivez votre problème et créez un ticket pour accéder à la marketplace
          </p>
          <a
            href="/tickets/create"
            className="inline-block px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
          >
            Créer un Ticket
          </a>
        </div>
      )}
    </div>
  );
}

/**
 * EXAMPLE 2: Tenant Ticket Creation Page
 * 
 * Shows how to integrate CreateTicketForm
 */
export function TenantCreateTicketPageExample() {
  return (
    <div>
      <CreateTicketForm />
    </div>
  );
}

/**
 * EXAMPLE 3: Owner Dashboard Page
 * 
 * Shows how to integrate OwnerTicketDashboard with additional context
 */
export function OwnerTicketDashboardPageExample() {
  const { profile } = useAuth();
  const [stats, setStats] = useState({
    totalTickets: 0,
    pendingValidation: 0,
    activeTickets: 0,
  });

  return (
    <div className="space-y-6">
      {/* Optional: Additional owner context/header */}
      <div className="bg-gradient-to-r from-blue-600 to-blue-700 text-white p-6 rounded-lg">
        <h1 className="text-2xl font-bold">Tableau de Bord Propriétaire</h1>
        <p className="mt-2">
          Gérez tous les tickets signalés sur vos biens immobiliers
        </p>
      </div>

      {/* The main dashboard component */}
      <OwnerTicketDashboard />

      {/* Optional: Additional information */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <InfoCard
          title="À Valider"
          description="Tickets nécessitant votre approbation de budget"
          icon="🟠"
        />
        <InfoCard
          title="Statuts Automatiques"
          description="Les statuts changent automatiquement à chaque étape"
          icon="⚙️"
        />
        <InfoCard
          title="Notifications Temps Réel"
          description="Recevez des notifications à chaque changement important"
          icon="🔔"
        />
      </div>
    </div>
  );
}

/**
 * EXAMPLE 4: Tenant Ticket List Page
 * 
 * Shows how to display tenant's tickets with real-time updates
 */
export function TenantTicketsPageExample() {
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!user?.id) return;

    // Load tickets
    const loadTickets = async () => {
      try {
        const data = await getUserOpenTickets(user.id);
        setTickets(data as Ticket[]);
      } catch (err) {
        toast({
          title: 'Erreur',
          description: 'Impossible de charger les tickets',
          variant: 'destructive',
        });
      } finally {
        setIsLoading(false);
      }
    };

    loadTickets();

    // Subscribe to real-time updates
    const unsubscribe = subscribeToUserTickets(user.id, () => {
      loadTickets();
    });

    return () => {
      unsubscribe();
    };
  }, [user?.id, toast]);

  if (isLoading) {
    return <div className="p-6 text-center">Chargement...</div>;
  }

  return (
    <div className="space-y-6 p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Mes Tickets</h1>
        <a
          href="/tickets/create"
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
        >
          + Nouveau Ticket
        </a>
      </div>

      {tickets.length === 0 ? (
        <div className="text-center py-12 bg-gray-50 rounded-lg">
          <p className="text-gray-600">Aucun ticket signalé</p>
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((ticket) => (
            <TicketRow key={ticket.id} ticket={ticket} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Sub-component: Ticket Row
 */
function TicketRow({ ticket }: { ticket: Ticket }) {
  const statusLabel = getStatusLabel(ticket.status);
  const colorClass = getStatusColorClass(ticket.status);
  const daysOld = Math.floor(
    (Date.now() - new Date(ticket.created_at).getTime()) / (1000 * 60 * 60 * 24)
  );

  return (
    <div
      onClick={() => {}}
      className="border rounded-lg p-4 hover:border-blue-500 cursor-pointer transition bg-white"
    >
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-semibold text-gray-900">{ticket.title}</h3>
        <span className={`px-3 py-1 rounded-full text-sm font-medium border ${colorClass}`}>
          {statusLabel}
        </span>
      </div>
      <p className="text-sm text-gray-600 mb-3">{ticket.description}</p>
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>
          {ticket.category} • Créé il y a {daysOld} jour{daysOld !== 1 ? 's' : ''}
        </span>
        <a href={`/tickets/${ticket.id}`} className="text-blue-600 hover:underline">
          Voir détails →
        </a>
      </div>
    </div>
  );
}

/**
 * Sub-component: Info Card
 */
function InfoCard({
  title,
  description,
  icon,
}: {
  title: string;
  description: string;
  icon: string;
}) {
  return (
    <div className="bg-white p-4 rounded-lg border">
      <div className="text-3xl mb-2">{icon}</div>
      <h3 className="font-semibold text-gray-900">{title}</h3>
      <p className="text-sm text-gray-600 mt-1">{description}</p>
    </div>
  );
}

// ============================================================================
// EXAMPLE 5: Advanced - Custom Hook for Ticket Management
// ============================================================================

/**
 * Custom hook to manage ticket state with real-time updates
 * 
 * Usage:
 * const { tickets, openTickets, loading } = useTicketManagement(userId);
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useTicketManagement(userId: string | undefined) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [openTickets, setOpenTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }

    const loadTickets = async () => {
      try {
        const allTickets = await getUserOpenTickets(userId);
        setOpenTickets(allTickets);
      } catch (err) {
        console.error('Error loading tickets:', err);
      } finally {
        setLoading(false);
      }
    };

    loadTickets();

    const unsubscribe = subscribeToUserTickets(userId, () => {
      loadTickets();
    });

    return () => unsubscribe();
  }, [userId]);

  return {
    tickets,
    openTickets,
    loading,
    hasOpenTickets: openTickets.length > 0,
    ticketCount: tickets.length,
  };
}

// ============================================================================
// EXAMPLE 6: Integration with Existing Components
// ============================================================================

/**
 * Example of how to protect an existing component with Gatekeeper
 * 
 * Before:
 * <ProviderMarketplace />
 * 
 * After:
 * <TicketGatekeeper>
 *   <ProviderMarketplace />
 * </TicketGatekeeper>
 * 
 * This prevents users from accessing the marketplace until they have
 * created and opened a ticket.
 */
export function ProtectedChildrenExample() {
  return (
    <TicketGatekeeper>
      {/* Any content inside is hidden until user has open ticket */}
      <div className="p-6">
        <h2>Rechercher un Prestataire</h2>
        <p>Cet contenu est protégé par le gatekeeper</p>
        {/* Your existing provider search component */}
      </div>
    </TicketGatekeeper>
  );
}

// ============================================================================
// INTEGRATION CHECKLIST FOR DEVELOPERS
// ============================================================================

/**
 * TODO: Integration Steps
 * 
 * 1. DATABASE
 *    - [ ] Run migration: 20260328150000_ticket_lifecycle_automation.sql
 *    - [ ] Run migration: 20260328160000_role_enum_and_notifications.sql
 *    - [ ] Verify tables in Supabase Studio
 * 
 * 2. COMPONENTS
 *    - [ ] Copy TicketGatekeeper.tsx to src/components/
 *    - [ ] Copy OwnerTicketDashboard.tsx to src/components/
 *    - [ ] Copy CreateTicketForm.tsx to src/components/
 *    - [ ] Copy ticketLifecycleUtils.ts to src/lib/
 * 
 * 3. PAGES & ROUTING
 *    - [ ] Create /tickets/create page → Use <CreateTicketForm />
 *    - [ ] Create /owner/tickets page → Use <OwnerTicketDashboard />
 *    - [ ] Create /tickets/list page → Use <TenantTicketsPageExample />
 *    - [ ] Wrap marketplace with <TicketGatekeeper>
 *    - [ ] Add routes to Router/App.tsx
 * 
 * 4. TESTING (E2E)
 *    - [ ] Tenant creates ticket → status becomes 'ouvert'
 *    - [ ] Gatekeeper unlocks → can search providers
 *    - [ ] Tenant books provider → status becomes 'en_attente_devis'
 *    - [ ] Provider sends quote → status determined (auto-billing)
 *    - [ ] Owner validates → status becomes 'en_cours'
 *    - [ ] Verify ticket_history is populated
 *    - [ ] Verify notifications sent
 * 
 * 5. STYLING
 *    - [ ] Match colors to design system
 *    - [ ] Test responsive design (mobile)
 *    - [ ] Test dark mode (if needed)
 * 
 * 6. DEPLOYMENT
 *    - [ ] Deploy migrations to production DB
 *    - [ ] Deploy React components
 *    - [ ] Deploy pages & routing
 *    - [ ] Monitor logs for errors
 *    - [ ] Test in production environment
 */
