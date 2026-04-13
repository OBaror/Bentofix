import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export function useUnreadMessagesCount(userId?: string) {
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

  useEffect(() => {
    if (!userId) {
      setUnreadMessagesCount(0);
      return;
    }

    let mounted = true;

    const loadUnreadMessages = async () => {
      const { data: memberships, error: membershipsError } = await supabase
        .from("conversation_participants")
        .select("conversation_id")
        .eq("user_id", userId);

      if (membershipsError || !mounted) {
        return;
      }

      const conversationIds = Array.from(new Set((memberships || []).map((row) => row.conversation_id)));
      if (conversationIds.length === 0) {
        if (mounted) {
          setUnreadMessagesCount(0);
        }
        return;
      }

      const { count, error } = await supabase
        .from("direct_messages")
        .select("id", { count: "exact", head: true })
        .in("conversation_id", conversationIds)
        .neq("sender_id", userId)
        .eq("is_read", false);

      if (!error && mounted) {
        setUnreadMessagesCount(count ?? 0);
      }
    };

    void loadUnreadMessages();

    const channel = supabase
      .channel(`unread-dm:${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "direct_messages" }, () => {
        void loadUnreadMessages();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "direct_messages" }, () => {
        void loadUnreadMessages();
      })
      .subscribe();

    return () => {
      mounted = false;
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  return unreadMessagesCount;
}