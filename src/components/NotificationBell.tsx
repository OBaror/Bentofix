import { useCallback, useEffect, useMemo, useState } from "react";
import { Bell } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/useAuth";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";

type RawNotification = {
  id: string;
  user_id?: string | null;
  recipient_email?: string | null;
  title?: string | null;
  message?: string | null;
  type?: string | null;
  link?: string | null;
  is_read?: boolean | null;
  status?: string | null;
  created_at?: string | null;
};

type NotificationItem = {
  id: string;
  title: string;
  message: string;
  type: string;
  link: string;
  isRead: boolean;
  createdAt: string;
};

const roleTitleFallback: Record<string, Record<string, string>> = {
  locataire: {
    invitation: "Nouvelle invitation recue",
    ticket: "Ticket mis a jour",
    chat: "Le prestataire arrive",
    application: "Mise a jour candidature",
    finance: "Nouvelle facture recue",
    systeme: "Information systeme",
  },
  proprietaire: {
    invitation: "Signalement recu",
    ticket: "Nouveau ticket cree",
    chat: "Le prestataire a termine",
    application: "Nouvelle candidature recue",
    finance: "Nouveau document financier",
    systeme: "Information systeme",
  },
  provider: {
    invitation: "Nouvelle mission assignee",
    ticket: "Mission mise a jour",
    chat: "Nouveau message client",
    application: "Mise a jour candidature",
    finance: "Paiement / facture",
    systeme: "Information systeme",
  },
  admin: {
    invitation: "Signalement plateforme",
    ticket: "Nouveau bug reporte",
    chat: "Alerte moderation",
    application: "Alerte candidature",
    finance: "Alerte finance",
    systeme: "Information systeme",
  },
};

function normalizeType(value?: string | null): string {
  const v = (value || "systeme").toLowerCase();
  if (v === "system") return "systeme";
  return v;
}

function fallbackLink(roleKey: string, type: string): string {
  if (roleKey === "admin") return "/admin";
  if (roleKey === "provider") return type === "chat" ? "/provider" : "/tickets";
  if (roleKey === "proprietaire") return type === "invitation" ? "/reports" : "/tickets";
  return type === "invitation" ? "/inbox" : "/tickets";
}

function toRoleKey(profileRole: string | null | undefined, profileRoleText: string | null | undefined): string {
  if (profileRoleText === "admin" || profileRole === "admin") return "admin";
  if (profileRoleText === "provider") return "provider";
  if (profileRole === "proprietaire") return "proprietaire";
  return "locataire";
}

export function NotificationBell() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);

  const roleKey = toRoleKey(profile?.role as unknown as string, profile?.role_text || null);

  const mapNotification = useCallback((raw: RawNotification): NotificationItem | null => {
    if (!raw.id) return null;

    const type = normalizeType(raw.type);
    const roleMap = roleTitleFallback[roleKey] || roleTitleFallback.locataire;
    const title = raw.title || roleMap[type] || "Notification";
    const message = raw.message || "Vous avez une nouvelle notification.";
    const link = raw.link || fallbackLink(roleKey, type);
    const isRead = typeof raw.is_read === "boolean" ? raw.is_read : raw.status !== "pending";

    return {
      id: raw.id,
      title,
      message,
      type,
      link,
      isRead,
      createdAt: raw.created_at || new Date().toISOString(),
    };
  }, [roleKey]);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!user) {
        setItems([]);
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(40);

      if (!active) return;

      if (error) {
        setItems([]);
        setLoading(false);
        return;
      }

      const email = user.email?.toLowerCase();
      const filtered = ((data || []) as RawNotification[]).filter((row) => {
        const recipientEmail = row.recipient_email?.toLowerCase();
        return row.user_id === user.id || (!!email && recipientEmail === email);
      });

      const normalized = filtered
        .map(mapNotification)
        .filter((row): row is NotificationItem => row !== null);

      setItems(normalized);
      setLoading(false);
    };

    load();

    const channel = supabase
      .channel(`notifications:${user?.id || "anonymous"}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, (payload) => {
        if (!user) return;

        const row = payload.new as RawNotification;
        const email = user.email?.toLowerCase();
        const recipientEmail = row.recipient_email?.toLowerCase();
        if (row.user_id !== user.id && (!email || recipientEmail !== email)) return;

        const normalized = mapNotification(row);
        if (!normalized) return;

        setItems((prev) => {
          if (prev.some((item) => item.id === normalized.id)) return prev;
          return [normalized, ...prev];
        });
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications" }, (payload) => {
        const row = payload.new as RawNotification;
        const normalized = mapNotification(row);
        if (!normalized) return;
        setItems((prev) => prev.map((item) => (item.id === normalized.id ? normalized : item)));
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [mapNotification, user]);

  const unreadCount = useMemo(() => items.filter((item) => !item.isRead).length, [items]);

  const markAllAsRead = async () => {
    const unreadIds = items.filter((item) => !item.isRead).map((item) => item.id);
    if (unreadIds.length === 0) return;

    setMarkingAll(true);
    const { error } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .in("id", unreadIds);

    if (!error) {
      setItems((prev) => prev.map((item) => ({ ...item, isRead: true })));
    }
    setMarkingAll(false);
  };

  const openNotification = async (item: NotificationItem) => {
    if (!item.isRead) {
      await supabase.from("notifications").update({ is_read: true }).eq("id", item.id);
      setItems((prev) => prev.map((row) => (row.id === item.id ? { ...row, isRead: true } : row)));
    }
    navigate(item.link);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative h-9 w-9 rounded-full border border-border/70 bg-background/95 text-foreground shadow-sm hover:bg-accent hover:text-accent-foreground">
          <Bell className="h-4.5 w-4.5" />
          {unreadCount > 0 ? (
            <>
              <span className="absolute right-1.5 top-1.5 inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
              <span className="absolute right-1.5 top-1.5 inline-flex h-2.5 w-2.5 animate-ping rounded-full bg-red-400" />
            </>
          ) : null}
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" sideOffset={10} className="w-[360px] rounded-2xl border border-border bg-popover p-0 text-popover-foreground shadow-xl">
        <div className="border-b border-border px-4 py-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">Notifications</h3>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 rounded-lg px-2 text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                onClick={markAllAsRead}
                disabled={markingAll || unreadCount === 0}
              >
                Tout marquer comme lu
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 rounded-lg px-2 text-xs text-blue-600 hover:bg-blue-50"
                onClick={() => {
                  navigate("/notifications");
                }}
              >
                Voir tout →
              </Button>
            </div>
          </div>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-3">
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-muted" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-border bg-muted/40 px-4 py-8 text-center">
              <p className="text-sm text-muted-foreground">Tout est calme ici 🌿</p>
            </div>
          ) : (
            <div className="space-y-2">
              {items.map((item) => (
                <button
                  key={item.id}
                  onClick={() => openNotification(item)}
                  className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                    item.isRead
                      ? "border-border bg-muted/35"
                      : "border-border bg-card shadow-sm hover:bg-accent/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-semibold text-foreground">{item.title}</p>
                    {!item.isRead ? <span className="mt-1 h-2 w-2 rounded-full bg-red-500" /> : null}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{item.message}</p>
                  <p className="mt-2 text-[11px] text-muted-foreground">{new Date(item.createdAt).toLocaleString("fr-FR")}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
