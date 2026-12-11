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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      admin_events: {
        Row: {
          action: string
          actor_id: string | null
          actor_name: string | null
          after: Json | null
          before: Json | null
          created_at: string
          id: string
          org_id: string
          subject_label: string | null
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_name?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          id?: string
          org_id: string
          subject_label?: string | null
          target_user_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_name?: string | null
          after?: Json | null
          before?: Json | null
          created_at?: string
          id?: string
          org_id?: string
          subject_label?: string | null
          target_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_auth_failures: {
        Row: {
          created_at: string
          id: number
          ip: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          ip: string
        }
        Update: {
          created_at?: string
          id?: never
          ip?: string
        }
        Relationships: []
      }
      agent_enrollments: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string
          id: string
          org_id: string
          revoked_at: string | null
          streamhub_id: string
          token_hash: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          org_id: string
          revoked_at?: string | null
          streamhub_id: string
          token_hash: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string
          id?: string
          org_id?: string
          revoked_at?: string | null
          streamhub_id?: string
          token_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_enrollments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_enrollments_streamhub_id_fkey"
            columns: ["streamhub_id"]
            isOneToOne: false
            referencedRelation: "streamhubs"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_events: {
        Row: {
          agent_id: string | null
          alert_id: string | null
          created_at: string
          event: string
          id: string
          input_id: string | null
          org_id: string
          payload: NonNullable<Json>
          resolved_count: number
          streamhub_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id?: string | null
          alert_id?: string | null
          created_at?: string
          event: string
          id?: string
          input_id?: string | null
          org_id: string
          payload?: NonNullable<Json>
          resolved_count?: number
          streamhub_id: string
        }
        Update: {
          agent_id?: string | null
          alert_id?: string | null
          created_at?: string
          event?: string
          id?: string
          input_id?: string | null
          org_id?: string
          payload?: NonNullable<Json>
          resolved_count?: number
          streamhub_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_events_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_events_alert_id_fkey"
            columns: ["alert_id"]
            isOneToOne: false
            referencedRelation: "alerts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_events_input_id_fkey"
            columns: ["input_id"]
            isOneToOne: false
            referencedRelation: "inputs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_events_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_events_streamhub_id_fkey"
            columns: ["streamhub_id"]
            isOneToOne: false
            referencedRelation: "streamhubs"
            referencedColumns: ["id"]
          },
        ]
      }
      agents: {
        Row: {
          dry_run: boolean | null
          hub_last_error: string | null
          hub_status: Database["public"]["Enums"]["hub_status"] | null
          hub_unreachable_since: string | null
          id: string
          last_poll_at: string | null
          last_seen_at: string | null
          org_id: string
          registered_at: string
          revoked_at: string | null
          started_at: string | null
          status: string
          streamhub_id: string
          token_hash: string
          version: string | null
          wake_topic: string
        }
        ComputedFields: never
        Insert: {
          dry_run?: boolean | null
          hub_last_error?: string | null
          hub_status?: Database["public"]["Enums"]["hub_status"] | null
          hub_unreachable_since?: string | null
          id?: string
          last_poll_at?: string | null
          last_seen_at?: string | null
          org_id: string
          registered_at?: string
          revoked_at?: string | null
          started_at?: string | null
          status?: string
          streamhub_id: string
          token_hash: string
          version?: string | null
          wake_topic?: string
        }
        Update: {
          dry_run?: boolean | null
          hub_last_error?: string | null
          hub_status?: Database["public"]["Enums"]["hub_status"] | null
          hub_unreachable_since?: string | null
          id?: string
          last_poll_at?: string | null
          last_seen_at?: string | null
          org_id?: string
          registered_at?: string
          revoked_at?: string | null
          started_at?: string | null
          status?: string
          streamhub_id?: string
          token_hash?: string
          version?: string | null
          wake_topic?: string
        }
        Relationships: [
          {
            foreignKeyName: "agents_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agents_streamhub_id_fkey"
            columns: ["streamhub_id"]
            isOneToOne: false
            referencedRelation: "streamhubs"
            referencedColumns: ["id"]
          },
        ]
      }
      alert_event_kinds: {
        Row: {
          event: string
          lasting: boolean
        }
        ComputedFields: never
        Insert: {
          event: string
          lasting: boolean
        }
        Update: {
          event?: string
          lasting?: boolean
        }
        Relationships: []
      }
      alert_rules: {
        Row: {
          active_from: string | null
          active_to: string | null
          created_at: string
          duration_s: number
          enabled: boolean
          event: string
          id: string
          notify_roles: Database["public"]["Enums"]["org_role"][]
          org_id: string
          threshold: number | null
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active_from?: string | null
          active_to?: string | null
          created_at?: string
          duration_s?: number
          enabled?: boolean
          event: string
          id?: string
          notify_roles?: Database["public"]["Enums"]["org_role"][]
          org_id: string
          threshold?: number | null
          timezone?: string
          updated_at?: string
        }
        Update: {
          active_from?: string | null
          active_to?: string | null
          created_at?: string
          duration_s?: number
          enabled?: boolean
          event?: string
          id?: string
          notify_roles?: Database["public"]["Enums"]["org_role"][]
          org_id?: string
          threshold?: number | null
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "alert_rules_event_fkey"
            columns: ["event"]
            isOneToOne: false
            referencedRelation: "alert_event_kinds"
            referencedColumns: ["event"]
          },
          {
            foreignKeyName: "alert_rules_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      alerts: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          acknowledged_by_name: string | null
          close_note: string | null
          event: string
          id: string
          input_id: string | null
          input_label: string | null
          notified_at: string | null
          notify_roles: Database["public"]["Enums"]["org_role"][]
          opened_at: string
          org_id: string
          payload: NonNullable<Json>
          push_notified_count: number | null
          push_recipient_count: number | null
          push_retries: number
          push_sent_at: string | null
          resolved_at: string | null
          resolved_by: string | null
          resolved_by_name: string | null
          rule_id: string | null
          silenced_at: string | null
          silenced_by: string | null
          silenced_by_name: string | null
          streamhub_id: string | null
          streamhub_label: string | null
          subject_key: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          acknowledged_by_name?: string | null
          close_note?: string | null
          event: string
          id?: string
          input_id?: string | null
          input_label?: string | null
          notified_at?: string | null
          notify_roles: Database["public"]["Enums"]["org_role"][]
          opened_at?: string
          org_id: string
          payload?: NonNullable<Json>
          push_notified_count?: number | null
          push_recipient_count?: number | null
          push_retries?: number
          push_sent_at?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_by_name?: string | null
          rule_id?: string | null
          silenced_at?: string | null
          silenced_by?: string | null
          silenced_by_name?: string | null
          streamhub_id?: string | null
          streamhub_label?: string | null
          subject_key: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          acknowledged_by_name?: string | null
          close_note?: string | null
          event?: string
          id?: string
          input_id?: string | null
          input_label?: string | null
          notified_at?: string | null
          notify_roles?: Database["public"]["Enums"]["org_role"][]
          opened_at?: string
          org_id?: string
          payload?: NonNullable<Json>
          push_notified_count?: number | null
          push_recipient_count?: number | null
          push_retries?: number
          push_sent_at?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          resolved_by_name?: string | null
          rule_id?: string | null
          silenced_at?: string | null
          silenced_by?: string | null
          silenced_by_name?: string | null
          streamhub_id?: string | null
          streamhub_label?: string | null
          subject_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "alerts_input_id_fkey"
            columns: ["input_id"]
            isOneToOne: false
            referencedRelation: "inputs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "alert_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerts_streamhub_id_fkey"
            columns: ["streamhub_id"]
            isOneToOne: false
            referencedRelation: "streamhubs"
            referencedColumns: ["id"]
          },
        ]
      }
      commands: {
        Row: {
          created_at: string
          error: string | null
          expires_at: string
          finished_at: string | null
          id: string
          input_id: string | null
          input_label: string | null
          late_at: string | null
          late_result: Json | null
          org_id: string
          output_label: string | null
          params: NonNullable<Json>
          replaced_input_label: string | null
          requested_by: string | null
          result: Json | null
          started_at: string | null
          status: Database["public"]["Enums"]["command_status"]
          streamhub_id: string | null
          streamhub_label: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          expires_at?: string
          finished_at?: string | null
          id?: string
          input_id?: string | null
          input_label?: string | null
          late_at?: string | null
          late_result?: Json | null
          org_id: string
          output_label?: string | null
          params?: NonNullable<Json>
          replaced_input_label?: string | null
          requested_by?: string | null
          result?: Json | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["command_status"]
          streamhub_id?: string | null
          streamhub_label?: string | null
          type: string
        }
        Update: {
          created_at?: string
          error?: string | null
          expires_at?: string
          finished_at?: string | null
          id?: string
          input_id?: string | null
          input_label?: string | null
          late_at?: string | null
          late_result?: Json | null
          org_id?: string
          output_label?: string | null
          params?: NonNullable<Json>
          replaced_input_label?: string | null
          requested_by?: string | null
          result?: Json | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["command_status"]
          streamhub_id?: string | null
          streamhub_label?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "commands_input_id_fkey"
            columns: ["input_id"]
            isOneToOne: false
            referencedRelation: "inputs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commands_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commands_streamhub_id_fkey"
            columns: ["streamhub_id"]
            isOneToOne: false
            referencedRelation: "streamhubs"
            referencedColumns: ["id"]
          },
        ]
      }
      input_assignments: {
        Row: {
          input_id: string
          org_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          input_id: string
          org_id: string
          user_id: string
        }
        Update: {
          input_id?: string
          org_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "input_assignments_input_id_fkey"
            columns: ["input_id"]
            isOneToOne: false
            referencedRelation: "inputs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "input_assignments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "input_assignments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      input_positions: {
        Row: {
          input_id: string
          lat: number
          lon: number
          org_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          input_id: string
          lat: number
          lon: number
          org_id: string
          updated_at?: string
        }
        Update: {
          input_id?: string
          lat?: number
          lon?: number
          org_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "input_positions_input_id_fkey"
            columns: ["input_id"]
            isOneToOne: true
            referencedRelation: "inputs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "input_positions_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      inputs: {
        Row: {
          channel_status: number
          connection_status: number
          custom_name: string | null
          display_name: string | null
          firmware: string | null
          hardware_id: string | null
          hub_index: number
          id: string
          message: string | null
          mission_id: string | null
          org_id: string
          preview_updated_at: string | null
          product: string | null
          quality: Database["public"]["Enums"]["input_quality"] | null
          recorder_status: number
          state: NonNullable<Json>
          streamhub_id: string
          uid: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_status?: number
          connection_status?: number
          custom_name?: string | null
          display_name?: string | null
          firmware?: string | null
          hardware_id?: string | null
          hub_index: number
          id?: string
          message?: string | null
          mission_id?: string | null
          org_id: string
          preview_updated_at?: string | null
          product?: string | null
          quality?: Database["public"]["Enums"]["input_quality"] | null
          recorder_status?: number
          state?: NonNullable<Json>
          streamhub_id: string
          uid: string
          updated_at?: string
        }
        Update: {
          channel_status?: number
          connection_status?: number
          custom_name?: string | null
          display_name?: string | null
          firmware?: string | null
          hardware_id?: string | null
          hub_index?: number
          id?: string
          message?: string | null
          mission_id?: string | null
          org_id?: string
          preview_updated_at?: string | null
          product?: string | null
          quality?: Database["public"]["Enums"]["input_quality"] | null
          recorder_status?: number
          state?: NonNullable<Json>
          streamhub_id?: string
          uid?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inputs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inputs_streamhub_id_fkey"
            columns: ["streamhub_id"]
            isOneToOne: false
            referencedRelation: "streamhubs"
            referencedColumns: ["id"]
          },
        ]
      }
      invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          org_id: string
          revoked_at: string | null
          role: Database["public"]["Enums"]["org_role"]
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          org_id: string
          revoked_at?: string | null
          role: Database["public"]["Enums"]["org_role"]
          token_hash: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          org_id?: string
          revoked_at?: string | null
          role?: Database["public"]["Enums"]["org_role"]
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      link_samples: {
        Row: {
          input_id: string
          link_name: string
          loss_pct: number | null
          rtt_ms: number | null
          rx_kbps: number | null
          ts: string
        }
        ComputedFields: never
        Insert: {
          input_id: string
          link_name: string
          loss_pct?: number | null
          rtt_ms?: number | null
          rx_kbps?: number | null
          ts?: string
        }
        Update: {
          input_id?: string
          link_name?: string
          loss_pct?: number | null
          rtt_ms?: number | null
          rx_kbps?: number | null
          ts?: string
        }
        Relationships: [
          {
            foreignKeyName: "link_samples_input_id_fkey"
            columns: ["input_id"]
            isOneToOne: false
            referencedRelation: "inputs"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          id: string
          org_id: string
          role: Database["public"]["Enums"]["org_role"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          org_id: string
          role: Database["public"]["Enums"]["org_role"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          org_id?: string
          role?: Database["public"]["Enums"]["org_role"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      org_quality_settings: {
        Row: {
          link_loss_bad_pct: number
          link_loss_warn_pct: number
          link_rtt_bad_ms: number
          link_rtt_warn_ms: number
          org_id: string
          residual_loss_bad_pct: number
          residual_loss_warn_pct: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          link_loss_bad_pct?: number
          link_loss_warn_pct?: number
          link_rtt_bad_ms?: number
          link_rtt_warn_ms?: number
          org_id: string
          residual_loss_bad_pct?: number
          residual_loss_warn_pct?: number
          updated_at?: string
        }
        Update: {
          link_loss_bad_pct?: number
          link_loss_warn_pct?: number
          link_rtt_bad_ms?: number
          link_rtt_warn_ms?: number
          org_id?: string
          residual_loss_bad_pct?: number
          residual_loss_warn_pct?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_quality_settings_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          created_by: string | null
          delete_after: string | null
          deletion_requested_at: string | null
          deletion_requested_by: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          delete_after?: string | null
          deletion_requested_at?: string | null
          deletion_requested_by?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          delete_after?: string | null
          deletion_requested_at?: string | null
          deletion_requested_by?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      outputs: {
        Row: {
          custom_name: string | null
          hub_key: string
          id: string
          input_id: string | null
          kind: Database["public"]["Enums"]["output_kind"]
          lockstate: boolean
          message: string | null
          mode: string | null
          name: string | null
          org_id: string
          present: boolean
          status: number
          streamhub_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          custom_name?: string | null
          hub_key: string
          id?: string
          input_id?: string | null
          kind: Database["public"]["Enums"]["output_kind"]
          lockstate?: boolean
          message?: string | null
          mode?: string | null
          name?: string | null
          org_id: string
          present?: boolean
          status?: number
          streamhub_id: string
          updated_at?: string
        }
        Update: {
          custom_name?: string | null
          hub_key?: string
          id?: string
          input_id?: string | null
          kind?: Database["public"]["Enums"]["output_kind"]
          lockstate?: boolean
          message?: string | null
          mode?: string | null
          name?: string | null
          org_id?: string
          present?: boolean
          status?: number
          streamhub_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outputs_input_id_fkey"
            columns: ["input_id"]
            isOneToOne: false
            referencedRelation: "inputs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outputs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outputs_streamhub_id_fkey"
            columns: ["streamhub_id"]
            isOneToOne: false
            referencedRelation: "streamhubs"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string
          id: string
          last_organization_id: string | null
          locale: string
          theme: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string
          id: string
          last_organization_id?: string | null
          locale?: string
          theme?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          last_organization_id?: string | null
          locale?: string
          theme?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_last_organization_id_fkey"
            columns: ["last_organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      streamhubs: {
        Row: {
          api_version: string | null
          capabilities: NonNullable<Json>
          firmware_approved: string | null
          firmware_version: string | null
          id: string
          is_simulated: boolean
          location: string | null
          name: string
          org_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          api_version?: string | null
          capabilities?: NonNullable<Json>
          firmware_approved?: string | null
          firmware_version?: string | null
          id?: string
          is_simulated?: boolean
          location?: string | null
          name: string
          org_id: string
          status?: string
        }
        Update: {
          api_version?: string | null
          capabilities?: NonNullable<Json>
          firmware_approved?: string | null
          firmware_version?: string | null
          id?: string
          is_simulated?: boolean
          location?: string | null
          name?: string
          org_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "streamhubs_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      watch_sessions: {
        Row: {
          expires_at: string
          input_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          expires_at?: string
          input_id: string
          user_id: string
        }
        Update: {
          expires_at?: string
          input_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "watch_sessions_input_id_fkey"
            columns: ["input_id"]
            isOneToOne: false
            referencedRelation: "inputs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "watch_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_invitation: { Args: { _token: string }; Returns: string }
      acknowledge_alert: { Args: { _id: string }; Returns: undefined }
      add_streamhub: {
        Args: { _location: string; _name: string; _org: string }
        Returns: Json
      }
      agent_authorize_preview: {
        Args: { _input_id: string; _mode: string }
        Returns: Json
      }
      agent_commit_preview: {
        Args: { _frame?: Json; _input_id: string; _mode: string }
        Returns: Json
      }
      agent_complete_command: { Args: { "": Json }; Returns: Json }
      agent_fetch_commands: { Args: { ""?: Json }; Returns: Json }
      agent_heartbeat: { Args: { "": Json }; Returns: Json }
      agent_report_event: {
        Args: {
          _event?: string
          _input?: string
          _payload?: Json
          _token?: string
        }
        Returns: Json
      }
      agent_report_links: { Args: { "": Json }; Returns: Json }
      agent_sync_state: { Args: { "": Json }; Returns: Json }
      approve_streamhub_firmware: { Args: { _hub: string }; Returns: undefined }
      audit_person: { Args: { _user: string }; Returns: Json }
      can_assign_role: {
        Args: {
          _actor: Database["public"]["Enums"]["org_role"]
          _target: Database["public"]["Enums"]["org_role"]
        }
        Returns: boolean
      }
      can_command: {
        Args: { _input_id: string; _type: string; _user_id: string }
        Returns: boolean
      }
      can_direct_org: { Args: { _org: string }; Returns: boolean }
      can_manage_org: { Args: { _org: string }; Returns: boolean }
      can_read_preview: { Args: { _name: string }; Returns: boolean }
      can_reset_member_mfa: {
        Args: { _org: string; _user: string }
        Returns: boolean
      }
      can_see_alert: {
        Args: {
          _input: string
          _org: string
          _roles: Database["public"]["Enums"]["org_role"][]
        }
        Returns: boolean
      }
      can_see_position: {
        Args: { _input: string; _org: string }
        Returns: boolean
      }
      cancel_organization_deletion: {
        Args: { _org: string }
        Returns: undefined
      }
      claim_alert_push: {
        Args: { _alert: string }
        Returns: {
          auth: string
          endpoint: string
          event: string
          input_label: string
          locale: string
          org_name: string
          p256dh: string
          payload: Json
          streamhub_label: string
          subscription_id: string
        }[]
      }
      close_alert: { Args: { _id: string; _note: string }; Returns: string }
      command_read_scope: { Args: { _org: string }; Returns: string }
      create_agent_enrollment: { Args: { _hub: string }; Returns: Json }
      create_invitation: {
        Args: {
          _email: string
          _org: string
          _role: Database["public"]["Enums"]["org_role"]
        }
        Returns: Json
      }
      create_organization: { Args: { _name: string }; Returns: string }
      get_invitation: { Args: { _token: string }; Returns: Json }
      has_fresh_code: { Args: Record<PropertyKey, never>; Returns: boolean }
      has_org_access: { Args: { _org: string }; Returns: boolean }
      is_org_member: { Args: { _org: string }; Returns: boolean }
      issue_agent_enrollment: { Args: { _hub: string }; Returns: Json }
      list_admin_log: {
        Args: {
          _action?: string
          _before?: string
          _before_id?: string
          _from?: string
          _limit?: number
          _org: string
          _search?: string
          _to?: string
          _user?: string
        }
        Returns: {
          action: string
          actor_id: string
          after: Json
          before: Json
          created_at: string
          id: string
          subject_label: string
          target_user_id: string
          user_email: string
          user_name: string
        }[]
      }
      list_admin_log_users: {
        Args: { _org: string }
        Returns: {
          user_email: string
          user_id: string
          user_name: string
        }[]
      }
      list_command_log: {
        Args: {
          _before?: string
          _before_id?: string
          _from?: string
          _input?: string
          _limit?: number
          _org: string
          _phase?: string
          _search?: string
          _to?: string
          _type?: string
          _user?: string
        }
        Returns: {
          created_at: string
          duration_ms: number
          error: string
          id: string
          input_id: string
          input_label: string
          late_at: string
          late_error: string
          late_status: string
          output_label: string
          params: Json
          phase: string
          replaced_input_label: string
          requested_by: string
          streamhub_label: string
          type: string
          user_email: string
          user_name: string
        }[]
      }
      list_command_log_users: {
        Args: { _org: string }
        Returns: {
          user_email: string
          user_id: string
          user_name: string
        }[]
      }
      list_org_members: {
        Args: { _org: string }
        Returns: {
          display_name: string
          email: string
          joined_at: string
          mfa_factors: number
          role: Database["public"]["Enums"]["org_role"]
          user_id: string
        }[]
      }
      log_admin_event: {
        Args: {
          _action: string
          _actor?: string
          _after: Json
          _before: Json
          _org: string
          _subject: string
          _target?: string
        }
        Returns: undefined
      }
      log_member_mfa_reset: {
        Args: { _actor: string; _org: string; _user: string }
        Returns: undefined
      }
      my_org_role: {
        Args: { _org: string }
        Returns: Database["public"]["Enums"]["org_role"]
      }
      org_suspended: { Args: { _org: string }; Returns: boolean }
      purge_deleted_organizations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      raise_alert: {
        Args: {
          _event: string
          _input: string
          _key: string
          _org: string
          _payload: Json
        }
        Returns: string
      }
      realtime_message_count: { Args: { _topic: string }; Returns: number }
      register_agent: {
        Args: { _ip?: string; _token: string; _version?: string }
        Returns: Json
      }
      remove_streamhub: { Args: { _hub: string }; Returns: undefined }
      rename_input: {
        Args: { _input: string; _name: string }
        Returns: undefined
      }
      rename_output: {
        Args: { _name: string; _output: string }
        Returns: undefined
      }
      report_alert_push: {
        Args: { _alert: string; _notified: number; _recipients: number }
        Returns: undefined
      }
      request_organization_deletion: {
        Args: { _name: string; _org: string }
        Returns: string
      }
      resolve_alert: {
        Args: { _event: string; _input: string; _key: string; _org: string }
        Returns: number
      }
      revoke_agent: { Args: { _agent: string }; Returns: undefined }
      revoke_invitation: { Args: { _id: string }; Returns: undefined }
      run_watchdog: { Args: Record<PropertyKey, never>; Returns: number }
      save_push_subscription: {
        Args: {
          _auth: string
          _endpoint: string
          _p256dh: string
          _user_agent: string
        }
        Returns: string
      }
      seed_alert_rules: { Args: { _org: string }; Returns: undefined }
      sim_assert_hub: { Args: { _hub: string }; Returns: string }
      sim_create_hub: {
        Args: { _org: string; _token_hash: string }
        Returns: string
      }
      sim_remove_hub: { Args: { _hub: string }; Returns: boolean }
      sim_report_event: {
        Args: { _event: string; _hub: string; _input: string; _payload: Json }
        Returns: Json
      }
      streamhub_enrollment: { Args: { _hub: string }; Returns: string }
      update_streamhub: {
        Args: { _hub: string; _location: string; _name: string }
        Returns: undefined
      }
    }
    Enums: {
      command_status:
        | "queued"
        | "running"
        | "done"
        | "failed"
        | "expired"
        | "rejected"
      hub_status: "ok" | "unreachable" | "auth_error"
      input_quality: "good" | "warn" | "bad"
      org_role: "owner" | "admin" | "regia" | "operatore" | "viewer"
      output_kind: "sdi" | "ndi" | "ip"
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
      command_status: [
        "queued",
        "running",
        "done",
        "failed",
        "expired",
        "rejected",
      ],
      hub_status: ["ok", "unreachable", "auth_error"],
      input_quality: ["good", "warn", "bad"],
      org_role: ["owner", "admin", "regia", "operatore", "viewer"],
      output_kind: ["sdi", "ndi", "ip"],
    },
  },
} as const
