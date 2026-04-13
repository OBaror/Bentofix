import { supabase } from "@/integrations/supabase/client";

type ParticipantRow = {
  conversation_id: string;
  user_id: string;
};

type ConversationRow = {
  id: string;
  last_message_at: string;
};

export async function getOrCreateDirectConversation(currentUserId: string, targetUserId: string): Promise<string> {
  if (!currentUserId || !targetUserId) {
    throw new Error("Participants invalides");
  }

  if (currentUserId === targetUserId) {
    throw new Error("Conversation avec soi-même impossible");
  }

  // Prefer the RPC path because it is atomic and resilient to RLS drift.
  const { data: rpcConversationId, error: rpcError } = await supabase.rpc("create_or_get_direct_conversation", {
    target_user_id: targetUserId,
  });

  if (!rpcError && rpcConversationId) {
    return String(rpcConversationId);
  }

  const { data: participantData, error: participantError } = await supabase
    .from("conversation_participants")
    .select("conversation_id,user_id")
    .in("user_id", [currentUserId, targetUserId]);

  if (participantError) {
    throw new Error(participantError.message);
  }

  const rows = (participantData || []) as ParticipantRow[];
  const map = new Map<string, Set<string>>();

  for (const row of rows) {
    if (!map.has(row.conversation_id)) {
      map.set(row.conversation_id, new Set<string>());
    }
    map.get(row.conversation_id)?.add(row.user_id);
  }

  const candidateConversationIds = Array.from(map.entries())
    .filter(([, users]) => users.has(currentUserId) && users.has(targetUserId))
    .map(([conversationId]) => conversationId);

  if (candidateConversationIds.length > 0) {
    const { data: existingConversations, error: existingConversationsError } = await supabase
      .from("conversations")
      .select("id,last_message_at")
      .in("id", candidateConversationIds)
      .order("last_message_at", { ascending: false })
      .limit(1);

    if (existingConversationsError) {
      throw new Error(existingConversationsError.message);
    }

    const first = (existingConversations || [])[0] as ConversationRow | undefined;
    if (first?.id) {
      return first.id;
    }
  }

  const { data: createdConversation, error: createConversationError } = await supabase
    .from("conversations")
    .insert({ last_message_at: new Date().toISOString() })
    .select("id")
    .single();

  if (createConversationError || !createdConversation?.id) {
    throw new Error(createConversationError?.message || "Impossible de créer la conversation");
  }

  const conversationId = createdConversation.id as string;

  const { error: createParticipantsError } = await supabase
    .from("conversation_participants")
    .insert([
      { conversation_id: conversationId, user_id: currentUserId },
      { conversation_id: conversationId, user_id: targetUserId },
    ]);

  if (createParticipantsError) {
    throw new Error(createParticipantsError.message);
  }

  return conversationId;
}
