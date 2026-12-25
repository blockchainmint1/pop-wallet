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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      app_releases: {
        Row: {
          build_number: number | null
          created_at: string
          download_url: string | null
          id: string
          ipfs_cid: string | null
          mandatory: boolean
          notes: string | null
          platform: string
          released_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          build_number?: number | null
          created_at?: string
          download_url?: string | null
          id?: string
          ipfs_cid?: string | null
          mandatory?: boolean
          notes?: string | null
          platform: string
          released_at?: string
          version: string
        }
        Update: {
          build_number?: number | null
          created_at?: string
          download_url?: string | null
          id?: string
          ipfs_cid?: string | null
          mandatory?: boolean
          notes?: string | null
          platform?: string
          released_at?: string
          version?: string
        }
        Relationships: []
      }
      blast_campaigns: {
        Row: {
          campaign_id: string
          created_at: string
          created_by: string | null
          finished_at: string | null
          from_email: string
          from_name: string
          html: string
          org_id: string
          preview_text: string | null
          recipients_raw: string
          reply_to: string | null
          sent_at: string | null
          subject: string
          total_recipients: number
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          created_at?: string
          created_by?: string | null
          finished_at?: string | null
          from_email: string
          from_name: string
          html: string
          org_id?: string
          preview_text?: string | null
          recipients_raw: string
          reply_to?: string | null
          sent_at?: string | null
          subject: string
          total_recipients?: number
        }
        Update: {
          campaign_id?: string
          created_at?: string
          created_by?: string | null
          finished_at?: string | null
          from_email?: string
          from_name?: string
          html?: string
          org_id?: string
          preview_text?: string | null
          recipients_raw?: string
          reply_to?: string | null
          sent_at?: string | null
          subject?: string
          total_recipients?: number
        }
        Relationships: [
          {
            foreignKeyName: "blast_campaigns_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      blast_recipients: {
        Row: {
          attempts: number
          campaign_id: string
          email: string
          error_message: string | null
          id: string
          org_id: string
          queued_at: string
          sent_at: string | null
          ses_message_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          campaign_id: string
          email: string
          error_message?: string | null
          id?: string
          org_id?: string
          queued_at?: string
          sent_at?: string | null
          ses_message_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          campaign_id?: string
          email?: string
          error_message?: string | null
          id?: string
          org_id?: string
          queued_at?: string
          sent_at?: string | null
          ses_message_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "blast_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "blast_campaigns"
            referencedColumns: ["campaign_id"]
          },
          {
            foreignKeyName: "blast_recipients_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      checkin_adjustments: {
        Row: {
          actor_id: string
          created_at: string
          id: string
          new_guests: number
          previous_guests: number
          signup_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          id?: string
          new_guests: number
          previous_guests: number
          signup_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          id?: string
          new_guests?: number
          previous_guests?: number
          signup_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkin_adjustments_signup_id_fkey"
            columns: ["signup_id"]
            isOneToOne: false
            referencedRelation: "event_signups"
            referencedColumns: ["id"]
          },
        ]
      }
      checkin_award_entitlements: {
        Row: {
          amount: number
          created_at: string
          heads: number
          id: string
          signup_id: string
          source_id: string
          wallet_address: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          heads: number
          id?: string
          signup_id: string
          source_id: string
          wallet_address?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          heads?: number
          id?: string
          signup_id?: string
          source_id?: string
          wallet_address?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checkin_award_entitlements_signup_id_fkey"
            columns: ["signup_id"]
            isOneToOne: false
            referencedRelation: "event_signups"
            referencedColumns: ["id"]
          },
        ]
      }
      claims: {
        Row: {
          base_reward: number
          created_at: string
          error: string | null
          event_id: string
          id: string
          lat: number | null
          lng: number | null
          org_id: string
          qr_payload: string | null
          quiz_reward: number
          referral_reward: number
          scanned_at: string
          status: Database["public"]["Enums"]["claim_status"]
          total: number
          tx_hash: string | null
          user_id: string
          wallet_address: string
        }
        ComputedFields: never
        Insert: {
          base_reward?: number
          created_at?: string
          error?: string | null
          event_id: string
          id?: string
          lat?: number | null
          lng?: number | null
          org_id?: string
          qr_payload?: string | null
          quiz_reward?: number
          referral_reward?: number
          scanned_at?: string
          status?: Database["public"]["Enums"]["claim_status"]
          total?: number
          tx_hash?: string | null
          user_id: string
          wallet_address: string
        }
        Update: {
          base_reward?: number
          created_at?: string
          error?: string | null
          event_id?: string
          id?: string
          lat?: number | null
          lng?: number | null
          org_id?: string
          qr_payload?: string | null
          quiz_reward?: number
          referral_reward?: number
          scanned_at?: string
          status?: Database["public"]["Enums"]["claim_status"]
          total?: number
          tx_hash?: string | null
          user_id?: string
          wallet_address?: string
        }
        Relationships: [
          {
            foreignKeyName: "claims_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "claims_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_templates: {
        Row: {
          created_at: string
          created_by: string | null
          html: string
          id: string
          name: string
          notes: string | null
          preview_text: string | null
          subject: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          html: string
          id?: string
          name: string
          notes?: string | null
          preview_text?: string | null
          subject?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          html?: string
          id?: string
          name?: string
          notes?: string | null
          preview_text?: string | null
          subject?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      email_wallets: {
        Row: {
          claimed_at: string | null
          claimed_by_user_id: string | null
          created_at: string
          derivation_index: number
          email: string
          wallet_address: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          claimed_by_user_id?: string | null
          created_at?: string
          derivation_index: number
          email: string
          wallet_address: string
        }
        Update: {
          claimed_at?: string | null
          claimed_by_user_id?: string | null
          created_at?: string
          derivation_index?: number
          email?: string
          wallet_address?: string
        }
        Relationships: []
      }
      event_quiz_questions: {
        Row: {
          correct_index: number
          created_at: string
          event_id: string
          id: string
          options: NonNullable<Json>
          org_id: string
          position: number
          question: string
          reward: number
        }
        ComputedFields: never
        Insert: {
          correct_index: number
          created_at?: string
          event_id: string
          id?: string
          options: NonNullable<Json>
          org_id?: string
          position?: number
          question: string
          reward?: number
        }
        Update: {
          correct_index?: number
          created_at?: string
          event_id?: string
          id?: string
          options?: NonNullable<Json>
          org_id?: string
          position?: number
          question?: string
          reward?: number
        }
        Relationships: [
          {
            foreignKeyName: "event_quiz_questions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_quiz_questions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      event_rsvps: {
        Row: {
          contact_number: string
          created_at: string
          email: string
          event_name: string
          event_slug: string
          full_name: string
          heard_from: string | null
          id: string
          notes: string | null
          party_size: number
        }
        ComputedFields: never
        Insert: {
          contact_number: string
          created_at?: string
          email: string
          event_name: string
          event_slug: string
          full_name: string
          heard_from?: string | null
          id?: string
          notes?: string | null
          party_size?: number
        }
        Update: {
          contact_number?: string
          created_at?: string
          email?: string
          event_name?: string
          event_slug?: string
          full_name?: string
          heard_from?: string | null
          id?: string
          notes?: string | null
          party_size?: number
        }
        Relationships: []
      }
      event_signups: {
        Row: {
          checked_in_at: string | null
          checked_in_by: string | null
          completed_activities: string[]
          created_at: string
          email: string
          event_id: string | null
          external_wallet: string | null
          full_name: string
          guest_count: number
          id: string
          instagram_handle: string | null
          is_friend: boolean
          mobile_number: string | null
          org_id: string
          pop_credits: number
          signed_up_at: string
          signup_source: string
          status: string
          telegram_handle: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          checked_in_at?: string | null
          checked_in_by?: string | null
          completed_activities?: string[]
          created_at?: string
          email: string
          event_id?: string | null
          external_wallet?: string | null
          full_name: string
          guest_count?: number
          id?: string
          instagram_handle?: string | null
          is_friend?: boolean
          mobile_number?: string | null
          org_id?: string
          pop_credits?: number
          signed_up_at?: string
          signup_source?: string
          status?: string
          telegram_handle?: string | null
          updated_at?: string
        }
        Update: {
          checked_in_at?: string | null
          checked_in_by?: string | null
          completed_activities?: string[]
          created_at?: string
          email?: string
          event_id?: string | null
          external_wallet?: string | null
          full_name?: string
          guest_count?: number
          id?: string
          instagram_handle?: string | null
          is_friend?: boolean
          mobile_number?: string | null
          org_id?: string
          pop_credits?: number
          signed_up_at?: string
          signup_source?: string
          status?: string
          telegram_handle?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_signups_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_signups_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          base_reward: number
          capacity: number | null
          cover_url: string | null
          created_at: string
          created_by: string | null
          description: string | null
          end_at: string
          id: string
          lat: number
          lng: number
          market_slug: string | null
          name: string
          org_id: string
          qr_active_minutes_before: number
          radius_m: number
          referral_reward: number
          slug: string | null
          start_at: string
          time_zone: string
          updated_at: string
          visibility: Database["public"]["Enums"]["event_visibility"]
        }
        ComputedFields: never
        Insert: {
          base_reward?: number
          capacity?: number | null
          cover_url?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          end_at: string
          id?: string
          lat: number
          lng: number
          market_slug?: string | null
          name: string
          org_id?: string
          qr_active_minutes_before?: number
          radius_m?: number
          referral_reward?: number
          slug?: string | null
          start_at: string
          time_zone?: string
          updated_at?: string
          visibility?: Database["public"]["Enums"]["event_visibility"]
        }
        Update: {
          base_reward?: number
          capacity?: number | null
          cover_url?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          end_at?: string
          id?: string
          lat?: number
          lng?: number
          market_slug?: string | null
          name?: string
          org_id?: string
          qr_active_minutes_before?: number
          radius_m?: number
          referral_reward?: number
          slug?: string | null
          start_at?: string
          time_zone?: string
          updated_at?: string
          visibility?: Database["public"]["Enums"]["event_visibility"]
        }
        Relationships: [
          {
            foreignKeyName: "events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      game_plays: {
        Row: {
          answers: NonNullable<Json>
          created_at: string
          email: string
          finished: boolean
          game_key: string
          id: string
          pop_awarded: number
          puzzle_date: string
          score: number
          solved: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          created_at?: string
          email?: string
          finished?: boolean
          game_key: string
          id?: string
          pop_awarded?: number
          puzzle_date: string
          score?: number
          solved?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          created_at?: string
          email?: string
          finished?: boolean
          game_key?: string
          id?: string
          pop_awarded?: number
          puzzle_date?: string
          score?: number
          solved?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_plays_game_key_fkey"
            columns: ["game_key"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["key"]
          },
        ]
      }
      game_puzzles: {
        Row: {
          created_at: string
          game_key: string
          id: string
          payload: NonNullable<Json>
          puzzle_date: string
          solution: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          game_key: string
          id?: string
          payload?: NonNullable<Json>
          puzzle_date: string
          solution?: NonNullable<Json>
        }
        Update: {
          created_at?: string
          game_key?: string
          id?: string
          payload?: NonNullable<Json>
          puzzle_date?: string
          solution?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "game_puzzles_game_key_fkey"
            columns: ["game_key"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["key"]
          },
        ]
      }
      games: {
        Row: {
          daily_cap_pop: number
          enabled: boolean
          key: string
          kind: string
          pop_reward: number
          settings: NonNullable<Json>
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          daily_cap_pop?: number
          enabled?: boolean
          key: string
          kind?: string
          pop_reward?: number
          settings?: NonNullable<Json>
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          daily_cap_pop?: number
          enabled?: boolean
          key?: string
          kind?: string
          pop_reward?: number
          settings?: NonNullable<Json>
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      give_recipients: {
        Row: {
          charity_code: string
          owner_address: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          charity_code: string
          owner_address: string
          updated_at?: string
        }
        Update: {
          charity_code?: string
          owner_address?: string
          updated_at?: string
        }
        Relationships: []
      }
      hme_link_confirmations: {
        Row: {
          attempts: number
          code_hash: string
          created_at: string
          email: string
          expires_at: string
          id: string
          member_id: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          created_at?: string
          email: string
          expires_at: string
          id: string
          member_id: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          member_id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      hme_member_identities: {
        Row: {
          created_at: string
          member_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          member_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          member_id?: string
          user_id?: string
        }
        Relationships: []
      }
      hme_sso_nonces: {
        Row: {
          created_at: string
          miner_id: string
          nonce: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          miner_id: string
          nonce: string
        }
        Update: {
          created_at?: string
          miner_id?: string
          nonce?: string
        }
        Relationships: []
      }
      market_news: {
        Row: {
          body: string | null
          created_at: string
          id: string
          link: string | null
          market_slug: string
          published_at: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          market_slug: string
          published_at?: string
          title: string
          updated_at?: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          market_slug?: string
          published_at?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      market_requests: {
        Row: {
          city: string
          country: string | null
          created_at: string
          email: string
          id: string
          name: string
          region: string | null
          status: string
          why: string | null
        }
        ComputedFields: never
        Insert: {
          city: string
          country?: string | null
          created_at?: string
          email: string
          id?: string
          name: string
          region?: string | null
          status?: string
          why?: string | null
        }
        Update: {
          city?: string
          country?: string | null
          created_at?: string
          email?: string
          id?: string
          name?: string
          region?: string | null
          status?: string
          why?: string | null
        }
        Relationships: []
      }
      merchants: {
        Row: {
          address: string | null
          category: string | null
          created_at: string
          id: string
          is_active: boolean
          lat: number | null
          lng: number | null
          logo_url: string | null
          market_slug: string
          name: string
          pop_per_visit: number
          sort_order: number
          updated_at: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          category?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          lat?: number | null
          lng?: number | null
          logo_url?: string | null
          market_slug: string
          name: string
          pop_per_visit?: number
          sort_order?: number
          updated_at?: string
          website?: string | null
        }
        Update: {
          address?: string | null
          category?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          lat?: number | null
          lng?: number | null
          logo_url?: string | null
          market_slug?: string
          name?: string
          pop_per_visit?: number
          sort_order?: number
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "merchants_market_slug_fkey"
            columns: ["market_slug"]
            isOneToOne: false
            referencedRelation: "pop_markets"
            referencedColumns: ["slug"]
          },
        ]
      }
      nectarpay_stores: {
        Row: {
          accepts: string[]
          category: string | null
          city: string | null
          country: string | null
          description: string | null
          first_seen_at: string
          hours: string | null
          id: string
          is_active: boolean
          last_seen_at: string
          lat: number | null
          listing: string
          lng: number | null
          logo_url: string | null
          name: string | null
          phone: string | null
          pin_source: string | null
          postal_code: string | null
          presence: string
          region: string | null
          slug: string | null
          source_updated_at: string | null
          status: string
          street: string | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          accepts?: string[]
          category?: string | null
          city?: string | null
          country?: string | null
          description?: string | null
          first_seen_at?: string
          hours?: string | null
          id: string
          is_active?: boolean
          last_seen_at?: string
          lat?: number | null
          listing?: string
          lng?: number | null
          logo_url?: string | null
          name?: string | null
          phone?: string | null
          pin_source?: string | null
          postal_code?: string | null
          presence?: string
          region?: string | null
          slug?: string | null
          source_updated_at?: string | null
          status?: string
          street?: string | null
          website?: string | null
        }
        Update: {
          accepts?: string[]
          category?: string | null
          city?: string | null
          country?: string | null
          description?: string | null
          first_seen_at?: string
          hours?: string | null
          id?: string
          is_active?: boolean
          last_seen_at?: string
          lat?: number | null
          listing?: string
          lng?: number | null
          logo_url?: string | null
          name?: string | null
          phone?: string | null
          pin_source?: string | null
          postal_code?: string | null
          presence?: string
          region?: string | null
          slug?: string | null
          source_updated_at?: string | null
          status?: string
          street?: string | null
          website?: string | null
        }
        Relationships: []
      }
      nectarpay_sync_state: {
        Row: {
          cursor: string | null
          id: number
          last_count: number | null
          last_error: string | null
          last_ok_at: string | null
          last_removed: number | null
          last_run_at: string | null
          last_status: string
          running_until: string | null
        }
        ComputedFields: never
        Insert: {
          cursor?: string | null
          id?: number
          last_count?: number | null
          last_error?: string | null
          last_ok_at?: string | null
          last_removed?: number | null
          last_run_at?: string | null
          last_status?: string
          running_until?: string | null
        }
        Update: {
          cursor?: string | null
          id?: number
          last_count?: number | null
          last_error?: string | null
          last_ok_at?: string | null
          last_removed?: number | null
          last_run_at?: string | null
          last_status?: string
          running_until?: string | null
        }
        Relationships: []
      }
      nfc_card_keys: {
        Row: {
          card_id: string
          created_at: string
          enc_key: string
        }
        ComputedFields: never
        Insert: {
          card_id: string
          created_at?: string
          enc_key: string
        }
        Update: {
          card_id?: string
          created_at?: string
          enc_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "nfc_card_keys_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: true
            referencedRelation: "nfc_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      nfc_card_payments: {
        Row: {
          amount_usd: number
          card_id: string
          created_at: string
          give_discount_pct: number | null
          give_recipient_address: string | null
          give_recipient_name: string | null
          id: string
          invoice_id: string
          merchant_name: string | null
          reason: string | null
          recipient: string
          status: string
          tsd_amount: number
          txid: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_usd: number
          card_id: string
          created_at?: string
          give_discount_pct?: number | null
          give_recipient_address?: string | null
          give_recipient_name?: string | null
          id?: string
          invoice_id: string
          merchant_name?: string | null
          reason?: string | null
          recipient: string
          status: string
          tsd_amount: number
          txid?: string | null
          updated_at?: string
        }
        Update: {
          amount_usd?: number
          card_id?: string
          created_at?: string
          give_discount_pct?: number | null
          give_recipient_address?: string | null
          give_recipient_name?: string | null
          id?: string
          invoice_id?: string
          merchant_name?: string | null
          reason?: string | null
          recipient?: string
          status?: string
          tsd_amount?: number
          txid?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "nfc_card_payments_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "nfc_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      nfc_cards: {
        Row: {
          created_at: string
          daily_usd: number
          enabled: boolean
          id: string
          killed_at: string | null
          label: string
          owner_address: string
          per_tap_usd: number
          pin_above_usd: number
          pin_fails: number
          pin_hash: string
          pin_salt: string
          pocket_address: string
          pocket_index: number
          return_address: string
          uid_hash: string
          uid_hint: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          daily_usd?: number
          enabled?: boolean
          id?: string
          killed_at?: string | null
          label: string
          owner_address: string
          per_tap_usd?: number
          pin_above_usd?: number
          pin_fails?: number
          pin_hash: string
          pin_salt: string
          pocket_address: string
          pocket_index: number
          return_address: string
          uid_hash: string
          uid_hint: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          daily_usd?: number
          enabled?: boolean
          id?: string
          killed_at?: string | null
          label?: string
          owner_address?: string
          per_tap_usd?: number
          pin_above_usd?: number
          pin_fails?: number
          pin_hash?: string
          pin_salt?: string
          pocket_address?: string
          pocket_index?: number
          return_address?: string
          uid_hash?: string
          uid_hint?: string
          updated_at?: string
        }
        Relationships: []
      }
      nfc_wallet_telegram: {
        Row: {
          created_at: string
          owner_address: string
          tg_chat_id: string | null
          tg_code: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          owner_address: string
          tg_chat_id?: string | null
          tg_code?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          owner_address?: string
          tg_chat_id?: string | null
          tg_code?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      onramp_orders: {
        Row: {
          account_mask: string | null
          amount_usd: number
          asset: string
          bank_name: string | null
          created_at: string
          failure_reason: string | null
          id: string
          plaid_account_id: string | null
          plaid_item_id: string | null
          provider: string
          reference: string
          status: string
          txid: string | null
          updated_at: string
          wallet_address: string
        }
        ComputedFields: never
        Insert: {
          account_mask?: string | null
          amount_usd: number
          asset?: string
          bank_name?: string | null
          created_at?: string
          failure_reason?: string | null
          id?: string
          plaid_account_id?: string | null
          plaid_item_id?: string | null
          provider?: string
          reference?: string
          status?: string
          txid?: string | null
          updated_at?: string
          wallet_address: string
        }
        Update: {
          account_mask?: string | null
          amount_usd?: number
          asset?: string
          bank_name?: string | null
          created_at?: string
          failure_reason?: string | null
          id?: string
          plaid_account_id?: string | null
          plaid_item_id?: string | null
          provider?: string
          reference?: string
          status?: string
          txid?: string | null
          updated_at?: string
          wallet_address?: string
        }
        Relationships: []
      }
      organization_members: {
        Row: {
          created_at: string
          id: string
          org_id: string
          role: Database["public"]["Enums"]["org_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          role?: Database["public"]["Enums"]["org_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          role?: Database["public"]["Enums"]["org_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_wallet_secrets: {
        Row: {
          created_at: string
          encrypted_wif: string
          encryption_key_id: string | null
          org_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          encrypted_wif: string
          encryption_key_id?: string | null
          org_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          encrypted_wif?: string
          encryption_key_id?: string | null
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_wallet_secrets_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          accent_color: string | null
          created_at: string
          created_by: string | null
          id: string
          is_featured: boolean
          logo_url: string | null
          minter_wallet_address: string | null
          name: string
          pop_token_name: string | null
          pop_token_symbol: string | null
          slug: string
          status: string
          tagline: string | null
          txc_property_id: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accent_color?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_featured?: boolean
          logo_url?: string | null
          minter_wallet_address?: string | null
          name: string
          pop_token_name?: string | null
          pop_token_symbol?: string | null
          slug: string
          status?: string
          tagline?: string | null
          txc_property_id?: number | null
          updated_at?: string
        }
        Update: {
          accent_color?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_featured?: boolean
          logo_url?: string | null
          minter_wallet_address?: string | null
          name?: string
          pop_token_name?: string | null
          pop_token_symbol?: string | null
          slug?: string
          status?: string
          tagline?: string | null
          txc_property_id?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      pop_awards: {
        Row: {
          amount: number
          claimed_at: string | null
          created_at: string
          email: string
          error: string | null
          id: string
          label: string | null
          org_id: string
          sent_at: string | null
          source: string
          source_id: string | null
          status: string
          tx_checked_at: string | null
          tx_hash: string | null
          wallet_address: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          claimed_at?: string | null
          created_at?: string
          email: string
          error?: string | null
          id?: string
          label?: string | null
          org_id?: string
          sent_at?: string | null
          source: string
          source_id?: string | null
          status?: string
          tx_checked_at?: string | null
          tx_hash?: string | null
          wallet_address: string
        }
        Update: {
          amount?: number
          claimed_at?: string | null
          created_at?: string
          email?: string
          error?: string | null
          id?: string
          label?: string | null
          org_id?: string
          sent_at?: string | null
          source?: string
          source_id?: string | null
          status?: string
          tx_checked_at?: string | null
          tx_hash?: string | null
          wallet_address?: string
        }
        Relationships: [
          {
            foreignKeyName: "pop_awards_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      pop_balance_mirror: {
        Row: {
          balance: number
          events_attended: number
          last_synced_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          events_attended?: number
          last_synced_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          events_attended?: number
          last_synced_at?: string
          user_id?: string
        }
        Relationships: []
      }
      pop_claims: {
        Row: {
          attempts: number
          created_at: string
          invoice_id: string | null
          next_try_at: string
          origin: string
          payer_addresses: string[]
          pop: number | null
          reason: string | null
          status: string
          txid: string
          updated_at: string
          wallet_address: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          invoice_id?: string | null
          next_try_at?: string
          origin: string
          payer_addresses: string[]
          pop?: number | null
          reason?: string | null
          status?: string
          txid: string
          updated_at?: string
          wallet_address: string
        }
        Update: {
          attempts?: number
          created_at?: string
          invoice_id?: string | null
          next_try_at?: string
          origin?: string
          payer_addresses?: string[]
          pop?: number | null
          reason?: string | null
          status?: string
          txid?: string
          updated_at?: string
          wallet_address?: string
        }
        Relationships: []
      }
      pop_markets: {
        Row: {
          city: string
          country: string
          created_at: string
          hero_copy: string | null
          id: string
          intro: string | null
          lat: number | null
          launched_at: string | null
          lng: number | null
          manager_bio: string | null
          manager_name: string | null
          manager_photo_url: string | null
          manager_title: string | null
          org_id: string | null
          region: string | null
          short_slug: string | null
          slug: string
          sort_order: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          city: string
          country?: string
          created_at?: string
          hero_copy?: string | null
          id?: string
          intro?: string | null
          lat?: number | null
          launched_at?: string | null
          lng?: number | null
          manager_bio?: string | null
          manager_name?: string | null
          manager_photo_url?: string | null
          manager_title?: string | null
          org_id?: string | null
          region?: string | null
          short_slug?: string | null
          slug: string
          sort_order?: number
          status?: string
          updated_at?: string
        }
        Update: {
          city?: string
          country?: string
          created_at?: string
          hero_copy?: string | null
          id?: string
          intro?: string | null
          lat?: number | null
          launched_at?: string | null
          lng?: number | null
          manager_bio?: string | null
          manager_name?: string | null
          manager_photo_url?: string | null
          manager_title?: string | null
          org_id?: string | null
          region?: string | null
          short_slug?: string | null
          slug?: string
          sort_order?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pop_markets_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      pop_mint_lock: {
        Row: {
          created_at: string
          holder: string | null
          id: number
          locked_until: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          holder?: string | null
          id?: number
          locked_until?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          holder?: string | null
          id?: number
          locked_until?: string
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          bio: string | null
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
          username: string | null
          wallet_address: string | null
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          updated_at?: string
          username?: string | null
          wallet_address?: string | null
        }
        Update: {
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
          username?: string | null
          wallet_address?: string | null
        }
        Relationships: []
      }
      push_campaigns: {
        Row: {
          audience: string
          body: string
          created_at: string
          created_by: string | null
          failed_count: number
          id: string
          sent_at: string | null
          sent_count: number
          status: string
          title: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          body: string
          created_at?: string
          created_by?: string | null
          failed_count?: number
          id?: string
          sent_at?: string | null
          sent_count?: number
          status?: string
          title: string
          url?: string | null
        }
        Update: {
          audience?: string
          body?: string
          created_at?: string
          created_by?: string | null
          failed_count?: number
          id?: string
          sent_at?: string | null
          sent_count?: number
          status?: string
          title?: string
          url?: string | null
        }
        Relationships: []
      }
      push_devices: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          last_seen_at: string
          platform: string
          token: string
          user_id: string | null
          wallet_address: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          last_seen_at?: string
          platform: string
          token: string
          user_id?: string | null
          wallet_address?: string | null
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          last_seen_at?: string
          platform?: string
          token?: string
          user_id?: string | null
          wallet_address?: string | null
        }
        Relationships: []
      }
      qr_codes: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          event_id: string | null
          expires_at: string
          id: string
          label: string
          lat: number | null
          lng: number | null
          org_id: string
          pop_reward: number
          radius_m: number | null
          single_use: boolean
          token: string
          updated_at: string
          use_count: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          event_id?: string | null
          expires_at: string
          id?: string
          label: string
          lat?: number | null
          lng?: number | null
          org_id?: string
          pop_reward: number
          radius_m?: number | null
          single_use?: boolean
          token: string
          updated_at?: string
          use_count?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          event_id?: string | null
          expires_at?: string
          id?: string
          label?: string
          lat?: number | null
          lng?: number | null
          org_id?: string
          pop_reward?: number
          radius_m?: number | null
          single_use?: boolean
          token?: string
          updated_at?: string
          use_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "qr_codes_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "qr_codes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      qr_redemptions: {
        Row: {
          code_id: string
          created_at: string
          id: string
          lat: number | null
          lng: number | null
          pop_amount: number
          status: string
          tx_hash: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_id: string
          created_at?: string
          id?: string
          lat?: number | null
          lng?: number | null
          pop_amount: number
          status: string
          tx_hash?: string | null
          user_id: string
        }
        Update: {
          code_id?: string
          created_at?: string
          id?: string
          lat?: number | null
          lng?: number | null
          pop_amount?: number
          status?: string
          tx_hash?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "qr_redemptions_code_id_fkey"
            columns: ["code_id"]
            isOneToOne: false
            referencedRelation: "qr_codes"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          created_at: string
          event_id: string
          id: string
          referee_id: string
          referrer_id: string
          reward: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          referee_id: string
          referrer_id: string
          reward?: number
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          referee_id?: string
          referrer_id?: string
          reward?: number
        }
        Relationships: [
          {
            foreignKeyName: "referrals_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      reward_ledger: {
        Row: {
          amount: number
          created_at: string
          id: string
          invoice_id: string
          kind: string
          market_slug: string | null
          program_id: string
          reason: string
          txid: string | null
          wallet_address: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          invoice_id: string
          kind: string
          market_slug?: string | null
          program_id: string
          reason: string
          txid?: string | null
          wallet_address: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          invoice_id?: string
          kind?: string
          market_slug?: string | null
          program_id?: string
          reason?: string
          txid?: string | null
          wallet_address?: string
        }
        Relationships: [
          {
            foreignKeyName: "reward_ledger_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "reward_programs"
            referencedColumns: ["id"]
          },
        ]
      }
      reward_programs: {
        Row: {
          community_balance: number
          community_credit_limit: number
          community_status: string
          created_at: string
          enabled: boolean
          id: string
          issue_type: string
          logo_url: string | null
          market_slug: string | null
          nectar_store_id: string
          omni_property_id: number | null
          rate_bps: number
          store_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          community_balance?: number
          community_credit_limit?: number
          community_status?: string
          created_at?: string
          enabled?: boolean
          id?: string
          issue_type?: string
          logo_url?: string | null
          market_slug?: string | null
          nectar_store_id: string
          omni_property_id?: number | null
          rate_bps?: number
          store_name: string
          updated_at?: string
        }
        Update: {
          community_balance?: number
          community_credit_limit?: number
          community_status?: string
          created_at?: string
          enabled?: boolean
          id?: string
          issue_type?: string
          logo_url?: string | null
          market_slug?: string | null
          nectar_store_id?: string
          omni_property_id?: number | null
          rate_bps?: number
          store_name?: string
          updated_at?: string
        }
        Relationships: []
      }
      reward_rules: {
        Row: {
          action_key: string
          created_at: string
          description: string | null
          enabled: boolean
          id: string
          label: string
          org_id: string
          pop_amount: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_key: string
          created_at?: string
          description?: string | null
          enabled?: boolean
          id?: string
          label: string
          org_id?: string
          pop_amount: number
          updated_at?: string
        }
        Update: {
          action_key?: string
          created_at?: string
          description?: string | null
          enabled?: boolean
          id?: string
          label?: string
          org_id?: string
          pop_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reward_rules_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      trivia_bank: {
        Row: {
          answer: number
          category: string
          created_at: string
          difficulty: number
          id: string
          options: NonNullable<Json>
          q: string
          source: string
          status: string
          used_on: string | null
        }
        ComputedFields: never
        Insert: {
          answer: number
          category: string
          created_at?: string
          difficulty?: number
          id?: string
          options: NonNullable<Json>
          q: string
          source?: string
          status?: string
          used_on?: string | null
        }
        Update: {
          answer?: number
          category?: string
          created_at?: string
          difficulty?: number
          id?: string
          options?: NonNullable<Json>
          q?: string
          source?: string
          status?: string
          used_on?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      wallet_backups: {
        Row: {
          ciphertext: string
          created_at: string
          iv: string
          salt: string
          updated_at: string
          user_id: string
          version: number
          wallet_address: string
        }
        ComputedFields: never
        Insert: {
          ciphertext: string
          created_at?: string
          iv: string
          salt: string
          updated_at?: string
          user_id: string
          version?: number
          wallet_address: string
        }
        Update: {
          ciphertext?: string
          created_at?: string
          iv?: string
          salt?: string
          updated_at?: string
          user_id?: string
          version?: number
          wallet_address?: string
        }
        Relationships: []
      }
      wallet_vault_backups: {
        Row: {
          blob: NonNullable<Json>
          created_at: string
          device_label: string | null
          id: string
          origin: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          blob: NonNullable<Json>
          created_at?: string
          device_label?: string | null
          id?: string
          origin?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          blob?: NonNullable<Json>
          created_at?: string
          device_label?: string | null
          id?: string
          origin?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      acquire_pop_mint_lock: {
        Args: { p_holder: string; p_ttl_seconds?: number }
        Returns: boolean
      }
      claim_nectarpay_sync: { Args: { p_minutes?: number }; Returns: boolean }
      claim_pop_award: {
        Args: { p_award_id: string }
        Returns: {
          amount: number
          claimed_at: string | null
          created_at: string
          email: string
          error: string | null
          id: string
          label: string | null
          org_id: string
          sent_at: string | null
          source: string
          source_id: string | null
          status: string
          tx_hash: string | null
          wallet_address: string
        }[]
        SetofOptions: {
          from: "*"
          to: "pop_awards"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      consume_qr_code: {
        Args: {
          p_code_id: string
          p_lat: number
          p_lng: number
          p_user_id: string
        }
        Returns: string
      }
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      email_queue_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      has_org_role: {
        Args: {
          _org_id: string
          _roles: Database["public"]["Enums"]["org_role"][]
          _user_id: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hme_link_attempt: {
        Args: { p_id: string }
        Returns: {
          attempts: number
          code_hash: string
          created_at: string
          email: string
          expires_at: string
          id: string
          member_id: string
          used_at: string | null
          user_id: string
        }[]
      }
      is_org_member: {
        Args: { _org_id: string; _user_id: string }
        Returns: boolean
      }
      move_to_dlq: {
        Args: {
          dlq_name: string
          message_id: number
          payload: Json
          source_queue: string
        }
        Returns: number
      }
      nfc_claim_approval: {
        Args: { p_approve: boolean; p_chat: string; p_payment: string }
        Returns: {
          amount_usd: number
          card_id: string
          created_at: string
          give_discount_pct: number | null
          give_recipient_address: string | null
          give_recipient_name: string | null
          id: string
          invoice_id: string
          merchant_name: string | null
          reason: string | null
          recipient: string
          status: string
          tsd_amount: number
          txid: string | null
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "nfc_card_payments"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      nfc_record_pin: {
        Args: { p_card: string; p_ok: boolean }
        Returns: number
      }
      nfc_reserve_payment: {
        Args: {
          p_card: string
          p_invoice: string
          p_merchant: string
          p_recipient: string
          p_tsd: number
          p_usd: number
        }
        Returns: {
          payment_id: string
          status: string
        }[]
      }
      pop_address_rank: {
        Args: { _address: string }
        Returns: {
          balance: number
          rank: number
          total: number
        }[]
      }
      read_email_batch: {
        Args: { batch_size: number; queue_name: string; vt: number }
        Returns: {
          message: Json
          msg_id: number
          read_ct: number
        }[]
      }
      release_pop_mint_lock: { Args: { p_holder: string }; Returns: undefined }
      upsert_nectarpay_stores: {
        Args: { p_rows: Json; p_touch?: boolean }
        Returns: number
      }
      user_owns_email: {
        Args: { _email: string; _user_id: string }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "user" | "gatekeeper"
      claim_status: "pending" | "minted" | "failed"
      event_visibility: "public" | "unlisted" | "private"
      org_role: "owner" | "admin" | "staff"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
      app_role: ["admin", "user", "gatekeeper"],
      claim_status: ["pending", "minted", "failed"],
      event_visibility: ["public", "unlisted", "private"],
      org_role: ["owner", "admin", "staff"],
    },
  },
} as const
