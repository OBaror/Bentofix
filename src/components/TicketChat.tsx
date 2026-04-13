import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { markTicketAsRead } from "@/lib/ticketReadState";

type ChatMessage = {
  id: string;
  ticket_id: string;
  sender_id: string;
  content: string;
  created_at: string;
};

type TicketChatProps = {
  ticketId: string;
  currentUserId: string;
  ownerUserId?: string | null;
  providerUserId?: string | null;
};

const getFirstName = (fullName: string) => {
  const chunks = fullName.trim().split(/\s+/).filter(Boolean);
  return chunks[0] || fullName;
};

const getSenderRoleLabel = (
  senderId: string,
  ownerUserId?: string | null,
  providerUserId?: string | null
) => {
  if (ownerUserId && senderId === ownerUserId) return "Propriétaire";
  if (providerUserId && senderId === providerUserId) return "Prestataire";
  return null;
};

const getBubbleClass = (
  senderId: string,
  currentUserId: string,
  ownerUserId?: string | null,
  providerUserId?: string | null
) => {
  if (senderId === currentUserId) {
    return "rounded-br-sm bg-primary text-primary-foreground";
  }
  if (ownerUserId && senderId === ownerUserId) {
    return "rounded-bl-sm border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-100";
  }
  if (providerUserId && senderId === providerUserId) {
    return "rounded-bl-sm border border-orange-200 dark:border-orange-500/40 bg-orange-50 dark:bg-orange-950/50 text-orange-900 dark:text-orange-100";
  }
  return "rounded-bl-sm border border-sky-200 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-100";
};

export default function TicketChat({ ticketId, currentUserId, ownerUserId, providerUserId }: TicketChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [senderNames, setSenderNames] = useState<Record<string, string>>({});
  const [content, setContent] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);
  const senderNamesRef = useRef<Record<string, string>>({});

  const loadSenderNames = useCallback(async (senderIds: string[]) => {
    const unknown = senderIds.filter((id) => !senderNamesRef.current[id]);
    if (unknown.length === 0) {
      return;
    }

    const byUserId = await supabase
      .from("profiles")
      .select("user_id, full_name")
      .in("user_id", unknown);

    if (!byUserId.error && byUserId.data) {
      const updates: Record<string, string> = {};
      for (const row of byUserId.data) {
        updates[row.user_id] = getFirstName(row.full_name ?? row.user_id.slice(0, 8));
      }
      senderNamesRef.current = { ...senderNamesRef.current, ...updates };
      setSenderNames((prev) => ({ ...prev, ...updates }));
      return;
    }

    const byId = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", unknown);

    if (!byId.error && byId.data) {
      const updates: Record<string, string> = {};
      for (const row of byId.data as Array<{ id: string; full_name: string | null }>) {
        updates[row.id] = getFirstName(row.full_name ?? row.id.slice(0, 8));
      }
      senderNamesRef.current = { ...senderNamesRef.current, ...updates };
      setSenderNames((prev) => ({ ...prev, ...updates }));
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const loadInitial = async () => {
      const { data, error } = await supabase
        .from("ticket_messages" as never)
        .select("id, ticket_id, sender_id, content, created_at")
        .eq("ticket_id", ticketId)
        .order("created_at", { ascending: true });

      if (error) {
        if (error.code === "42P01") {
          setMessages([]);
        } else {
          toast.error("Impossible de charger le chat: " + error.message);
        }
        setLoading(false);
        return;
      }

      if (!mounted) {
        return;
      }

      const rows = ((data ?? []) as unknown) as ChatMessage[];
      setMessages(rows);
      await loadSenderNames(rows.map((m) => m.sender_id));
      setLoading(false);

      if (rows.length > 0) {
        const latest = rows[rows.length - 1];
        markTicketAsRead(ticketId, latest.created_at);
      }
    };

    loadInitial();

    return () => {
      mounted = false;
    };
  }, [loadSenderNames, ticketId]);

  useEffect(() => {
    const channel = supabase
      .channel(`ticket-chat-${ticketId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "ticket_messages",
          filter: `ticket_id=eq.${ticketId}`,
        },
        async (payload) => {
          const incoming = payload.new as ChatMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) {
              return prev;
            }
            return [...prev, incoming];
          });

          await loadSenderNames([incoming.sender_id]);
          markTicketAsRead(ticketId, incoming.created_at);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadSenderNames, ticketId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });

    if (messages.length > 0) {
      const latest = messages[messages.length - 1];
      markTicketAsRead(ticketId, latest.created_at);
    }
  }, [messages, ticketId]);

  const sendMessage = async () => {
    if (!content.trim()) {
      return;
    }

    setSending(true);
    const { error } = await supabase.from("ticket_messages" as never).insert({
      ticket_id: ticketId,
      sender_id: currentUserId,
      content: content.trim(),
    } as never);

    if (error) {
      if (error.code === "42P01") {
        toast.error("Le chat n'est pas encore actif. Exécutez la migration SQL ticket_messages.");
      } else {
        toast.error("Impossible d'envoyer le message: " + error.message);
      }
    } else {
      setContent("");
    }

    setSending(false);
  };

  const emptyState = useMemo(
    () => (
      <p className="py-8 text-center text-sm text-muted-foreground">
        Aucun message pour l'instant. Écrivez le premier message ci-dessous.
      </p>
    ),
    []
  );

  return (
    <section className="flex h-[58vh] flex-col rounded-2xl border border-border bg-card p-3 md:p-4">
      <div className="mb-3 flex-1 space-y-3 overflow-y-auto pr-1">
        {loading ? (
          <div className="space-y-2">
            <div className="h-14 animate-pulse rounded-xl bg-muted/50" />
            <div className="h-14 animate-pulse rounded-xl bg-muted/50" />
          </div>
        ) : messages.length === 0 ? (
          emptyState
        ) : (
          messages.map((msg) => {
            const isMe = msg.sender_id === currentUserId;
            const sender = senderNames[msg.sender_id] ?? msg.sender_id.slice(0, 8);
            const roleLabel = !isMe ? getSenderRoleLabel(msg.sender_id, ownerUserId, providerUserId) : null;
            const time = new Date(msg.created_at).toLocaleTimeString("fr-FR", {
              hour: "2-digit",
              minute: "2-digit",
            });

            return (
              <div key={msg.id} className={`flex flex-col gap-1 ${isMe ? "items-end" : "items-start"}`}>
                <span className="px-1 text-[11px] text-muted-foreground">
                  {sender}{roleLabel ? ` · ${roleLabel}` : ""} • {time}
                </span>
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${getBubbleClass(
                    msg.sender_id,
                    currentUserId,
                    ownerUserId,
                    providerUserId
                  )}`}
                >
                  {msg.content}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <div className="mt-2 flex items-end gap-2 border-t border-border pt-3">
        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Écrivez votre message..."
          className="min-h-[44px] resize-none rounded-xl"
          rows={1}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              sendMessage();
            }
          }}
        />

        <Button
          onClick={sendMessage}
          disabled={sending || !content.trim()}
          className="h-11 w-11 shrink-0 rounded-xl"
          size="icon"
          title="Envoyer"
        >
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </section>
  );
}
