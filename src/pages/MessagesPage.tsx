import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2, Search, Send, Wrench } from "lucide-react";
import { useAuth } from "@/lib/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getOrCreateDirectConversation } from "@/lib/directMessages";
import { toast } from "sonner";

type Conversation = {
  id: string;
  created_at: string;
  last_message_at: string;
};

type Participant = {
  conversation_id: string;
  user_id: string;
};

type ProfileLite = {
  user_id?: string;
  id?: string;
  full_name: string | null;
  avatar_url: string | null;
};

type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  is_read: boolean;
  created_at: string;
};

type MessageableUser = {
  user_id: string;
  display_name: string;
  display_email: string | null;
  avatar_url: string | null;
  role_text: string | null;
  company_name?: string | null;
};

type ConversationSummary = {
  id: string;
  name: string;
  partnerEmail: string | null;
  avatarUrl: string | null;
  partnerUserId: string | null;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
};

type PartnerInfo = {
  user_id: string;
  display_name: string;
  display_email: string | null;
  avatar_url: string | null;
  role_text: string | null;
  company_name?: string | null;
};

const TYPING_TTL_MS = 2200;

function initialsFromName(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("") || "U";
}

function parseRoles(roleText: string | null | undefined): string[] {
  if (!roleText) return [];
  return roleText
    .split(",")
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean)
    .map((r) => {
      if (r === "owner") return "proprietaire";
      if (r === "tenant") return "locataire";
      return r;
    });
}

function hasRole(roleText: string | null | undefined, targetRole: string) {
  return parseRoles(roleText).includes(targetRole.toLowerCase());
}

function formatRoles(roleText: string | null | undefined) {
  const labels = parseRoles(roleText).map((role) => {
    if (role === "provider") return "Prestataire";
    if (role === "proprietaire") return "Proprietaire";
    if (role === "locataire") return "Locataire";
    if (role === "admin") return "Admin";
    if (role === "super_admin") return "Super Admin";
    return role;
  });

  return labels.length > 0 ? labels.join(" / ") : "Utilisateur";
}

