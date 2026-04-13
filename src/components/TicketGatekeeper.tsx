import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { AlertCircle, Lock } from 'lucide-react';

interface GatekeeperProps {
  children: React.ReactNode;
  onBlocked?: () => void;
}

/**
 * Gatekeeper Component
 * 
 * Enforces the rule: Users must create/select a ticket before they can search for providers
 * 
 * Features:
 * - Checks if user has any open tickets
 * - If no tickets: shows alert and disables children with visual lock indicator
 * - If has tickets: renders children normally
 * - Real-time subscription to changes
 */
export function TicketGatekeeper({ children, onBlocked }: GatekeeperProps) {
  const { user } = useAuth();
  const [canAccess, setCanAccess] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setIsLoading(false);
      setCanAccess(false);
      return;
    }

    // Check if user has open Bento-Tickets
    const checkTicketAccess = async () => {
      try {
        const { count, error } = await (supabase as any)
          .from('maintenance_tickets')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', user.id)
          .in('status', ['Ouvert', 'RDV Fixé', 'Devis à Valider']);

        if (error) {
          console.error('Error checking ticket access:', error);
          setCanAccess(false);
        } else {
          const hasOpenTickets = (count ?? 0) > 0;
          setCanAccess(hasOpenTickets);
          
          if (!hasOpenTickets && onBlocked) {
            onBlocked();
          }
        }
      } catch (err) {
        console.error('Unexpected error:', err);
        setCanAccess(false);
      } finally {
        setIsLoading(false);
      }
    };

    checkTicketAccess();

    // Subscribe to maintenance ticket changes (realtime)
    const subscription = supabase
      .channel(`tickets-user-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'maintenance_tickets',
          filter: `tenant_id=eq.${user.id}`,
        },
        () => {
          // Re-check on any ticket change
          checkTicketAccess();
        }
      )
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  }, [user, onBlocked]);

  if (isLoading) {
    return <div className="animate-pulse">{children}</div>;
  }

  if (!canAccess) {
    return (
      <div className="space-y-4">
        <div className="relative">
          {/* Disabled overlay */}
          <div className="absolute inset-0 bg-black/20 rounded-lg backdrop-blur-sm z-10 flex items-center justify-center">
            <div className="flex flex-col items-center gap-2 text-white">
              <Lock className="w-6 h-6" />
              <span className="text-sm font-medium">Créer un ticket d'abord</span>
            </div>
          </div>
          
          {/* Faded content */}
          <div className="opacity-50 pointer-events-none">
            {children}
          </div>
        </div>

        {/* Alert message */}
        <div className="flex gap-3 p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <AlertCircle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <h3 className="font-semibold text-blue-900">Étape requise</h3>
            <p className="text-sm text-blue-700 mt-1">
              Vous devez d'abord signaler un problème en créant un Bento-Ticket.
              Une fois le ticket ouvert, la réservation prestataire est déverrouillée.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

/**
 * Hook: Check if user can search providers
 * 
 * Returns true if user has at least one open ticket
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useCanSearchProviders(userId: string | undefined) {
  const [canSearch, setCanSearch] = useState(false);
  const [isChecking, setIsChecking] = useState(true);

  useEffect(() => {
    if (!userId) {
      setIsChecking(false);
      return;
    }

    const checkAccess = async () => {
      try {
        // Query RPC function for validation
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { count, error } = await (supabase as any)
          .from('maintenance_tickets')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', userId)
          .in('status', ['Ouvert', 'RDV Fixé', 'Devis à Valider']);

        if (error) {
          console.error('Error checking provider search access:', error);
          setCanSearch(false);
        } else {
          setCanSearch((count ?? 0) > 0);
        }
      } catch (err) {
        console.error('Unexpected error:', err);
        setCanSearch(false);
      } finally {
        setIsChecking(false);
      }
    };

    checkAccess();

    // Set up subscription for real-time updates
    const subscription = supabase
      .channel(`provider-search-access-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'maintenance_tickets',
          filter: `tenant_id=eq.${userId}`,
        },
        () => {
          checkAccess();
        }
      )
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  }, [userId]);

  return { canSearch, isChecking };
}
