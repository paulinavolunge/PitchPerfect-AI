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
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      admin_activity_log: {
        Row: {
          action_type: string
          admin_user_id: string
          created_at: string | null
          details: Json | null
          id: string
          ip_address: unknown
          target_user_id: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action_type: string
          admin_user_id: string
          created_at?: string | null
          details?: Json | null
          id?: string
          ip_address?: unknown
          target_user_id?: string | null
          user_agent?: string | null
        }
        Update: {
          action_type?: string
          admin_user_id?: string
          created_at?: string | null
          details?: Json | null
          id?: string
          ip_address?: unknown
          target_user_id?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      ai_rounds: {
        Row: {
          acknowledged_at: string | null
          charged_at: string | null
          created_at: string
          id: string
          last_used_at: string
          scores: number
          session_key: string | null
          stt_calls: number
          subject: string
          tts_chars: number
          turns: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          charged_at?: string | null
          created_at?: string
          id?: string
          last_used_at?: string
          scores?: number
          session_key?: string | null
          stt_calls?: number
          subject: string
          tts_chars?: number
          turns?: number
          user_id?: string | null
        }
        Update: {
          acknowledged_at?: string | null
          charged_at?: string | null
          created_at?: string
          id?: string
          last_used_at?: string
          scores?: number
          session_key?: string | null
          stt_calls?: number
          subject?: string
          tts_chars?: number
          turns?: number
          user_id?: string | null
        }
        Relationships: []
      }
      ai_usage_daily: {
        Row: {
          bucket: string
          day: string
          units: number
        }
        ComputedFields: never
        Insert: {
          bucket: string
          day: string
          units: number
        }
        Update: {
          bucket?: string
          day?: string
          units?: number
        }
        Relationships: []
      }
      auth_rate_limits: {
        Row: {
          blocked_until: string | null
          created_at: string | null
          email: string
          failed_attempts: number | null
          id: string
          ip_address: unknown
          last_attempt: string | null
        }
        ComputedFields: never
        Insert: {
          blocked_until?: string | null
          created_at?: string | null
          email: string
          failed_attempts?: number | null
          id?: string
          ip_address: unknown
          last_attempt?: string | null
        }
        Update: {
          blocked_until?: string | null
          created_at?: string | null
          email?: string
          failed_attempts?: number | null
          id?: string
          ip_address?: unknown
          last_attempt?: string | null
        }
        Relationships: []
      }
      budget_prospect_sessions: {
        Row: {
          created_at: string
          document: NonNullable<Json>
          id: string
          owner: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document: NonNullable<Json>
          id: string
          owner: string
          version?: number
        }
        Update: {
          created_at?: string
          document?: NonNullable<Json>
          id?: string
          owner?: string
          version?: number
        }
        Relationships: []
      }
      coaching_feedback: {
        Row: {
          category: string | null
          created_at: string
          finding_text: string | null
          id: string
          round_id: string
          severity: number | null
          timestamp_sec: number | null
          user_id: string
          why_text: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          finding_text?: string | null
          id?: string
          round_id: string
          severity?: number | null
          timestamp_sec?: number | null
          user_id: string
          why_text?: string | null
        }
        Update: {
          category?: string | null
          created_at?: string
          finding_text?: string | null
          id?: string
          round_id?: string
          severity?: number | null
          timestamp_sec?: number | null
          user_id?: string
          why_text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "coaching_feedback_round_id_fkey"
            columns: ["round_id"]
            isOneToOne: false
            referencedRelation: "practice_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      data_access_logs: {
        Row: {
          accessed_at: string
          client_info: string | null
          id: string
          ip_address: unknown
          operation: string
          record_id: string | null
          success: boolean | null
          table_accessed: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          accessed_at?: string
          client_info?: string | null
          id?: string
          ip_address?: unknown
          operation: string
          record_id?: string | null
          success?: boolean | null
          table_accessed: string
          user_id?: string | null
        }
        Update: {
          accessed_at?: string
          client_info?: string | null
          id?: string
          ip_address?: unknown
          operation?: string
          record_id?: string | null
          success?: boolean | null
          table_accessed?: string
          user_id?: string | null
        }
        Relationships: []
      }
      email_prospect_sessions: {
        Row: {
          created_at: string
          document: NonNullable<Json>
          id: string
          owner: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document: NonNullable<Json>
          id: string
          owner: string
          version?: number
        }
        Update: {
          created_at?: string
          document?: NonNullable<Json>
          id?: string
          owner?: string
          version?: number
        }
        Relationships: []
      }
      login_events: {
        Row: {
          id: string
          ip_address: string | null
          login_timestamp: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          ip_address?: string | null
          login_timestamp?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          id?: string
          ip_address?: string | null
          login_timestamp?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      pending_credits: {
        Row: {
          consumed_at: string | null
          consumed_user_id: string | null
          created_at: string
          credits: number
          email: string
          id: string
          purchase_type: string
          reversal_reason: string | null
          reversed_at: string | null
          stripe_customer_id: string | null
          stripe_session_id: string
          stripe_subscription_id: string | null
        }
        ComputedFields: never
        Insert: {
          consumed_at?: string | null
          consumed_user_id?: string | null
          created_at?: string
          credits: number
          email: string
          id?: string
          purchase_type?: string
          reversal_reason?: string | null
          reversed_at?: string | null
          stripe_customer_id?: string | null
          stripe_session_id: string
          stripe_subscription_id?: string | null
        }
        Update: {
          consumed_at?: string | null
          consumed_user_id?: string | null
          created_at?: string
          credits?: number
          email?: string
          id?: string
          purchase_type?: string
          reversal_reason?: string | null
          reversed_at?: string | null
          stripe_customer_id?: string | null
          stripe_session_id?: string
          stripe_subscription_id?: string | null
        }
        Relationships: []
      }
      pitch_recordings: {
        Row: {
          audio_content: string | null
          audio_url: string | null
          created_at: string
          duration: number | null
          feedback: string | null
          id: string
          is_public: boolean | null
          score: number | null
          title: string | null
          transcript: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          audio_content?: string | null
          audio_url?: string | null
          created_at?: string
          duration?: number | null
          feedback?: string | null
          id?: string
          is_public?: boolean | null
          score?: number | null
          title?: string | null
          transcript?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          audio_content?: string | null
          audio_url?: string | null
          created_at?: string
          duration?: number | null
          feedback?: string | null
          id?: string
          is_public?: boolean | null
          score?: number | null
          title?: string | null
          transcript?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      practice_sessions: {
        Row: {
          completed_at: string
          created_at: string
          difficulty: string
          duration_seconds: number
          feedback_data: Json | null
          id: string
          industry: string
          reason: string | null
          scenario_type: string
          score: number | null
          status: string
          transcript: Json | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          created_at?: string
          difficulty: string
          duration_seconds?: number
          feedback_data?: Json | null
          id?: string
          industry: string
          reason?: string | null
          scenario_type: string
          score?: number | null
          status?: string
          transcript?: Json | null
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string
          created_at?: string
          difficulty?: string
          duration_seconds?: number
          feedback_data?: Json | null
          id?: string
          industry?: string
          reason?: string | null
          scenario_type?: string
          score?: number | null
          status?: string
          transcript?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      role_change_log: {
        Row: {
          action: string
          changed_by: string
          id: string
          ip_address: unknown
          new_role: string
          old_role: string | null
          target_user_id: string
          timestamp: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_by: string
          id?: string
          ip_address?: unknown
          new_role: string
          old_role?: string | null
          target_user_id: string
          timestamp?: string | null
          user_agent?: string | null
        }
        Update: {
          action?: string
          changed_by?: string
          id?: string
          ip_address?: unknown
          new_role?: string
          old_role?: string | null
          target_user_id?: string
          timestamp?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      sales_scripts: {
        Row: {
          content: string
          created_at: string
          id: string
          is_public: boolean | null
          private_notes: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          is_public?: boolean | null
          private_notes?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          is_public?: boolean | null
          private_notes?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      security_audit_summary: {
        Row: {
          created_at: string
          date: string
          event_count: number | null
          event_type: string
          id: string
          severity_level: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date?: string
          event_count?: number | null
          event_type: string
          id?: string
          severity_level?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          date?: string
          event_count?: number | null
          event_type?: string
          id?: string
          severity_level?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      security_events: {
        Row: {
          created_at: string
          event_details: Json | null
          event_type: string
          id: string
          ip_address: unknown
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_details?: Json | null
          event_type: string
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          event_details?: Json | null
          event_type?: string
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      security_logs: {
        Row: {
          created_at: string | null
          event_details: Json | null
          event_type: string
          id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          event_details?: Json | null
          event_type: string
          id?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          event_details?: Json | null
          event_type?: string
          id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      streak_events: {
        Row: {
          created_at: string
          event_type: string
          id: string
          milestone_value: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_type: string
          id?: string
          milestone_value?: number | null
          user_id: string
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          milestone_value?: number | null
          user_id?: string
        }
        Relationships: []
      }
      subscribers: {
        Row: {
          created_at: string
          email: string
          id: string
          stripe_customer_id: string | null
          subscribed: boolean
          subscription_end: string | null
          subscription_tier: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          stripe_customer_id?: string | null
          subscribed?: boolean
          subscription_end?: string | null
          subscription_tier?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          stripe_customer_id?: string | null
          subscribed?: boolean
          subscription_end?: string | null
          subscription_tier?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      upgrade_prompt_events: {
        Row: {
          converted: boolean
          created_at: string
          dismissed_at: string | null
          id: string
          trigger: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          converted?: boolean
          created_at?: string
          dismissed_at?: string | null
          id?: string
          trigger: string
          user_id: string
        }
        Update: {
          converted?: boolean
          created_at?: string
          dismissed_at?: string | null
          id?: string
          trigger?: string
          user_id?: string
        }
        Relationships: []
      }
      usage_log: {
        Row: {
          credits_used: number
          feature_used: string
          id: string
          timestamp: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          credits_used: number
          feature_used: string
          id?: string
          timestamp?: string
          user_id?: string | null
        }
        Update: {
          credits_used?: number
          feature_used?: string
          id?: string
          timestamp?: string
          user_id?: string | null
        }
        Relationships: []
      }
      user_login_events: {
        Row: {
          id: number
          login_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: never
          login_at?: string
          user_id: string
        }
        Update: {
          id?: never
          login_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_performance: {
        Row: {
          created_at: string
          feedback_details: string | null
          id: string
          metrics: Json | null
          notes: string | null
          score: number | null
          session_date: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          feedback_details?: string | null
          id?: string
          metrics?: Json | null
          notes?: string | null
          score?: number | null
          session_date?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          feedback_details?: string | null
          id?: string
          metrics?: Json | null
          notes?: string | null
          score?: number | null
          session_date?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_profiles: {
        Row: {
          created_at: string | null
          credits_remaining: number
          id: string
          is_premium: boolean | null
          role: string | null
          streak_freezes_available: number
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscription_plan: string | null
          trial_used: boolean
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          credits_remaining?: number
          id: string
          is_premium?: boolean | null
          role?: string | null
          streak_freezes_available?: number
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_plan?: string | null
          trial_used?: boolean
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          credits_remaining?: number
          id?: string
          is_premium?: boolean | null
          role?: string | null
          streak_freezes_available?: number
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_plan?: string | null
          trial_used?: boolean
          updated_at?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          assigned_at: string | null
          assigned_by: string | null
          id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string | null
          assigned_by?: string | null
          id?: string
          role: string
          user_id: string
        }
        Update: {
          assigned_at?: string | null
          assigned_by?: string | null
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      visitor_pings: {
        Row: {
          created_at: string
          id: number
          path: string | null
          visitor_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          path?: string | null
          visitor_id: string
        }
        Update: {
          created_at?: string
          id?: never
          path?: string | null
          visitor_id?: string
        }
        Relationships: []
      }
      voice_rate_limits: {
        Row: {
          blocked_until: string | null
          created_at: string
          id: string
          ip_address: unknown
          request_count: number | null
          updated_at: string
          user_id: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          blocked_until?: string | null
          created_at?: string
          id?: string
          ip_address: unknown
          request_count?: number | null
          updated_at?: string
          user_id: string
          window_start?: string
        }
        Update: {
          blocked_until?: string | null
          created_at?: string
          id?: string
          ip_address?: unknown
          request_count?: number | null
          updated_at?: string
          user_id?: string
          window_start?: string
        }
        Relationships: []
      }
    }
    Views: {
      public_sales_scripts: {
        Row: {
          content: string | null
          created_at: string | null
          id: string | null
          is_public: boolean | null
          title: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          created_at?: string | null
          id?: string | null
          is_public?: boolean | null
          title?: string | null
          updated_at?: string | null
        }
        Update: {
          content?: string | null
          created_at?: string | null
          id?: string | null
          is_public?: boolean | null
          title?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      admit_ai_round: {
        Args: {
          p_cost: number
          p_feature: string
          p_session: string
          p_subject: string
          p_user_id: string
        }
        Returns: string
      }
      atomic_deduct_credits: {
        Args: {
          p_credits_to_deduct?: number
          p_feature_used: string
          p_user_id: string
        }
        Returns: Json
      }
      check_privilege_escalation: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      check_rate_limit: {
        Args: { p_action?: string; p_ip_address: unknown; p_user_id: string }
        Returns: Json
      }
      check_user_permission: {
        Args: { p_required_role?: string; p_user_id: string }
        Returns: boolean
      }
      cleanup_expired_rate_limits: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      cleanup_old_log_data: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      consume_ai_quota: {
        Args: {
          p_cost: number
          p_feature: string
          p_global_limit?: number
          p_limit: number
          p_subject: string
        }
        Returns: boolean
      }
      deduct_credits_and_log_usage: {
        Args: {
          p_credits_to_deduct: number
          p_feature_used: string
          p_user_id: string
        }
        Returns: boolean
      }
      get_user_id_by_email: { Args: { p_email: string }; Returns: string }
      get_user_streak: { Args: { p_user_id: string }; Returns: number }
      get_user_weakest_area: { Args: { p_user_id: string }; Returns: string }
      grant_pending_purchases: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      initialize_admin_system: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_authenticated_user: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      is_emergency_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_verified_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      log_admin_activity: {
        Args: {
          p_action_type: string
          p_details?: Json
          p_target_user_id?: string
        }
        Returns: undefined
      }
      log_security_event: {
        Args: {
          p_event_details?: Json
          p_event_type: string
          p_user_id?: string
        }
        Returns: undefined
      }
      manage_subscription: {
        Args: {
          p_email: string
          p_stripe_customer_id?: string
          p_subscribed?: boolean
          p_subscription_end?: string
          p_subscription_tier?: string
        }
        Returns: Json
      }
      report_client_security_event: {
        Args: {
          p_event_details?: Json
          p_event_type: string
          p_user_id?: string
        }
        Returns: undefined
      }
      reverse_credit_pack: {
        Args: { p_reason: string; p_stripe_session_id: string }
        Returns: Json
      }
      safe_create_profile: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      sanitize_error_message: {
        Args: { p_error_message: string }
        Returns: string
      }
      secure_deduct_credits_and_log_usage: {
        Args: { p_feature_used: string; p_user_id: string }
        Returns: Json
      }
      secure_validate_file_upload: {
        Args: {
          p_file_name: string
          p_file_size: number
          p_file_type: string
          p_user_id?: string
        }
        Returns: Json
      }
      security_health_check: { Args: Record<PropertyKey, never>; Returns: Json }
      validate_content_safety: {
        Args: { p_content: string; p_user_id?: string }
        Returns: Json
      }
      validate_file_upload: {
        Args: {
          p_file_name: string
          p_file_size: number
          p_file_type: string
          p_user_id?: string
        }
        Returns: Json
      }
      validate_voice_input: {
        Args: { p_input: string; p_user_id?: string }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
