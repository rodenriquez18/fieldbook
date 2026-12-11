export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          details: NonNullable<Json>;
          entity_id: string | null;
          entity_type: string;
          id: number;
          occurred_at: string;
          organization_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          details?: NonNullable<Json>;
          entity_id?: string | null;
          entity_type: string;
          id?: never;
          occurred_at?: string;
          organization_id?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          details?: NonNullable<Json>;
          entity_id?: string | null;
          entity_type?: string;
          id?: never;
          occurred_at?: string;
          organization_id?: string | null;
        };
        Relationships: [];
      };
      invites: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          created_by: string | null;
          email: string;
          expires_at: string;
          id: string;
          organization_id: string;
          revoked_at: string | null;
          roles: Database['public']['Enums']['app_role'][];
          token_hash: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          email: string;
          expires_at?: string;
          id?: string;
          organization_id: string;
          revoked_at?: string | null;
          roles: Database['public']['Enums']['app_role'][];
          token_hash: string;
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          email?: string;
          expires_at?: string;
          id?: string;
          organization_id?: string;
          revoked_at?: string | null;
          roles?: Database['public']['Enums']['app_role'][];
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'invites_accepted_by_fkey';
            columns: ['accepted_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invites_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'invites_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      job_effects: {
        Row: {
          effect: string;
          idempotency_key: string;
          recorded_at: string;
        };
        ComputedFields: never;
        Insert: {
          effect: string;
          idempotency_key: string;
          recorded_at?: string;
        };
        Update: {
          effect?: string;
          idempotency_key?: string;
          recorded_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'job_effects_idempotency_key_fkey';
            columns: ['idempotency_key'];
            isOneToOne: false;
            referencedRelation: 'jobs';
            referencedColumns: ['idempotency_key'];
          },
        ];
      };
      jobs: {
        Row: {
          attempts: number;
          created_at: string;
          finished_at: string | null;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          locked_by: string | null;
          locked_until: string | null;
          max_attempts: number;
          payload: NonNullable<Json>;
          run_after: string;
          status: Database['public']['Enums']['job_status'];
          timeout_seconds: number;
          type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          created_at?: string;
          finished_at?: string | null;
          id?: string;
          idempotency_key: string;
          last_error?: string | null;
          locked_by?: string | null;
          locked_until?: string | null;
          max_attempts?: number;
          payload?: NonNullable<Json>;
          run_after?: string;
          status?: Database['public']['Enums']['job_status'];
          timeout_seconds?: number;
          type: string;
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          created_at?: string;
          finished_at?: string | null;
          id?: string;
          idempotency_key?: string;
          last_error?: string | null;
          locked_by?: string | null;
          locked_until?: string | null;
          max_attempts?: number;
          payload?: NonNullable<Json>;
          run_after?: string;
          status?: Database['public']['Enums']['job_status'];
          timeout_seconds?: number;
          type?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      membership_roles: {
        Row: {
          granted_at: string;
          membership_id: string;
          role: Database['public']['Enums']['app_role'];
        };
        ComputedFields: never;
        Insert: {
          granted_at?: string;
          membership_id: string;
          role: Database['public']['Enums']['app_role'];
        };
        Update: {
          granted_at?: string;
          membership_id?: string;
          role?: Database['public']['Enums']['app_role'];
        };
        Relationships: [
          {
            foreignKeyName: 'membership_roles_membership_id_fkey';
            columns: ['membership_id'];
            isOneToOne: false;
            referencedRelation: 'memberships';
            referencedColumns: ['id'];
          },
        ];
      };
      memberships: {
        Row: {
          created_at: string;
          disabled_at: string | null;
          id: string;
          organization_id: string;
          status: Database['public']['Enums']['membership_status'];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          disabled_at?: string | null;
          id?: string;
          organization_id: string;
          status?: Database['public']['Enums']['membership_status'];
          user_id: string;
        };
        Update: {
          created_at?: string;
          disabled_at?: string | null;
          id?: string;
          organization_id?: string;
          status?: Database['public']['Enums']['membership_status'];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'memberships_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'memberships_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      organizations: {
        Row: {
          code: string;
          created_at: string;
          id: string;
          kind: Database['public']['Enums']['organization_kind'];
          name: string;
          time_zone: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          id?: string;
          kind: Database['public']['Enums']['organization_kind'];
          name: string;
          time_zone?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          id?: string;
          kind?: Database['public']['Enums']['organization_kind'];
          name?: string;
          time_zone?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          created_at: string;
          email: string;
          full_name: string;
          id: string;
          is_active: boolean;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email: string;
          full_name?: string;
          id: string;
          is_active?: boolean;
        };
        Update: {
          created_at?: string;
          email?: string;
          full_name?: string;
          id?: string;
          is_active?: boolean;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_invite: { Args: { p_token: string }; Returns: string };
      claim_job: {
        Args: { p_types?: string[]; p_worker: string };
        Returns: {
          attempts: number;
          created_at: string;
          finished_at: string | null;
          id: string;
          idempotency_key: string;
          last_error: string | null;
          locked_by: string | null;
          locked_until: string | null;
          max_attempts: number;
          payload: NonNullable<Json>;
          run_after: string;
          status: Database['public']['Enums']['job_status'];
          timeout_seconds: number;
          type: string;
          updated_at: string;
        }[];
        SetofOptions: {
          from: '*';
          to: 'jobs';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      complete_job: { Args: { p_job: string; p_worker: string }; Returns: boolean };
      create_invite: {
        Args: {
          p_email: string;
          p_org: string;
          p_roles: Database['public']['Enums']['app_role'][];
        };
        Returns: {
          invite_id: string;
          token: string;
        }[];
      };
      enqueue_job: {
        Args: {
          p_idempotency_key: string;
          p_max_attempts?: number;
          p_payload?: Json;
          p_run_after?: string;
          p_timeout_seconds?: number;
          p_type: string;
        };
        Returns: string;
      };
      fail_job: {
        Args: { p_error: string; p_job: string; p_worker: string };
        Returns: Database['public']['Enums']['job_status'];
      };
      job_effect_done: { Args: { p_effect: string; p_job: string }; Returns: boolean };
      list_invites: {
        Args: { p_org: string };
        Returns: {
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          roles: Database['public']['Enums']['app_role'][];
          status: string;
        }[];
      };
      record_job_effect: { Args: { p_effect: string; p_job: string }; Returns: boolean };
      resend_invite: { Args: { p_invite: string }; Returns: string };
      retry_dead_job: { Args: { p_job: string }; Returns: boolean };
      revoke_invite: { Args: { p_invite: string }; Returns: undefined };
      write_audit_event: {
        Args: {
          p_action: string;
          p_actor_id: string;
          p_details?: Json;
          p_entity_id: string;
          p_entity_type: string;
          p_organization_id?: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      app_role:
        | 'admin'
        | 'program_designer'
        | 'data_reviewer'
        | 'expert_reviewer'
        | 'payment_approver'
        | 'finance'
        | 'company_owner'
        | 'supervisor'
        | 'operator';
      job_status: 'queued' | 'running' | 'succeeded' | 'failed' | 'dead';
      membership_status: 'active' | 'disabled';
      organization_kind: 'datafield' | 'manufacturer' | 'expert_partner';
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      app_role: [
        'admin',
        'program_designer',
        'data_reviewer',
        'expert_reviewer',
        'payment_approver',
        'finance',
        'company_owner',
        'supervisor',
        'operator',
      ],
      job_status: ['queued', 'running', 'succeeded', 'failed', 'dead'],
      membership_status: ['active', 'disabled'],
      organization_kind: ['datafield', 'manufacturer', 'expert_partner'],
    },
  },
} as const;