export default function MessagesPage() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [loading, setLoading] = useState(true);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [participantsByConversation, setParticipantsByConversation] = useState<Record<string, string[]>>({});
  const [profilesByUserId, setProfilesByUserId] = useState<Record<string, ProfileLite>>({});
  const [messagesByConversation, setMessagesByConversation] = useState<Record<string, Message[]>>({});
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [composerValue, setComposerValue] = useState("");
  const [showChatOnMobile, setShowChatOnMobile] = useState(false);
  const [userQuery, setUserQuery] = useState("");
  const [allUsers, setAllUsers] = useState<MessageableUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedUser, setSelectedUser] = useState<MessageableUser | null>(null);
  const [showPartnerProfile, setShowPartnerProfile] = useState(false);
  const [selectedPartnerInfo, setSelectedPartnerInfo] = useState<PartnerInfo | null>(null);
  const [knownPartnerByConversation, setKnownPartnerByConversation] = useState<Record<string, string>>({});
  const [typingUserIds, setTypingUserIds] = useState<Record<string, number>>({});
  const [activeConversationParticipantIds, setActiveConversationParticipantIds] = useState<Set<string>>(new Set());
  const [globalOnlineUserIds, setGlobalOnlineUserIds] = useState<Set<string>>(new Set());
  const [usersById, setUsersById] = useState<Record<string, MessageableUser>>({});

  const typingLastSentRef = useRef<number>(0);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const globalPresenceChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const messageListEndRef = useRef<HTMLDivElement | null>(null);
  const handledRequestedUserRef = useRef<string | null>(null);

  const requestedConversationFromUrl = searchParams.get("conversation");
  const requestedUserFromUrl = searchParams.get("user");

  const selectedConversationMessages = useMemo(
    () => (selectedConversationId ? messagesByConversation[selectedConversationId] || [] : []),
    [messagesByConversation, selectedConversationId],
  );

  const conversationSummaries = useMemo<ConversationSummary[]>(() => {
    if (!user?.id) return [];

    return conversations.map((conversation) => {
      const participants = participantsByConversation[conversation.id] || [];
      const otherParticipantIds = participants.filter((participantId) => participantId !== user.id);
      const allMessages = messagesByConversation[conversation.id] || [];
      const inferredPartnerId = allMessages.find((msg) => msg.sender_id !== user.id)?.sender_id || null;
      const knownPartnerId = knownPartnerByConversation[conversation.id] || null;
      const partnerId = otherParticipantIds[0] || inferredPartnerId || knownPartnerId || null;
      const partnerProfile = partnerId ? profilesByUserId[partnerId] : null;
      const partnerFromUsers = partnerId ? usersById[partnerId] : null;

      const lastMessage = allMessages[allMessages.length - 1];
      const unreadCount = allMessages.filter((msg) => msg.sender_id !== user.id && !msg.is_read).length;

      return {
        id: conversation.id,
        name:
          partnerProfile?.full_name ||
          partnerFromUsers?.display_name ||
          partnerFromUsers?.display_email ||
          (partnerId ? `Utilisateur ${partnerId.slice(0, 8)}` : otherParticipantIds.length > 1 ? "Groupe" : "Conversation"),
        partnerEmail: partnerFromUsers?.display_email || null,
        avatarUrl: partnerProfile?.avatar_url || null,
        partnerUserId: partnerId,
        lastMessage: lastMessage?.content || "Commencez la conversation",
        lastMessageAt: lastMessage?.created_at || conversation.last_message_at || conversation.created_at,
        unreadCount,
      };
    });
  }, [conversations, knownPartnerByConversation, messagesByConversation, participantsByConversation, profilesByUserId, user?.id, usersById]);

  const selectedSummary = useMemo(
    () => conversationSummaries.find((summary) => summary.id === selectedConversationId) || null,
    [conversationSummaries, selectedConversationId],
  );

  const isTenant = profile?.role === "locataire" && profile?.role_text !== "provider";

  const selectedPartnerName = useMemo(() => {
    if (!selectedSummary) return "votre interlocuteur";
    return selectedSummary.name;
  }, [selectedSummary]);

  const selectedPartnerEmail = useMemo(() => {
    const partnerId = selectedSummary?.partnerUserId;
    if (!partnerId) return null;
    const partner = usersById[partnerId] || allUsers.find((u) => u.user_id === partnerId);
    return partner?.display_email || null;
  }, [allUsers, selectedSummary?.partnerUserId, usersById]);

  const selectedPartnerUser = useMemo(() => {
    if (selectedPartnerInfo) return selectedPartnerInfo;
    const partnerId = selectedSummary?.partnerUserId;
    if (!partnerId) return null;
    return usersById[partnerId] || allUsers.find((u) => u.user_id === partnerId) || null;
  }, [allUsers, selectedPartnerInfo, selectedSummary?.partnerUserId, usersById]);

  useEffect(() => {
    if (!user?.id || !selectedConversationId) {
      setSelectedPartnerInfo(null);
      return;
    }

    const loadSelectedPartnerInfo = async () => {
      const inferredPartnerId =
        selectedSummary?.partnerUserId ||
        selectedConversationMessages.find((m) => m.sender_id !== user.id)?.sender_id ||
        null;

      if (!inferredPartnerId) {
        setSelectedPartnerInfo(null);
        return;
      }

      // 1) Preferred: dedicated RPC by IDs
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rpcRes = await (supabase as any).rpc("list_message_partners", { p_user_ids: [inferredPartnerId] });
      if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
        const row = rpcRes.data[0] as PartnerInfo;
        setSelectedPartnerInfo(row);
        return;
      }

      // 2) Fallback: preload list and match by user_id
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const allUsersRes = await (supabase as any).rpc("list_messageable_users");
      if (!allUsersRes.error && Array.isArray(allUsersRes.data)) {
        const match = (allUsersRes.data as PartnerInfo[]).find((u) => u.user_id === inferredPartnerId) || null;
        if (match) {
          setSelectedPartnerInfo(match);
          return;
        }
      }

      // 3) Last fallback: profiles (name/avatar only)
      const byId = await supabase
        .from("profiles")
        .select("id,full_name,avatar_url")
        .eq("id", inferredPartnerId)
        .maybeSingle();

      if (!byId.error && byId.data) {
        const row = byId.data as { id: string; full_name: string | null; avatar_url: string | null };
        setSelectedPartnerInfo({
          user_id: row.id,
          display_name: row.full_name || "Utilisateur",
          display_email: null,
          avatar_url: row.avatar_url,
          role_text: null,
        });
        return;
      }

      const idErrorBlob = `${byId.error?.message ?? ""} ${byId.error?.hint ?? ""} ${byId.error?.details ?? ""}`.toLowerCase();
      const missingIdColumn = byId.error?.code === "42703" || (idErrorBlob.includes(" id ") && idErrorBlob.includes("does not exist"));

      if (missingIdColumn) {
        const byUserId = await supabase
          .from("profiles")
          .select("user_id,full_name,avatar_url")
          .eq("user_id", inferredPartnerId)
          .maybeSingle();

        if (!byUserId.error && byUserId.data) {
          const row = byUserId.data as { user_id: string; full_name: string | null; avatar_url: string | null };
          setSelectedPartnerInfo({
            user_id: row.user_id,
            display_name: row.full_name || "Utilisateur",
            display_email: null,
            avatar_url: row.avatar_url,
            role_text: null,
          });
          return;
        }
      }

      setSelectedPartnerInfo({
        user_id: inferredPartnerId,
        display_name: `Utilisateur ${inferredPartnerId.slice(0, 8)}`,
        display_email: null,
        avatar_url: null,
        role_text: null,
      });
    };

    void loadSelectedPartnerInfo();
  }, [selectedConversationId, selectedConversationMessages, selectedSummary?.partnerUserId, user?.id]);

  const openPartnerProfile = () => {
    if (!selectedPartnerUser?.user_id) return;
    navigate(`/u/${selectedPartnerUser.user_id}`);
  };

  const loadMessagingState = useCallback(
    async (preferredConversationId?: string | null) => {
      if (!user?.id) {
        setLoading(false);
        return;
      }

      setLoading(true);

      const { data: myParticipantRows, error: myParticipantError } = await supabase
        .from("conversation_participants")
        .select("conversation_id,user_id")
        .eq("user_id", user.id);

      if (myParticipantError) {
        setLoading(false);
        toast.error("Impossible de charger les conversations: " + myParticipantError.message);
        return;
      }

      const conversationIds = Array.from(new Set((myParticipantRows || []).map((row) => row.conversation_id as string)));

      if (conversationIds.length === 0) {
        setConversations([]);
        setParticipantsByConversation({});
        setProfilesByUserId({});
        setMessagesByConversation({});
        setSelectedConversationId(null);
        setLoading(false);
        return;
      }

      const [conversationRes, participantRes, messageRes] = await Promise.all([
        supabase.from("conversations").select("*").in("id", conversationIds).order("last_message_at", { ascending: false }),
        supabase.from("conversation_participants").select("conversation_id,user_id").in("conversation_id", conversationIds),
        supabase.from("direct_messages").select("*").in("conversation_id", conversationIds).order("created_at", { ascending: true }),
      ]);

      if (conversationRes.error) {
        setLoading(false);
        toast.error("Impossible de charger les conversations: " + conversationRes.error.message);
        return;
      }

      if (participantRes.error) {
        setLoading(false);
        toast.error("Impossible de charger les participants: " + participantRes.error.message);
        return;
      }

      if (messageRes.error) {
        setLoading(false);
        toast.error("Impossible de charger les messages: " + messageRes.error.message);
        return;
      }

      const allConversations = (conversationRes.data || []) as Conversation[];
      const allParticipants = (participantRes.data || []) as Participant[];
      const allMessages = (messageRes.data || []) as Message[];

      const participantMap: Record<string, string[]> = {};
      for (const row of allParticipants) {
        if (!participantMap[row.conversation_id]) {
          participantMap[row.conversation_id] = [];
        }
        participantMap[row.conversation_id].push(row.user_id);
      }

      const messageMap: Record<string, Message[]> = {};
      for (const message of allMessages) {
        if (!messageMap[message.conversation_id]) {
          messageMap[message.conversation_id] = [];
        }
        messageMap[message.conversation_id].push(message);
      }

      const allUserIds = Array.from(new Set(allParticipants.map((p) => p.user_id)));
      const profileMap: Record<string, ProfileLite> = {};

      // Use an auth.users-backed RPC to avoid schema drift issues on profiles columns.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: partnerRows, error: partnerError } = await (supabase as any)
        .rpc("list_message_partners", { p_user_ids: allUserIds });

      if (!partnerError && Array.isArray(partnerRows)) {
        const nextUsersById: Record<string, MessageableUser> = {};

        for (const row of partnerRows as MessageableUser[]) {
          nextUsersById[row.user_id] = row;
          profileMap[row.user_id] = {
            user_id: row.user_id,
            full_name: row.display_name,
            avatar_url: row.avatar_url,
          };
        }

        setUsersById((prev) => ({ ...prev, ...nextUsersById }));
      }

      const initialConversationId = preferredConversationId || requestedConversationFromUrl || allConversations[0]?.id || null;

      setConversations(allConversations);
      setParticipantsByConversation(participantMap);
      setProfilesByUserId(profileMap);
      setMessagesByConversation(messageMap);
      setSelectedConversationId(initialConversationId);
      setLoading(false);
    },
    [requestedConversationFromUrl, user?.id],
  );

  useEffect(() => {
    void loadMessagingState();
  }, [loadMessagingState]);

  useEffect(() => {
    setShowChatOnMobile(Boolean(selectedConversationId));
  }, [selectedConversationId]);

  useEffect(() => {
    if (!user?.id) return;

    const realtimeChannel = supabase
      .channel(`direct-messages:${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "direct_messages" }, (payload) => {
        const message = payload.new as Message;

        setMessagesByConversation((prev) => {
          const currentMessages = prev[message.conversation_id] || [];
          if (currentMessages.some((msg) => msg.id === message.id)) {
            return prev;
          }

          return {
            ...prev,
            [message.conversation_id]: [...currentMessages, message],
          };
        });

        setConversations((prev) => {
          const existing = prev.find((conversation) => conversation.id === message.conversation_id);
          if (!existing) return prev;

          const updated = prev.map((conversation) =>
            conversation.id === message.conversation_id
              ? { ...conversation, last_message_at: message.created_at }
              : conversation,
          );

          return [...updated].sort(
            (a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime(),
          );
        });

        if (selectedConversationId === message.conversation_id && message.sender_id !== user.id) {
          void supabase
            .from("direct_messages")
            .update({ is_read: true })
            .eq("id", message.id);
        }
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(realtimeChannel);
    };
  }, [selectedConversationId, user?.id]);

  useEffect(() => {
    if (!user?.id || !selectedConversationId) return;

    const readIncoming = async () => {
      await supabase
        .from("direct_messages")
        .update({ is_read: true })
        .eq("conversation_id", selectedConversationId)
        .neq("sender_id", user.id)
        .eq("is_read", false);

      setMessagesByConversation((prev) => {
        const list = prev[selectedConversationId] || [];
        return {
          ...prev,
          [selectedConversationId]: list.map((msg) => (msg.sender_id === user.id ? msg : { ...msg, is_read: true })),
        };
      });
    };

    void readIncoming();
  }, [selectedConversationId, user?.id]);

  useEffect(() => {
    if (!user?.id || conversations.length === 0) return;

    const conversationIds = conversations.map((conversation) => conversation.id).filter(Boolean);
    if (conversationIds.length === 0) return;

    const markAllVisibleMessagesAsRead = async () => {
      await supabase
        .from("direct_messages")
        .update({ is_read: true })
        .in("conversation_id", conversationIds)
        .neq("sender_id", user.id)
        .eq("is_read", false);

      setMessagesByConversation((prev) => {
        const next = { ...prev };
        for (const conversationId of conversationIds) {
          const list = next[conversationId] || [];
          next[conversationId] = list.map((msg) => (msg.sender_id === user.id ? msg : { ...msg, is_read: true }));
        }
        return next;
      });
    };

    void markAllVisibleMessagesAsRead();
  }, [conversations, user?.id]);

  useEffect(() => {
    if (!user?.id) return;

    if (globalPresenceChannelRef.current) {
      void supabase.removeChannel(globalPresenceChannelRef.current);
      globalPresenceChannelRef.current = null;
    }

    const channel = supabase.channel("online-users", {
      config: { presence: { key: user.id } },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<Record<string, unknown>>();
        const activeIds = new Set<string>();

        for (const [key] of Object.entries(state)) {
          activeIds.add(key);
        }

        setGlobalOnlineUserIds(activeIds);
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({
            user_id: user.id,
            page: "messages",
            at: new Date().toISOString(),
          });
        }
      });

    globalPresenceChannelRef.current = channel;

    return () => {
      void supabase.removeChannel(channel);
      globalPresenceChannelRef.current = null;
      setGlobalOnlineUserIds(new Set());
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || !selectedConversationId) return;

    if (typingChannelRef.current) {
      void supabase.removeChannel(typingChannelRef.current);
      typingChannelRef.current = null;
    }

    const channel = supabase.channel(`dm-room:${selectedConversationId}`, {
      config: { presence: { key: user.id } },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<Record<string, unknown>>();
        const activeIds = new Set<string>();

        for (const [key] of Object.entries(state)) {
          activeIds.add(key);
        }

        setActiveConversationParticipantIds(activeIds);
      })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const typingUserId = (payload?.userId as string) || "";
        if (!typingUserId || typingUserId === user.id) return;

        setTypingUserIds((prev) => ({
          ...prev,
          [typingUserId]: Date.now() + TYPING_TTL_MS,
        }));
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({
            user_id: user.id,
            conversation_id: selectedConversationId,
            page: "messages",
          });
        }
      });

    typingChannelRef.current = channel;

    return () => {
      void supabase.removeChannel(channel);
      typingChannelRef.current = null;
      setActiveConversationParticipantIds(new Set());
      setTypingUserIds({});
    };
  }, [selectedConversationId, user?.id]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setTypingUserIds((prev) => {
        const next: Record<string, number> = {};
        for (const [userId, expiresAt] of Object.entries(prev)) {
          if (expiresAt > now) {
            next[userId] = expiresAt;
          }
        }
        return next;
      });
    }, 800);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!selectedConversationId) return;
    messageListEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [selectedConversationId, selectedConversationMessages.length]);

  const selectConversation = (conversationId: string) => {
    setSelectedConversationId(conversationId);
    setShowChatOnMobile(true);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("conversation", conversationId);
      return next;
    });
  };

  const notifyTyping = () => {
    if (!typingChannelRef.current || !user?.id) return;

    const now = Date.now();
    if (now - typingLastSentRef.current < 900) return;

    typingLastSentRef.current = now;
    void typingChannelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: { userId: user.id },
    });
  };

  const sendMessage = async (messageContent?: string) => {
    if (!user?.id || !selectedConversationId) return;
    const content = (messageContent ?? composerValue).trim();
    if (!content) return;

    const payload = {
      conversation_id: selectedConversationId,
      sender_id: user.id,
      content,
      is_read: false,
    };

    const { data, error } = await supabase
      .from("direct_messages")
      .insert(payload)
      .select("*")
      .single();

    if (error) return;

    const inserted = data as Message;

    setMessagesByConversation((prev) => ({
      ...prev,
      [selectedConversationId]: [...(prev[selectedConversationId] || []), inserted],
    }));

    setConversations((prev) =>
      [...prev]
        .map((conversation) =>
          conversation.id === selectedConversationId
            ? { ...conversation, last_message_at: inserted.created_at }
            : conversation,
        )
        .sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()),
    );

    if (!messageContent) {
      setComposerValue("");
    }

    const participantIds = participantsByConversation[selectedConversationId] || [];
    const recipientIds = participantIds.filter((participantId) => participantId !== user.id);

    const recipientsToNotify = recipientIds.filter((recipientId) => !activeConversationParticipantIds.has(recipientId));

    if (recipientsToNotify.length > 0) {
      await supabase.from("notifications").insert(
        recipientsToNotify.map((recipientId) => ({
          user_id: recipientId,
          title: "Nouveau message privé",
          message: content.slice(0, 140),
          type: "chat",
          link: `/messages?conversation=${selectedConversationId}`,
          is_read: false,
          status: "pending",
        })),
      );
    }

    await supabase
      .from("conversations")
      .update({ last_message_at: inserted.created_at })
      .eq("id", selectedConversationId);
  };

  const loadAllUsers = useCallback(async () => {
    if (!user?.id || allUsers.length > 0) return;
    setUsersLoading(true);
    const { data, error } = await supabase.rpc("list_messageable_users");
    setUsersLoading(false);
    if (!error && Array.isArray(data)) {
      const casted = data as MessageableUser[];
      setAllUsers(casted);
      const byId: Record<string, MessageableUser> = {};
      for (const item of casted) {
        byId[item.user_id] = item;
      }
      setUsersById(byId);
    }
  }, [user?.id, allUsers.length]);

  useEffect(() => {
    if (!user?.id || allUsers.length > 0) return;
    void loadAllUsers();
  }, [allUsers.length, loadAllUsers, user?.id]);

  useEffect(() => {
    if (!user?.id || !requestedUserFromUrl) return;
    if (handledRequestedUserRef.current === requestedUserFromUrl) return;

    const openRequestedConversation = async () => {
      try {
        const conversationId = await getOrCreateDirectConversation(user.id, requestedUserFromUrl);
        setKnownPartnerByConversation((prev) => ({
          ...prev,
          [conversationId]: requestedUserFromUrl,
        }));
        await loadMessagingState(conversationId);
        setSelectedConversationId(conversationId);
        setShowChatOnMobile(true);
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete("user");
          next.set("conversation", conversationId);
          return next;
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Impossible d'ouvrir cette conversation.";
        toast.error(message);
      } finally {
        handledRequestedUserRef.current = requestedUserFromUrl;
      }
    };

    void openRequestedConversation();
  }, [loadMessagingState, requestedUserFromUrl, setSearchParams, user?.id]);

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return allUsers;
    return allUsers.filter(
      (u) =>
        u.display_name.toLowerCase().includes(q) ||
        (u.display_email && u.display_email.toLowerCase().includes(q)),
    );
  }, [allUsers, userQuery]);

  const startConversationWithUser = async (target: MessageableUser) => {
    if (!user?.id) return;
    setSelectedUser(target);
    setShowSuggestions(false);
    try {
      const conversationId = await getOrCreateDirectConversation(user.id, target.user_id);
      setKnownPartnerByConversation((prev) => ({
        ...prev,
        [conversationId]: target.user_id,
      }));
      await loadMessagingState(conversationId);
      selectConversation(conversationId);
      setUserQuery("");
      setSelectedUser(null);
      toast.success("Discussion prête avec " + target.display_name + ".");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de démarrer la discussion.";
      toast.error(message);
      setSelectedUser(null);
    }
  };

  return (
    <section className="min-h-[calc(100vh-3.5rem)] bg-slate-100 p-2 dark:bg-slate-900 md:p-6">
      <div className="mx-auto grid max-w-7xl gap-3 md:grid-cols-[370px_1fr]">
        <Card className={`rounded-3xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-950 ${showChatOnMobile ? "hidden md:block" : "block"}`}>
          <h1 className="px-2 pb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">Messagerie</h1>

          <div className="mb-3 space-y-2 px-1">
            <div className="relative">
              <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                <Search className="h-4 w-4 flex-shrink-0 text-slate-400" />
                <Input
                  value={userQuery}
                  onChange={(event) => {
                    setUserQuery(event.target.value);
                    setShowSuggestions(true);
                  }}
                  onFocus={() => {
                    void loadAllUsers();
                    setShowSuggestions(true);
                  }}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  placeholder="Nouveau message — nom ou email..."
                  className="h-8 border-0 p-0 text-sm shadow-none focus-visible:ring-0"
                />
                {usersLoading && <Loader2 className="h-3.5 w-3.5 flex-shrink-0 animate-spin text-slate-400" />}
              </div>

              {showSuggestions && (userQuery.length > 0 || allUsers.length > 0) && (
                <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-56 overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  {filteredUsers.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {usersLoading ? "Chargement…" : "Aucun utilisateur trouvé."}
                    </p>
                  ) : (
                    filteredUsers.map((u) => (
                      <button
                        key={u.user_id}
                        onMouseDown={() => void startConversationWithUser(u)}
                        className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Avatar className="h-8 w-8 flex-shrink-0 border border-slate-200 dark:border-slate-700">
                          <AvatarImage src={u.avatar_url || undefined} alt={u.display_name} />
                          <AvatarFallback>{initialsFromName(u.display_name)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {selectedUser?.user_id === u.user_id ? (
                              <span className="inline-flex items-center gap-1">
                                <Loader2 className="h-3 w-3 animate-spin" /> {u.display_name}
                              </span>
                            ) : u.display_name}
                          </p>
                          {u.display_email ? (
                            <p className="truncate text-xs text-slate-500 dark:text-slate-400">{u.display_email}</p>
                          ) : null}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {loading ? (
            <div className="space-y-2 p-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
              ))}
            </div>
          ) : conversationSummaries.length === 0 ? (
            <div className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-10 text-center text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              Aucune conversation pour le moment.
            </div>
          ) : (
            <div className="max-h-[72vh] space-y-2 overflow-y-auto pr-1">
              {conversationSummaries.map((summary) => (
                <button
                  key={summary.id}
                  onClick={() => selectConversation(summary.id)}
                  className={`w-full rounded-2xl border px-3 py-2 text-left transition ${
                    summary.id === selectedConversationId
                      ? "border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-900/30"
                      : "border-slate-100 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="relative shrink-0">
                      <Avatar className={`h-10 w-10 border ${summary.unreadCount > 0 ? "border-red-300 dark:border-red-500/50" : "border-slate-200 dark:border-slate-700"}`}>
                        <AvatarImage src={summary.avatarUrl || undefined} alt={summary.name} />
                        <AvatarFallback>{initialsFromName(summary.name)}</AvatarFallback>
                      </Avatar>
                      {summary.unreadCount > 0 ? (
                        <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-red-500 shadow-[0_0_0_3px_rgba(255,255,255,0.95)] dark:shadow-[0_0_0_3px_rgba(2,6,23,0.95)]" />
                      ) : null}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{summary.name}</p>
                          {summary.unreadCount > 0 ? (
                            <span className="inline-flex shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-600 dark:bg-red-500/15 dark:text-red-300">
                              Nouveau
                            </span>
                          ) : null}
                        </div>
                        {summary.unreadCount > 0 ? (
                          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            {summary.unreadCount}
                          </span>
                        ) : null}
                      </div>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {summary.partnerEmail || "Email indisponible"}
                      </p>
                      <p className="truncate text-xs text-slate-600 dark:text-slate-300">{summary.lastMessage}</p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className={`min-h-[82vh] rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-950 ${showChatOnMobile ? "flex" : "hidden md:flex"} flex-col`}>
          {selectedSummary ? (
            <>
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowChatOnMobile(false)}
                    className="rounded-full p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 md:hidden"
                    aria-label="Retour aux conversations"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={openPartnerProfile}
                    className="rounded-full"
                    title="Voir le profil"
                  >
                    <Avatar className="h-10 w-10 border border-slate-200 dark:border-slate-700">
                      <AvatarImage src={selectedSummary.avatarUrl || undefined} alt={selectedSummary.name} />
                      <AvatarFallback>{initialsFromName(selectedSummary.name)}</AvatarFallback>
                    </Avatar>
                  </button>
                  <div>
                    <button
                      type="button"
                      onClick={openPartnerProfile}
                      className="text-left text-sm font-semibold text-slate-900 hover:underline dark:text-slate-100"
                      title="Voir le profil"
                    >
                      {selectedPartnerInfo?.display_name || selectedSummary.name}
                    </button>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {Object.keys(typingUserIds).length > 0
                        ? "En train d'écrire..."
                        : selectedSummary?.partnerUserId && (globalOnlineUserIds.has(selectedSummary.partnerUserId) || activeConversationParticipantIds.has(selectedSummary.partnerUserId))
                        ? "En ligne"
                        : "Hors ligne"}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {selectedPartnerInfo?.display_email || selectedPartnerEmail || "Email indisponible"}
                    </p>
                  </div>
                </div>

                <Link to="/support" className="text-xs text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100">Aide</Link>
              </div>

              <div className="flex-1 space-y-2 overflow-y-auto bg-slate-50 px-4 py-4 dark:bg-slate-900">
                {selectedConversationMessages.map((message) => {
                  const own = message.sender_id === user?.id;
                  const sender = usersById[message.sender_id] || null;
                  const senderName = sender?.display_name || (own ? "Vous" : (selectedPartnerInfo?.display_name || selectedSummary?.name || "Correspondant"));
                  const senderEmail = sender?.display_email || (own ? user?.email || null : selectedPartnerInfo?.display_email || selectedSummary?.partnerEmail || null);
                  return (
                    <div key={message.id} className={`flex ${own ? "justify-end" : "justify-start"}`}>
                      <div
                        className={`max-w-[75%] rounded-3xl px-4 py-2 text-sm shadow-sm ${
                          own
                            ? "bg-slate-300 text-slate-900 dark:bg-slate-700 dark:text-slate-100"
                            : "bg-indigo-600 text-white dark:bg-indigo-500"
                        }`}
                      >
                        {!own ? (
                          <p className="mb-1 text-[11px] font-medium text-indigo-100">
                            {senderName} {senderEmail ? `(${senderEmail})` : ""}
                          </p>
                        ) : null}
                        <p>{message.content}</p>
                        <p className={`mt-1 text-[11px] ${own ? "text-slate-600 dark:text-slate-300" : "text-indigo-100"}`}>
                          {new Date(message.created_at).toLocaleTimeString("fr-FR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                    </div>
                  );
                })}
                <div ref={messageListEndRef} />
              </div>

              <div className="border-t border-slate-100 px-3 py-3 dark:border-slate-800">
                <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
                  {isTenant ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-8 w-8 rounded-xl border-amber-300 text-amber-600 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-400 dark:hover:bg-amber-900/20"
                      onClick={() => navigate("/tickets/new")}
                      aria-label="Créer un ticket"
                    >
                      <Wrench className="h-4 w-4" />
                    </Button>
                  ) : null}

                  <Input
                    value={composerValue}
                    onChange={(event) => {
                      setComposerValue(event.target.value);
                      if (event.target.value.trim().length > 0) {
                        notifyTyping();
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void sendMessage();
                      }
                    }}
                    placeholder="Écrire un message..."
                    className="border-0 shadow-none focus-visible:ring-0 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <Button onClick={() => void sendMessage()} className="rounded-xl" size="icon">
                    <Send className="h-4 w-4" />
                  </Button>
                </div>

                {isTenant ? (
                  <p className="pt-2 text-xs text-slate-500 dark:text-slate-400">
                    Bouton ticket actif: créer un vrai ticket logement via la page dédiée.
                  </p>
                ) : null}
              </div>

              <Dialog open={showPartnerProfile} onOpenChange={setShowPartnerProfile}>
                <DialogContent className="sm:max-w-md">
                  <DialogHeader>
                    <DialogTitle>Profil du correspondant</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
                    <div>
                      <p className="text-xs uppercase tracking-wider text-slate-500">Nom</p>
                      <p className="font-medium">{selectedSummary?.name || "Conversation"}</p>
                    </div>
                    <div>
                      <p className="text-xs uppercase tracking-wider text-slate-500">Email</p>
                      <p className="font-medium">{selectedPartnerEmail || "Indisponible"}</p>
                    </div>
                    <div>
                      <p className="text-xs uppercase tracking-wider text-slate-500">Rôle</p>
                      <p className="font-medium">{formatRoles(selectedPartnerUser?.role_text)}</p>
                    </div>
                    {hasRole(selectedPartnerUser?.role_text, "provider") ? (
                      <div>
                        <p className="text-xs uppercase tracking-wider text-slate-500">Société</p>
                        <p className="font-medium">{selectedPartnerUser?.company_name || "Non renseignée"}</p>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-2 pt-2">
                      {selectedPartnerUser?.user_id ? (
                        <Button type="button" onClick={() => navigate(`/u/${selectedPartnerUser.user_id}`)}>
                          Ouvrir le profil public
                        </Button>
                      ) : null}
                      {hasRole(selectedPartnerUser?.role_text, "provider") ? (
                        <Button type="button" variant="outline" onClick={() => navigate(`/providers/${selectedPartnerUser.user_id}`)}>
                          Voir le profil intervention
                        </Button>
                      ) : null}
                      <Button type="button" variant="outline" onClick={() => setShowPartnerProfile(false)}>
                        Fermer
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            </>
          ) : (
            <div className="flex h-full items-center justify-center p-8 text-center text-sm text-slate-500 dark:text-slate-300">
              Sélectionnez une discussion pour commencer.
            </div>
          )}
        </Card>
      </div>

    </section>
  );
}
