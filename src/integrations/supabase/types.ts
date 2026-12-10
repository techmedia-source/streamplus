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
      agents: {
        Row: {
          hub_last_error: string | null
          hub_status: Database["public"]["Enums"]["hub_status"] | null
          id: string
          last_poll_at: string | null
          last_seen_at: string | null
          org_id: string
          status: string
          streamhub_id: string
          token_hash: string
          version: string | null
        }
        ComputedFields: never
        Insert: {
          hub_last_error?: string | null
          hub_status?: Database["public"]["Enums"]["hub_status"] | null
          id?: string
          last_poll_at?: string | null
          last_seen_at?: string | null
          org_id: string
          status?: string
          streamhub_id: string
          token_hash: string
          version?: string | null
        }
        Update: {
          hub_last_error?: string | null
          hub_status?: Database["public"]["Enums"]["hub_status"] | null
          id?: string
          last_poll_at?: string | null
          last_seen_at?: string | null
          org_id?: string
          status?: string
          streamhub_id?: string
          token_hash?: string
          version?: string | null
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
      commands: {
        Row: {
          created_at: string
          error: string | null
          expires_at: string
          finished_at: string | null
          id: string
          input_id: string | null
          input_label: string | null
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
          lat: number | null
          lon: number | null
          message: string | null
          mission_id: string | null
          org_id: string
          preview_updated_at: string | null
          product: string | null
          quality: Database["public"]["Enums"]["input_quality"] | null
          recorder_status: number
          state: NonNullable<Json>
          streamhub_id: string
          uid: string | null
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
          lat?: number | null
          lon?: number | null
          message?: string | null
          mission_id?: string | null
          org_id: string
          preview_updated_at?: string | null
          product?: string | null
          quality?: Database["public"]["Enums"]["input_quality"] | null
          recorder_status?: number
          state?: NonNullable<Json>
          streamhub_id: string
          uid?: string | null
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
          lat?: number | null
          lon?: number | null
          message?: string | null
          mission_id?: string | null
          org_id?: string
          preview_updated_at?: string | null
          product?: string | null
          quality?: Database["public"]["Enums"]["input_quality"] | null
          recorder_status?: number
          state?: NonNullable<Json>
          streamhub_id?: string
          uid?: string | null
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
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      outputs: {
        Row: {
          hub_key: string
          id: string
          input_id: string | null
          kind: Database["public"]["Enums"]["output_kind"]
          lockstate: boolean
          message: string | null
          mode: string | null
          name: string | null
          org_id: string
          status: number
          streamhub_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          hub_key: string
          id?: string
          input_id?: string | null
          kind: Database["public"]["Enums"]["output_kind"]
          lockstate?: boolean
          message?: string | null
          mode?: string | null
          name?: string | null
          org_id: string
          status?: number
          streamhub_id: string
          updated_at?: string
        }
        Update: {
          hub_key?: string
          id?: string
          input_id?: string | null
          kind?: Database["public"]["Enums"]["output_kind"]
          lockstate?: boolean
          message?: string | null
          mode?: string | null
          name?: string | null
          org_id?: string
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
      streamhubs: {
        Row: {
          api_version: string | null
          capabilities: NonNullable<Json>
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
      command_read_scope: { Args: { _org: string }; Returns: string }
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
      has_org_access: { Args: { _org: string }; Returns: boolean }
      is_org_member: { Args: { _org: string }; Returns: boolean }
      list_command_log: {
        Args: {
          _before?: string
          _before_id?: string
          _from?: string
          _input?: string
          _limit?: number
          _org: string
          _phase?: string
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
      my_org_role: {
        Args: { _org: string }
        Returns: Database["public"]["Enums"]["org_role"]
      }
      revoke_invitation: { Args: { _id: string }; Returns: undefined }
      sim_apply_tick: {
        Args: {
          _hub: string
          _inputs: Json
          _retention_seconds: number
          _samples: Json
        }
        Returns: number
      }
      sim_assert_hub: { Args: { _hub: string }; Returns: string }
      sim_complete_command: {
        Args: { _command: string; _effect: Json; _hub: string }
        Returns: boolean
      }
      sim_create_hub: {
        Args: { _inputs: Json; _org: string; _outputs: Json }
        Returns: string
      }
      sim_fail_command: {
        Args: { _command: string; _error: string; _hub: string }
        Returns: boolean
      }
      sim_remove_hub: { Args: { _hub: string }; Returns: boolean }
      sim_report_hub: {
        Args: {
          _error: string
          _hub: string
          _status: Database["public"]["Enums"]["hub_status"]
        }
        Returns: undefined
      }
      sim_send_preview: {
        Args: { _hub: string; _input: string; _payload: Json }
        Returns: boolean
      }
      sim_touch_previews: {
        Args: { _hub: string; _inputs: string[] }
        Returns: number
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
