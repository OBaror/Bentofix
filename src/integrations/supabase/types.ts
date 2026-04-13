export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      profiles: {
        Row: {
          avatar_url: string | null
          bento_score: number | null
          business_name: string | null
          base_rate: number | null
          bio: string | null
          company_name: string | null
          created_at: string
          document_status: string
          first_name: string | null
          full_name: string | null
          id: string
          job_category: Database["public"]["Enums"]["provider_job_category"] | null
          last_name: string | null
          owner_id: string | null
          provider_hq_address: string | null
          provider_hq_latitude: number | null
          provider_hq_longitude: number | null
          provider_service_radius_km: number | null
          phone: string | null
          property_id: string | null
          role: Database["public"]["Enums"]["app_role"]
          role_text: string | null
          skills: string[] | null
          subscription_tier: Database["public"]["Enums"]["subscription_tier"]
          updated_at: string
          user_id: string
        }
        Insert: {
          avatar_url?: string | null
          bento_score?: number | null
          business_name?: string | null
          base_rate?: number | null
          bio?: string | null
          company_name?: string | null
          created_at?: string
          document_status?: string
          first_name?: string | null
          full_name?: string | null
          id?: string
          job_category?: Database["public"]["Enums"]["provider_job_category"] | null
          last_name?: string | null
          owner_id?: string | null
          provider_hq_address?: string | null
          provider_hq_latitude?: number | null
          provider_hq_longitude?: number | null
          provider_service_radius_km?: number | null
          phone?: string | null
          property_id?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          role_text?: string | null
          skills?: string[] | null
          subscription_tier?: Database["public"]["Enums"]["subscription_tier"]
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          bento_score?: number | null
          business_name?: string | null
          base_rate?: number | null
          bio?: string | null
          company_name?: string | null
          created_at?: string
          document_status?: string
          first_name?: string | null
          full_name?: string | null
          id?: string
          job_category?: Database["public"]["Enums"]["provider_job_category"] | null
          last_name?: string | null
          owner_id?: string | null
          provider_hq_address?: string | null
          provider_hq_latitude?: number | null
          provider_hq_longitude?: number | null
          provider_service_radius_km?: number | null
          phone?: string | null
          property_id?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          role_text?: string | null
          skills?: string[] | null
          subscription_tier?: Database["public"]["Enums"]["subscription_tier"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      quotes: {
        Row: {
          id: string
          ticket_id: string
          provider_id: string
          owner_id: string
          amount: number
          description: string | null
          status: "pending" | "accepted" | "rejected"
          created_at: string
        }
        Insert: {
          id?: string
          ticket_id: string
          provider_id: string
          owner_id: string
          amount: number
          description?: string | null
          status?: "pending" | "accepted" | "rejected"
          created_at?: string
        }
        Update: {
          id?: string
          ticket_id?: string
          provider_id?: string
          owner_id?: string
          amount?: number
          description?: string | null
          status?: "pending" | "accepted" | "rejected"
          created_at?: string
        }
        Relationships: []
      }
      invoices: {
        Row: {
          id: string
          quote_id: string | null
          owner_id: string
          provider_id: string
          amount: number
          status: "awaiting_payment" | "unpaid" | "paid"
          due_date: string | null
          paid_at: string | null
          created_at: string
          property_id: string | null
          maintenance_ticket_id: string | null
          issuer_id: string | null
          recipient_id: string | null
          amount_ht: number | null
          tva: number
          total_ttc: number | null
          pdf_url: string | null
          quote_pdf_url: string | null
          final_pdf_url: string | null
          stripe_receipt_url: string | null
          owner_approved_at: string | null
          owner_approved_by: string | null
        }
        Insert: {
          id?: string
          quote_id?: string | null
          owner_id: string
          provider_id: string
          amount: number
          status?: "awaiting_payment" | "unpaid" | "paid"
          due_date?: string | null
          paid_at?: string | null
          created_at?: string
          property_id?: string | null
          maintenance_ticket_id?: string | null
          issuer_id?: string | null
          recipient_id?: string | null
          amount_ht?: number | null
          tva?: number
          total_ttc?: number | null
          pdf_url?: string | null
          quote_pdf_url?: string | null
          final_pdf_url?: string | null
          stripe_receipt_url?: string | null
          owner_approved_at?: string | null
          owner_approved_by?: string | null
        }
        Update: {
          id?: string
          quote_id?: string | null
          owner_id?: string
          provider_id?: string
          amount?: number
          status?: "awaiting_payment" | "unpaid" | "paid"
          due_date?: string | null
          paid_at?: string | null
          created_at?: string
          property_id?: string | null
          maintenance_ticket_id?: string | null
          issuer_id?: string | null
          recipient_id?: string | null
          amount_ht?: number | null
          tva?: number
          total_ttc?: number | null
          pdf_url?: string | null
          quote_pdf_url?: string | null
          final_pdf_url?: string | null
          stripe_receipt_url?: string | null
          owner_approved_at?: string | null
          owner_approved_by?: string | null
        }
        Relationships: []
      }
      maintenance_tickets: {
        Row: {
          id: string
          tenant_id: string
          property_id: string
          title: string
          description: string
          category: "Plomberie" | "Electricite" | "Serrurerie" | "Chauffage" | "Peinture" | "Autre"
          status: "Ouvert" | "Prestataire assigné" | "Assigné" | "Devis à Valider" | "RDV Fixé" | "Changement prestataire demandé" | "Terminé"
          priority: "Basse" | "Normale" | "Haute" | "Urgente"
          image_url: string | null
          quote_amount: number | null
          owner_threshold: number
          created_at: string
          updated_at: string
          scheduled_at: string | null
          duration_minutes: number
          responsibility: "owner" | "tenant" | null
          quote_pdf_url: string | null
          finance_updated_at: string
          provider_id: string | null
          provider_slot_id: string | null
          quote_status: "pending" | "accepted" | "refused"
          presta_accepts: boolean
          provider_assigned_at: string | null
          provider_change_requested_at: string | null
          provider_fast_accept_scored_at: string | null
          payer_quote_validated_scored_at: string | null
          abusive_quote_refused_scored_at: string | null
          provider_change_penalized_at: string | null
        }
        Insert: {
          id?: string
          tenant_id: string
          property_id: string
          title: string
          description: string
          category: "Plomberie" | "Electricite" | "Serrurerie" | "Chauffage" | "Peinture" | "Autre"
          status?: "Ouvert" | "Prestataire assigné" | "Assigné" | "Devis à Valider" | "RDV Fixé" | "Changement prestataire demandé" | "Terminé"
          priority?: "Basse" | "Normale" | "Haute" | "Urgente"
          image_url?: string | null
          quote_amount?: number | null
          owner_threshold?: number
          created_at?: string
          updated_at?: string
          scheduled_at?: string | null
          duration_minutes?: number
          responsibility?: "owner" | "tenant" | null
          quote_pdf_url?: string | null
          finance_updated_at?: string
          provider_id?: string | null
          provider_slot_id?: string | null
          quote_status?: "pending" | "accepted" | "refused"
          presta_accepts?: boolean
          provider_assigned_at?: string | null
          provider_change_requested_at?: string | null
          provider_fast_accept_scored_at?: string | null
          payer_quote_validated_scored_at?: string | null
          abusive_quote_refused_scored_at?: string | null
          provider_change_penalized_at?: string | null
        }
        Update: {
          id?: string
          tenant_id?: string
          property_id?: string
          title?: string
          description?: string
          category?: "Plomberie" | "Electricite" | "Serrurerie" | "Chauffage" | "Peinture" | "Autre"
          status?: "Ouvert" | "Prestataire assigné" | "Assigné" | "Devis à Valider" | "RDV Fixé" | "Changement prestataire demandé" | "Terminé"
          priority?: "Basse" | "Normale" | "Haute" | "Urgente"
          image_url?: string | null
          quote_amount?: number | null
          owner_threshold?: number
          created_at?: string
          updated_at?: string
          scheduled_at?: string | null
          duration_minutes?: number
          responsibility?: "owner" | "tenant" | null
          quote_pdf_url?: string | null
          finance_updated_at?: string
          provider_id?: string | null
          provider_slot_id?: string | null
          quote_status?: "pending" | "accepted" | "refused"
          presta_accepts?: boolean
          provider_assigned_at?: string | null
          provider_change_requested_at?: string | null
          provider_fast_accept_scored_at?: string | null
          payer_quote_validated_scored_at?: string | null
          abusive_quote_refused_scored_at?: string | null
          provider_change_penalized_at?: string | null
        }
        Relationships: []
      }
      notifications: {
        Row: {
          created_at: string
          id: string
          is_read: boolean
          link: string | null
          message: string
          property_id: string | null
          recipient_email: string | null
          sender_id: string | null
          status: string | null
          title: string
          type: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          is_read?: boolean
          link?: string | null
          message?: string
          property_id?: string | null
          recipient_email?: string | null
          sender_id?: string | null
          status?: string | null
          title?: string
          type?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_read?: boolean
          link?: string | null
          message?: string
          property_id?: string | null
          recipient_email?: string | null
          sender_id?: string | null
          status?: string | null
          title?: string
          type?: string
          user_id?: string | null
        }
        Relationships: []
      }
      conversations: {
        Row: {
          created_at: string
          id: string
          last_message_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          last_message_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          last_message_at?: string
        }
        Relationships: []
      }
      conversation_participants: {
        Row: {
          conversation_id: string
          created_at: string
          id: string
          user_id: string
        }
        Insert: {
          conversation_id: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      direct_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          id: string
          is_read: boolean
          sender_id: string
        }
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          is_read?: boolean
          sender_id: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          is_read?: boolean
          sender_id?: string
        }
        Relationships: []
      }
      calendar_events: {
        Row: {
          created_at: string
          end_at: string
          event_type: string
          id: string
          owner_id: string | null
          property_id: string
          provider_id: string
          start_at: string
          status: string
          tenant_id: string
          ticket_id: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          end_at: string
          event_type?: string
          id?: string
          owner_id?: string | null
          property_id: string
          provider_id: string
          start_at: string
          status?: string
          tenant_id: string
          ticket_id: string
          title?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          end_at?: string
          event_type?: string
          id?: string
          owner_id?: string | null
          property_id?: string
          provider_id?: string
          start_at?: string
          status?: string
          tenant_id?: string
          ticket_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      properties: {
        Row: {
          address: string | null
          city: string | null
          country: string | null
          created_at: string
          description: string | null
          equipments: string[]
          formatted_address: string | null
          id: string
          images: string[]
          latitude: number | null
          longitude: number | null
          monthly_rent: number | null
          occupied_units: number
          owner_id: string
          street: string | null
          surface: number | null
          title: string | null
          units: number
          zip_code: string | null
        }
        Insert: {
          address?: string | null
          city?: string | null
          country?: string | null
          created_at?: string
          description?: string | null
          equipments?: string[]
          formatted_address?: string | null
          id?: string
          images?: string[]
          latitude?: number | null
          longitude?: number | null
          monthly_rent?: number | null
          occupied_units?: number
          owner_id: string
          street?: string | null
          surface?: number | null
          title?: string | null
          units?: number
          zip_code?: string | null
        }
        Update: {
          address?: string | null
          city?: string | null
          country?: string | null
          created_at?: string
          description?: string | null
          equipments?: string[]
          formatted_address?: string | null
          id?: string
          images?: string[]
          latitude?: number | null
          longitude?: number | null
          monthly_rent?: number | null
          occupied_units?: number
          owner_id?: string
          street?: string | null
          surface?: number | null
          title?: string | null
          units?: number
          zip_code?: string | null
        }
        Relationships: []
      }
      tickets: {
        Row: {
          assignment_status: "none" | "pending" | "accepted" | "declined"
          category: Database["public"]["Enums"]["ticket_category"]
          created_at: string
          description: string | null
          id: string
          intervention_started_at: string | null
          is_emergency: boolean
          owner_id: string
          photo_url: string | null
          property_id: string | null
          provider_id: string | null
          responsibility: "Owner" | "Tenant" | null
          scheduled_at: string | null
          status: Database["public"]["Enums"]["ticket_status"]
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          assignment_status?: "none" | "pending" | "accepted" | "declined"
          category?: Database["public"]["Enums"]["ticket_category"]
          created_at?: string
          description?: string | null
          id?: string
          intervention_started_at?: string | null
          is_emergency?: boolean
          owner_id: string
          photo_url?: string | null
          property_id?: string | null
          provider_id?: string | null
          responsibility?: "Owner" | "Tenant" | null
          scheduled_at?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          category?: Database["public"]["Enums"]["ticket_category"]
          assignment_status?: "none" | "pending" | "accepted" | "declined"
          created_at?: string
          description?: string | null
          id?: string
          intervention_started_at?: string | null
          is_emergency?: boolean
          owner_id?: string | null
          photo_url?: string | null
          property_id?: string | null
          provider_id?: string | null
          responsibility?: "Owner" | "Tenant" | null
          scheduled_at?: string | null
          status?: Database["public"]["Enums"]["ticket_status"]
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      provider_availability: {
        Row: {
          created_at: string
          day_of_week: number
          end_time: string
          id: string
          is_recurring: boolean
          provider_id: string
          start_time: string
        }
        Insert: {
          created_at?: string
          day_of_week: number
          end_time: string
          id?: string
          is_recurring?: boolean
          provider_id: string
          start_time: string
        }
        Update: {
          created_at?: string
          day_of_week?: number
          end_time?: string
          id?: string
          is_recurring?: boolean
          provider_id?: string
          start_time?: string
        }
        Relationships: []
      }
      provider_slots: {
        Row: {
          booked_ticket_id: string | null
          created_at: string
          end_at: string
          id: string
          is_booked: boolean
          provider_id: string
          start_at: string
        }
        Insert: {
          booked_ticket_id?: string | null
          created_at?: string
          end_at: string
          id?: string
          is_booked?: boolean
          provider_id: string
          start_at: string
        }
        Update: {
          booked_ticket_id?: string | null
          created_at?: string
          end_at?: string
          id?: string
          is_booked?: boolean
          provider_id?: string
          start_at?: string
        }
        Relationships: []
      }
      provider_reviews: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          owner_id: string
          provider_id: string
          rating: number
          ticket_id: string | null
        }
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          owner_id: string
          provider_id: string
          rating: number
          ticket_id?: string | null
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          owner_id?: string
          provider_id?: string
          rating?: number
          ticket_id?: string | null
        }
        Relationships: []
      }
      reviews: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          property_id: string
          rating: number
          tenant_id: string
          updated_at: string
        }
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          property_id: string
          rating: number
          tenant_id: string
          updated_at?: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          property_id?: string
          rating?: number
          tenant_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      provider_services: {
        Row: {
          category: string
          created_at: string
          id: string
          is_standard: boolean
          price: number | null
          provider_id: string
          service_label: string
          updated_at: string
        }
        Insert: {
          category: string
          created_at?: string
          id?: string
          is_standard?: boolean
          price?: number | null
          provider_id: string
          service_label: string
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          is_standard?: boolean
          price?: number | null
          provider_id?: string
          service_label?: string
          updated_at?: string
        }
        Relationships: []
      }
      provider_financial_documents: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          description: string | null
          id: string
          kind: string
          owner_id: string
          provider_id: string
          status: string
          ticket_id: string
          title: string
          updated_at: string
        }
        Insert: {
          amount_cents: number
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          kind: string
          owner_id: string
          provider_id: string
          status?: string
          ticket_id: string
          title: string
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          kind?: string
          owner_id?: string
          provider_id?: string
          status?: string
          ticket_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      provider_exceptions: {
        Row: {
          created_at: string
          end_time: string | null
          exception_date: string
          id: string
          is_unavailable: boolean
          provider_id: string
          reason: string | null
          start_time: string | null
        }
        Insert: {
          created_at?: string
          end_time?: string | null
          exception_date: string
          id?: string
          is_unavailable?: boolean
          provider_id: string
          reason?: string | null
          start_time?: string | null
        }
        Update: {
          created_at?: string
          end_time?: string | null
          exception_date?: string
          id?: string
          is_unavailable?: boolean
          provider_id?: string
          reason?: string | null
          start_time?: string | null
        }
        Relationships: []
      }
      reservations: {
        Row: {
          created_at: string
          id: string
          notes: string | null
          reservation_date: string
          service_type: "salle_sport" | "parking" | "local_velo"
          status: string
          tenant_user_id: string
          time_slot: string
        }
        Insert: {
          created_at?: string
          id?: string
          notes?: string | null
          reservation_date: string
          service_type: "salle_sport" | "parking" | "local_velo"
          status?: string
          tenant_user_id: string
          time_slot: string
        }
        Update: {
          created_at?: string
          id?: string
          notes?: string | null
          reservation_date?: string
          service_type?: "salle_sport" | "parking" | "local_velo"
          status?: string
          tenant_user_id?: string
          time_slot?: string
        }
        Relationships: []
      }
      support_messages: {
        Row: {
          created_at: string
          id: string
          message: string
          sender_user_id: string
          ticket_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          message: string
          sender_user_id: string
          ticket_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          sender_user_id?: string
          ticket_id?: string
        }
        Relationships: []
      }
      tenant_reports: {
        Row: {
          created_at: string
          details: string | null
          id: string
          issue_type: "degradation" | "bruit" | "impaye"
          reported_by_user_id: string
          severity: number
          tenant_user_id: string
          ticket_id: string | null
        }
        Insert: {
          created_at?: string
          details?: string | null
          id?: string
          issue_type: "degradation" | "bruit" | "impaye"
          reported_by_user_id: string
          severity: number
          tenant_user_id: string
          ticket_id?: string | null
        }
        Update: {
          created_at?: string
          details?: string | null
          id?: string
          issue_type?: "degradation" | "bruit" | "impaye"
          reported_by_user_id?: string
          severity?: number
          tenant_user_id?: string
          ticket_id?: string | null
        }
        Relationships: []
      }
      subscription_plans: {
        Row: {
          id: string
          name: string
          description: string | null
          price_monthly: number
          price_yearly: number
          features: Record<string, unknown>
          is_active: boolean
          display_order: number
          is_popular: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          description?: string | null
          price_monthly?: number
          price_yearly?: number
          features?: Record<string, unknown>
          is_active?: boolean
          display_order?: number
          is_popular?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          description?: string | null
          price_monthly?: number
          price_yearly?: number
          features?: Record<string, unknown>
          is_active?: boolean
          display_order?: number
          is_popular?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      user_subscriptions: {
        Row: {
          id: string
          user_id: string
          plan_id: string | null
          amount_monthly: number | null
          amount_yearly: number | null
          billing_cycle: string
          next_billing_date: string | null
          promo_code_id: string | null
          is_grandfathered: boolean
          original_monthly_price: number | null
          status: string
          stripe_subscription_id: string | null
          created_at: string
          started_at: string
          ends_at: string | null
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          plan_id?: string | null
          amount_monthly?: number | null
          amount_yearly?: number | null
          billing_cycle?: string
          next_billing_date?: string | null
          promo_code_id?: string | null
          is_grandfathered?: boolean
          original_monthly_price?: number | null
          status?: string
          stripe_subscription_id?: string | null
          created_at?: string
          started_at?: string
          ends_at?: string | null
          updated_at?: string
        }
        Update: {
          id?: string
          user_id?: string
          plan_id?: string | null
          amount_monthly?: number | null
          amount_yearly?: number | null
          billing_cycle?: string
          next_billing_date?: string | null
          promo_code_id?: string | null
          is_grandfathered?: boolean
          original_monthly_price?: number | null
          status?: string
          stripe_subscription_id?: string | null
          created_at?: string
          started_at?: string
          ends_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      promo_codes: {
        Row: {
          id: string
          code: string
          description: string | null
          discount_type: string
          discount_amount: number
          max_uses: number | null
          usage_count: number
          expiration_date: string | null
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          code: string
          description?: string | null
          discount_type?: string
          discount_amount: number
          max_uses?: number | null
          usage_count?: number
          expiration_date?: string | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          code?: string
          description?: string | null
          discount_type?: string
          discount_amount?: number
          max_uses?: number | null
          usage_count?: number
          expiration_date?: string | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      create_or_get_direct_conversation: {
        Args: {
          target_user_id: string
        }
        Returns: string
      }
      search_profile_by_email: {
        Args: {
          email_query: string
        }
        Returns: {
          user_id: string
          full_name: string | null
          first_name: string | null
          last_name: string | null
          avatar_url: string | null
          role_text: string | null
        }[]
      }
      list_messageable_users: {
        Args: Record<string, never>
        Returns: {
          user_id: string
          display_name: string
          display_email: string | null
          avatar_url: string | null
          role_text: string | null
        }[]
      }
    }
    Enums: {
      app_role: "locataire" | "proprietaire"
      provider_job_category:
        | "electricien"
        | "plombier"
        | "serrurier"
        | "chauffagiste"
        | "peintre"
        | "autre"
      subscription_tier: "free" | "pro" | "premium"
      ticket_category:
        | "plomberie"
        | "electricite"
        | "serrurerie"
        | "peinture"
        | "chauffage"
        | "autre"
        | "entretien_courant"
        | "ampoules"
        | "joints"
        | "nettoyage"
        | "gros_oeuvre"
        | "chauffe_eau"
        | "toiture"
        | "vetuste"
      ticket_status:
        | "ouvert"
        | "assigne"
        | "en_cours"
        | "resolu"
        | "completed"
        | "reported"
        | "rdv_proposed"
        | "validation_required"
        | "in_progress"
        | "waiting_validation"
        | "pending_quote"
        | "cancelled"
        | "reschedule_requested"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["locataire", "proprietaire"],
      subscription_tier: ["free", "pro", "premium"],
      ticket_category: [
        "plomberie",
        "electricite",
        "serrurerie",
        "peinture",
        "chauffage",
        "autre",
      ],
      ticket_status: [
        "ouvert",
        "assigne",
        "en_cours",
        "resolu",
        "completed",
        "waiting_validation",
        "pending_quote",
        "cancelled",
        "reschedule_requested",
      ],
    },
  },
} as const
