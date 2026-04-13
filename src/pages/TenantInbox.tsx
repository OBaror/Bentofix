import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, Check, X } from "lucide-react";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

type NotificationRow = {
  id: string;
  recipient_email: string;
  sender_id: string;
  property_id: string;
  type: "invitation";
  status: "pending" | "accepted" | "declined";
  created_at: string;
};

type SenderProfile = {
  user_id: string;
  full_name: string | null;
};

type PropertyRow = {
  id: string;
  address: string | null;
  owner_id: string;
};

const statusLabel = {
  pending: "En attente",
  accepted: "Acceptée",
  declined: "Refusée",
} as const;

export default function TenantInbox() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [senderMap, setSenderMap] = useState<Record<string, string>>({});
  const [propertyMap, setPropertyMap] = useState<Record<string, PropertyRow>>({});
  const [actingId, setActingId] = useState<string | null>(null);

  const supabaseAny = supabase as unknown as {
    from: (table: string) => {
      select: (query: string) => {
        eq: (field: string, value: unknown) => {
          order: (field2: string, options?: { ascending?: boolean }) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
        };
      };
      update: (payload: Record<string, unknown>) => {
        eq: (field: string, value: unknown) => Promise<{ error: { message: string } | null }>;
      };
    };
  };

  const isTenant = profile?.role === "locataire" && profile?.role_text !== "provider";

  const loadInbox = useCallback(async () => {
    if (!user?.email) {
      setLoading(false);
      return;
    }

    const { data, error } = await supabaseAny
      .from("notifications")
      .select("id, recipient_email, sender_id, property_id, type, status, created_at")
      .eq("recipient_email", user.email.toLowerCase())
      .order("created_at", { ascending: false });

    if (error) {
      toast.error("Impossible de charger la messagerie: " + error.message);
      setNotifications([]);
      setLoading(false);
      return;
    }

    const rows = ((data ?? []) as NotificationRow[]).filter((n) => n.type === "invitation");
    setNotifications(rows);

    const senderIds = Array.from(new Set(rows.map((n) => n.sender_id)));
    const propertyIds = Array.from(new Set(rows.map((n) => n.property_id)));

    if (senderIds.length > 0) {
      const { data: senderData } = await supabase
        .from("profiles")
        .select("user_id, full_name")
        .in("user_id", senderIds);
      const map: Record<string, string> = {};
      (senderData as SenderProfile[] | null)?.forEach((row) => {
        map[row.user_id] = row.full_name || "Propriétaire";
      });
      setSenderMap(map);
    } else {
      setSenderMap({});
    }

    if (propertyIds.length > 0) {
      const { data: propertyData } = await supabase
        .from("properties")
        .select("id, address, owner_id")
        .in("id", propertyIds);
      const map: Record<string, PropertyRow> = {};
      (propertyData as PropertyRow[] | null)?.forEach((row) => {
        map[row.id] = row;
      });
      setPropertyMap(map);
    } else {
      setPropertyMap({});
    }

    setLoading(false);
  }, [supabaseAny, user?.email]);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  const pendingCount = useMemo(
    () => notifications.filter((n) => !n.status || n.status === "pending").length,
    [notifications],
  );

  const handleDecision = async (notification: NotificationRow, decision: "accepted" | "declined") => {
    if (!user?.id) return;
    setActingId(notification.id);

    const updateNotif = await supabaseAny
      .from("notifications")
      .update({ status: decision })
      .eq("id", notification.id);

    if (updateNotif.error) {
      toast.error("Impossible de mettre à jour la notification: " + updateNotif.error.message);
      setActingId(null);
      return;
    }

    if (decision === "accepted") {
      toast.success("Invitation acceptee. Le logement ne sera active qu'apres signature du bail et paiement de la caution.");
      setActingId(null);
      navigate("/tenant/applications");
      return;
    }

    toast.success("Invitation refusée.");
    setActingId(null);
    await loadInbox();
  };

  if (!isTenant) {
    return (
      <div className="p-4 md:p-8">
        <Card className="rounded-3xl border border-slate-100 bg-white p-6">
          <p className="text-sm text-slate-600">Cette messagerie est réservée aux locataires.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4 p-4 md:p-8">
      <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-sky-600" />
          <h1 className="text-2xl font-bold text-slate-900">Inbox locataire</h1>
          {pendingCount > 0 ? (
            <Badge className="rounded-full border-red-200 bg-red-50 text-red-600">{pendingCount} en attente</Badge>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-slate-600">Gerez vos invitations. L'activation du logement reste conditionnee au bail signe et a la caution payee.</p>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />
          ))}
        </div>
      ) : notifications.length === 0 ? (
        <Card className="rounded-3xl border border-slate-100 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Aucune notification.
        </Card>
      ) : (
        <div className="space-y-3">
          {notifications.map((notification) => {
            const senderName = senderMap[notification.sender_id] || "Propriétaire";
            const propertyAddress = propertyMap[notification.property_id]?.address || "adresse non renseignée";

            return (
              <Card key={notification.id} className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm">
                <p className="text-slate-900">
                  Le propriétaire <span className="font-semibold">{senderName}</span> souhaite vous lier au logement <span className="font-semibold">{propertyAddress}</span>.
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <Badge className="rounded-full border-slate-200 bg-slate-50 text-slate-700">{statusLabel[notification.status]}</Badge>
                  <span className="text-xs text-slate-500">{new Date(notification.created_at).toLocaleString("fr-FR")}</span>
                </div>

                {notification.status === "pending" ? (
                  <div className="mt-4 flex gap-2">
                    <Button
                      className="rounded-full bg-sky-600 px-5 text-white hover:bg-sky-700"
                      onClick={() => handleDecision(notification, "accepted")}
                      disabled={actingId === notification.id}
                    >
                      <Check className="mr-1 h-4 w-4" />
                      Accepter
                    </Button>
                    <Button
                      variant="outline"
                      className="rounded-full border-slate-200 bg-slate-100 px-5 text-slate-700 hover:bg-slate-200"
                      onClick={() => handleDecision(notification, "declined")}
                      disabled={actingId === notification.id}
                    >
                      <X className="mr-1 h-4 w-4" />
                      Refuser
                    </Button>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
