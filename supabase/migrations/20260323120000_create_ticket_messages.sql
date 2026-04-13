-- ============================================================
-- Migration: ticket_messages table (in-ticket chat)
-- ============================================================

CREATE TABLE IF NOT EXISTS public.ticket_messages (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   uuid        NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  sender_id   uuid        NOT NULL,
  content     text        NOT NULL CHECK (char_length(trim(content)) > 0),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket_id   ON public.ticket_messages(ticket_id);
CREATE INDEX IF NOT EXISTS idx_ticket_messages_created_at  ON public.ticket_messages(created_at);

ALTER TABLE public.ticket_messages ENABLE ROW LEVEL SECURITY;

-- SELECT: tenant (user_id), owner (owner_id), assigned provider, admin
DROP POLICY IF EXISTS "ticket_messages_select_related" ON public.ticket_messages;
CREATE POLICY "ticket_messages_select_related"
  ON public.ticket_messages
  FOR SELECT TO authenticated
  USING (
    sender_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.tickets t
      WHERE t.id = ticket_messages.ticket_id
        AND (
          coalesce(to_jsonb(t) ->> 'user_id', '') = auth.uid()::text
          OR coalesce(to_jsonb(t) ->> 'owner_id', '') = auth.uid()::text
          OR coalesce(to_jsonb(t) ->> 'provider_id', '') = auth.uid()::text
        )
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE (
          p.id::text = auth.uid()::text
          OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
        )
        AND lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'admin'
    )
  );

-- INSERT: same users can write
DROP POLICY IF EXISTS "ticket_messages_insert_related" ON public.ticket_messages;
CREATE POLICY "ticket_messages_insert_related"
  ON public.ticket_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND (
      EXISTS (
        SELECT 1 FROM public.tickets t
        WHERE t.id = ticket_messages.ticket_id
          AND (
            coalesce(to_jsonb(t) ->> 'user_id', '') = auth.uid()::text
            OR coalesce(to_jsonb(t) ->> 'owner_id', '') = auth.uid()::text
            OR coalesce(to_jsonb(t) ->> 'provider_id', '') = auth.uid()::text
          )
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE (
            p.id::text = auth.uid()::text
            OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text
          )
          AND lower(coalesce(to_jsonb(p) ->> 'role_text', '')) = 'admin'
      )
    )
  );
