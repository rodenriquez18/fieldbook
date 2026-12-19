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
      agreement_acceptances: {
        Row: {
          accepted_at: string;
          accepted_by: string;
          agreement_id: string;
          full_name: string | null;
          id: string;
          ip_address: string | null;
          job_title: string | null;
          terms_sha256: string | null;
          user_agent: string | null;
          version: number | null;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string;
          accepted_by: string;
          agreement_id: string;
          full_name?: string | null;
          id?: string;
          ip_address?: string | null;
          job_title?: string | null;
          terms_sha256?: string | null;
          user_agent?: string | null;
          version?: number | null;
        };
        Update: {
          accepted_at?: string;
          accepted_by?: string;
          agreement_id?: string;
          full_name?: string | null;
          id?: string;
          ip_address?: string | null;
          job_title?: string | null;
          terms_sha256?: string | null;
          user_agent?: string | null;
          version?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'agreement_acceptances_accepted_by_fkey';
            columns: ['accepted_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agreement_acceptances_agreement_id_fkey';
            columns: ['agreement_id'];
            isOneToOne: true;
            referencedRelation: 'agreements';
            referencedColumns: ['id'];
          },
        ];
      };
      agreement_declines: {
        Row: {
          agreement_id: string;
          declined_at: string;
          declined_by: string;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          agreement_id: string;
          declined_at?: string;
          declined_by: string;
          reason: string;
        };
        Update: {
          agreement_id?: string;
          declined_at?: string;
          declined_by?: string;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'agreement_declines_agreement_id_fkey';
            columns: ['agreement_id'];
            isOneToOne: true;
            referencedRelation: 'agreements';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agreement_declines_declined_by_fkey';
            columns: ['declined_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      agreement_templates: {
        Row: {
          body: string;
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name: string;
          version: number;
        };
        Update: {
          body?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'agreement_templates_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      agreements: {
        Row: {
          created_at: string;
          created_by: string | null;
          currency: string;
          datafield_entity: string;
          deposit_minor: number;
          early_close_terms: string;
          end_date: string | null;
          id: string;
          invoice_required: boolean;
          organization_id: string;
          partial_data_terms: string;
          payment_due_days: number | null;
          payment_schedule: string;
          payment_terms: Database['public']['Enums']['payment_terms'];
          permitted_uses: string[];
          production_milestone_pct: number | null;
          program_id: string;
          rate_per_run_minor: number;
          rounding_rule: string;
          runs_assigned: number | null;
          sla_cap_pct: number | null;
          sla_correction_pct: number | null;
          sla_invalid_pct: number | null;
          sla_late_observation_pct: number | null;
          sla_late_production_pct: number | null;
          sla_missed_observation_pct: number | null;
          sla_production_days: number | null;
          start_date: string | null;
          template_id: string | null;
          terms_sha256: string | null;
          terms_text: string;
          version: number;
          withdrawn_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          currency: string;
          datafield_entity?: string;
          deposit_minor?: number;
          early_close_terms?: string;
          end_date?: string | null;
          id?: string;
          invoice_required?: boolean;
          organization_id: string;
          partial_data_terms?: string;
          payment_due_days?: number | null;
          payment_schedule?: string;
          payment_terms?: Database['public']['Enums']['payment_terms'];
          permitted_uses?: string[];
          production_milestone_pct?: number | null;
          program_id: string;
          rate_per_run_minor: number;
          rounding_rule?: string;
          runs_assigned?: number | null;
          sla_cap_pct?: number | null;
          sla_correction_pct?: number | null;
          sla_invalid_pct?: number | null;
          sla_late_observation_pct?: number | null;
          sla_late_production_pct?: number | null;
          sla_missed_observation_pct?: number | null;
          sla_production_days?: number | null;
          start_date?: string | null;
          template_id?: string | null;
          terms_sha256?: string | null;
          terms_text?: string;
          version: number;
          withdrawn_at?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          datafield_entity?: string;
          deposit_minor?: number;
          early_close_terms?: string;
          end_date?: string | null;
          id?: string;
          invoice_required?: boolean;
          organization_id?: string;
          partial_data_terms?: string;
          payment_due_days?: number | null;
          payment_schedule?: string;
          payment_terms?: Database['public']['Enums']['payment_terms'];
          permitted_uses?: string[];
          production_milestone_pct?: number | null;
          program_id?: string;
          rate_per_run_minor?: number;
          rounding_rule?: string;
          runs_assigned?: number | null;
          sla_cap_pct?: number | null;
          sla_correction_pct?: number | null;
          sla_invalid_pct?: number | null;
          sla_late_observation_pct?: number | null;
          sla_late_production_pct?: number | null;
          sla_missed_observation_pct?: number | null;
          sla_production_days?: number | null;
          start_date?: string | null;
          template_id?: string | null;
          terms_sha256?: string | null;
          terms_text?: string;
          version?: number;
          withdrawn_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'agreements_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agreements_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agreements_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agreements_template_id_fkey';
            columns: ['template_id'];
            isOneToOne: false;
            referencedRelation: 'agreement_templates';
            referencedColumns: ['id'];
          },
        ];
      };
      ai_reviews: {
        Row: {
          created_at: string;
          detail: string;
          evidence_id: string;
          id: string;
          model: string;
          model_version: string;
          prompt_version: string;
          provider: string;
          result: NonNullable<Json>;
          status: Database['public']['Enums']['ai_review_status'];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          detail?: string;
          evidence_id: string;
          id?: string;
          model: string;
          model_version?: string;
          prompt_version: string;
          provider?: string;
          result?: NonNullable<Json>;
          status: Database['public']['Enums']['ai_review_status'];
        };
        Update: {
          created_at?: string;
          detail?: string;
          evidence_id?: string;
          id?: string;
          model?: string;
          model_version?: string;
          prompt_version?: string;
          provider?: string;
          result?: NonNullable<Json>;
          status?: Database['public']['Enums']['ai_review_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'ai_reviews_evidence_id_fkey';
            columns: ['evidence_id'];
            isOneToOne: false;
            referencedRelation: 'evidence';
            referencedColumns: ['id'];
          },
        ];
      };
      approved_equipment: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          model: string;
          name: string;
          notes: string;
          retired_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          model?: string;
          name: string;
          notes?: string;
          retired_at?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          model?: string;
          name?: string;
          notes?: string;
          retired_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'approved_equipment_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      archive_events: {
        Row: {
          created_at: string;
          detail: string;
          file_copy_id: string;
          id: string;
          outcome: string;
          program_id: string;
          reasons: string[];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          detail?: string;
          file_copy_id: string;
          id?: string;
          outcome: string;
          program_id: string;
          reasons?: string[];
        };
        Update: {
          created_at?: string;
          detail?: string;
          file_copy_id?: string;
          id?: string;
          outcome?: string;
          program_id?: string;
          reasons?: string[];
        };
        Relationships: [
          {
            foreignKeyName: 'archive_events_file_copy_id_fkey';
            columns: ['file_copy_id'];
            isOneToOne: false;
            referencedRelation: 'file_copies';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'archive_events_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
        ];
      };
      assignments: {
        Row: {
          closed_early_at: string | null;
          closed_early_by: string | null;
          closed_early_on: string | null;
          closed_early_reason: string | null;
          contract_value_minor: number;
          created_at: string;
          id: string;
          location_consent_at: string | null;
          location_consent_by: string | null;
          organization_id: string;
          program_id: string;
          program_manager_id: string | null;
          protocol_version_id: string;
          qualification_id: string;
        };
        ComputedFields: never;
        Insert: {
          closed_early_at?: string | null;
          closed_early_by?: string | null;
          closed_early_on?: string | null;
          closed_early_reason?: string | null;
          contract_value_minor: number;
          created_at?: string;
          id?: string;
          location_consent_at?: string | null;
          location_consent_by?: string | null;
          organization_id: string;
          program_id: string;
          program_manager_id?: string | null;
          protocol_version_id: string;
          qualification_id: string;
        };
        Update: {
          closed_early_at?: string | null;
          closed_early_by?: string | null;
          closed_early_on?: string | null;
          closed_early_reason?: string | null;
          contract_value_minor?: number;
          created_at?: string;
          id?: string;
          location_consent_at?: string | null;
          location_consent_by?: string | null;
          organization_id?: string;
          program_id?: string;
          program_manager_id?: string | null;
          protocol_version_id?: string;
          qualification_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'assignments_closed_early_by_fkey';
            columns: ['closed_early_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'assignments_location_consent_by_fkey';
            columns: ['location_consent_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'assignments_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'assignments_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'assignments_program_manager_id_fkey';
            columns: ['program_manager_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'assignments_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'assignments_qualification_id_fkey';
            columns: ['qualification_id'];
            isOneToOne: false;
            referencedRelation: 'program_qualifications';
            referencedColumns: ['id'];
          },
        ];
      };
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
      audits: {
        Row: {
          closed_at: string | null;
          closed_by: string | null;
          id: string;
          kind: Database['public']['Enums']['audit_kind'];
          opened_at: string;
          opened_by: string | null;
          reason: string;
          result_note: string;
          run_id: string;
          status: Database['public']['Enums']['audit_status'];
        };
        ComputedFields: never;
        Insert: {
          closed_at?: string | null;
          closed_by?: string | null;
          id?: string;
          kind: Database['public']['Enums']['audit_kind'];
          opened_at?: string;
          opened_by?: string | null;
          reason: string;
          result_note?: string;
          run_id: string;
          status?: Database['public']['Enums']['audit_status'];
        };
        Update: {
          closed_at?: string | null;
          closed_by?: string | null;
          id?: string;
          kind?: Database['public']['Enums']['audit_kind'];
          opened_at?: string;
          opened_by?: string | null;
          reason?: string;
          result_note?: string;
          run_id?: string;
          status?: Database['public']['Enums']['audit_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'audits_closed_by_fkey';
            columns: ['closed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'audits_opened_by_fkey';
            columns: ['opened_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'audits_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      batch_charges: {
        Row: {
          correction_reason: string | null;
          created_at: string;
          formula_quantity: number;
          id: string;
          ingredient_id: string;
          lot_number: string;
          material_receipt_id: string | null;
          note: string;
          outside_tolerance: boolean;
          quantity: number;
          recorded_by: string;
          run_id: string;
          run_revision: number | null;
          superseded_by: string | null;
          unit: string;
        };
        ComputedFields: never;
        Insert: {
          correction_reason?: string | null;
          created_at?: string;
          formula_quantity: number;
          id?: string;
          ingredient_id: string;
          lot_number: string;
          material_receipt_id?: string | null;
          note?: string;
          outside_tolerance?: boolean;
          quantity: number;
          recorded_by: string;
          run_id: string;
          run_revision?: number | null;
          superseded_by?: string | null;
          unit: string;
        };
        Update: {
          correction_reason?: string | null;
          created_at?: string;
          formula_quantity?: number;
          id?: string;
          ingredient_id?: string;
          lot_number?: string;
          material_receipt_id?: string | null;
          note?: string;
          outside_tolerance?: boolean;
          quantity?: number;
          recorded_by?: string;
          run_id?: string;
          run_revision?: number | null;
          superseded_by?: string | null;
          unit?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'batch_charges_ingredient_id_fkey';
            columns: ['ingredient_id'];
            isOneToOne: false;
            referencedRelation: 'formula_ingredients';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'batch_charges_material_receipt_id_fkey';
            columns: ['material_receipt_id'];
            isOneToOne: false;
            referencedRelation: 'material_receipts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'batch_charges_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'batch_charges_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'batch_charges_superseded_by_fkey';
            columns: ['superseded_by'];
            isOneToOne: false;
            referencedRelation: 'batch_charges';
            referencedColumns: ['id'];
          },
        ];
      };
      calibrations: {
        Row: {
          calibrated_on: string;
          certificate: string;
          certificate_byte_size: number | null;
          certificate_file_name: string | null;
          certificate_path: string | null;
          certificate_received_at: string | null;
          certificate_sha256: string | null;
          created_at: string;
          equipment_id: string;
          id: string;
          recorded_by: string | null;
          valid_until: string;
        };
        ComputedFields: never;
        Insert: {
          calibrated_on: string;
          certificate: string;
          certificate_byte_size?: number | null;
          certificate_file_name?: string | null;
          certificate_path?: string | null;
          certificate_received_at?: string | null;
          certificate_sha256?: string | null;
          created_at?: string;
          equipment_id: string;
          id?: string;
          recorded_by?: string | null;
          valid_until: string;
        };
        Update: {
          calibrated_on?: string;
          certificate?: string;
          certificate_byte_size?: number | null;
          certificate_file_name?: string | null;
          certificate_path?: string | null;
          certificate_received_at?: string | null;
          certificate_sha256?: string | null;
          created_at?: string;
          equipment_id?: string;
          id?: string;
          recorded_by?: string | null;
          valid_until?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'calibrations_equipment_id_fkey';
            columns: ['equipment_id'];
            isOneToOne: false;
            referencedRelation: 'equipment';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'calibrations_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      checklist_items: {
        Row: {
          assignment_id: string;
          completed_at: string | null;
          completed_by: string | null;
          created_at: string;
          created_by: string | null;
          due_date: string | null;
          id: string;
          instructions: string;
          kind: string;
          note: string;
          program_id: string;
          proof_byte_size: number | null;
          proof_file_name: string | null;
          proof_path: string | null;
          proof_received_at: string | null;
          proof_sha256: string | null;
          proof_uploaded_by: string | null;
          requires_proof: boolean;
          run_id: string | null;
          sample_id: string | null;
          status: Database['public']['Enums']['checklist_item_status'];
          title: string;
        };
        ComputedFields: never;
        Insert: {
          assignment_id: string;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          due_date?: string | null;
          id?: string;
          instructions?: string;
          kind?: string;
          note?: string;
          program_id: string;
          proof_byte_size?: number | null;
          proof_file_name?: string | null;
          proof_path?: string | null;
          proof_received_at?: string | null;
          proof_sha256?: string | null;
          proof_uploaded_by?: string | null;
          requires_proof?: boolean;
          run_id?: string | null;
          sample_id?: string | null;
          status?: Database['public']['Enums']['checklist_item_status'];
          title: string;
        };
        Update: {
          assignment_id?: string;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          due_date?: string | null;
          id?: string;
          instructions?: string;
          kind?: string;
          note?: string;
          program_id?: string;
          proof_byte_size?: number | null;
          proof_file_name?: string | null;
          proof_path?: string | null;
          proof_received_at?: string | null;
          proof_sha256?: string | null;
          proof_uploaded_by?: string | null;
          requires_proof?: boolean;
          run_id?: string | null;
          sample_id?: string | null;
          status?: Database['public']['Enums']['checklist_item_status'];
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'checklist_items_assignment_id_fkey';
            columns: ['assignment_id'];
            isOneToOne: false;
            referencedRelation: 'assignments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'checklist_items_completed_by_fkey';
            columns: ['completed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'checklist_items_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'checklist_items_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'checklist_items_proof_uploaded_by_fkey';
            columns: ['proof_uploaded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'checklist_items_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'checklist_items_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
        ];
      };
      company_documents: {
        Row: {
          byte_size: number;
          created_at: string;
          expires_on: string | null;
          file_name: string;
          id: string;
          issued_on: string | null;
          issuer: string;
          jurisdiction: string;
          kind: Database['public']['Enums']['company_document_kind'];
          mime_type: string;
          organization_id: string;
          received_at: string | null;
          reference: string;
          sha256: string;
          storage_path: string;
          title: string;
          uploaded_by: string;
        };
        ComputedFields: never;
        Insert: {
          byte_size: number;
          created_at?: string;
          expires_on?: string | null;
          file_name: string;
          id?: string;
          issued_on?: string | null;
          issuer?: string;
          jurisdiction?: string;
          kind: Database['public']['Enums']['company_document_kind'];
          mime_type: string;
          organization_id: string;
          received_at?: string | null;
          reference?: string;
          sha256: string;
          storage_path: string;
          title: string;
          uploaded_by: string;
        };
        Update: {
          byte_size?: number;
          created_at?: string;
          expires_on?: string | null;
          file_name?: string;
          id?: string;
          issued_on?: string | null;
          issuer?: string;
          jurisdiction?: string;
          kind?: Database['public']['Enums']['company_document_kind'];
          mime_type?: string;
          organization_id?: string;
          received_at?: string | null;
          reference?: string;
          sha256?: string;
          storage_path?: string;
          title?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'company_documents_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'company_documents_uploaded_by_fkey';
            columns: ['uploaded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      compromised_evaluations: {
        Row: {
          buyer: string;
          created_at: string;
          program_id: string;
          release_id: string;
        };
        ComputedFields: never;
        Insert: {
          buyer: string;
          created_at?: string;
          program_id: string;
          release_id: string;
        };
        Update: {
          buyer?: string;
          created_at?: string;
          program_id?: string;
          release_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'compromised_evaluations_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'compromised_evaluations_release_id_fkey';
            columns: ['release_id'];
            isOneToOne: false;
            referencedRelation: 'dataset_releases';
            referencedColumns: ['id'];
          },
        ];
      };
      correction_cases: {
        Row: {
          decided_at: string | null;
          decided_by: string | null;
          decision: Database['public']['Enums']['correction_decision'] | null;
          decision_note: string;
          id: string;
          opened_at: string;
          reason: string;
          release_id: string;
          run_id: string;
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string | null;
          decided_by?: string | null;
          decision?: Database['public']['Enums']['correction_decision'] | null;
          decision_note?: string;
          id?: string;
          opened_at?: string;
          reason: string;
          release_id: string;
          run_id: string;
        };
        Update: {
          decided_at?: string | null;
          decided_by?: string | null;
          decision?: Database['public']['Enums']['correction_decision'] | null;
          decision_note?: string;
          id?: string;
          opened_at?: string;
          reason?: string;
          release_id?: string;
          run_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'correction_cases_decided_by_fkey';
            columns: ['decided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'correction_cases_release_id_fkey';
            columns: ['release_id'];
            isOneToOne: false;
            referencedRelation: 'dataset_releases';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'correction_cases_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      correction_notices: {
        Row: {
          acknowledged_at: string | null;
          acknowledged_note: string;
          case_id: string;
          delivery_id: string;
          notified_at: string;
        };
        ComputedFields: never;
        Insert: {
          acknowledged_at?: string | null;
          acknowledged_note?: string;
          case_id: string;
          delivery_id: string;
          notified_at?: string;
        };
        Update: {
          acknowledged_at?: string | null;
          acknowledged_note?: string;
          case_id?: string;
          delivery_id?: string;
          notified_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'correction_notices_case_id_fkey';
            columns: ['case_id'];
            isOneToOne: false;
            referencedRelation: 'correction_cases';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'correction_notices_delivery_id_fkey';
            columns: ['delivery_id'];
            isOneToOne: false;
            referencedRelation: 'release_deliveries';
            referencedColumns: ['id'];
          },
        ];
      };
      custody_events: {
        Row: {
          actor: string | null;
          at: string;
          id: string;
          kind: Database['public']['Enums']['custody_kind'];
          note: string;
          sample_id: string;
          scan_method: Database['public']['Enums']['scan_method'] | null;
        };
        ComputedFields: never;
        Insert: {
          actor?: string | null;
          at?: string;
          id?: string;
          kind: Database['public']['Enums']['custody_kind'];
          note?: string;
          sample_id: string;
          scan_method?: Database['public']['Enums']['scan_method'] | null;
        };
        Update: {
          actor?: string | null;
          at?: string;
          id?: string;
          kind?: Database['public']['Enums']['custody_kind'];
          note?: string;
          sample_id?: string;
          scan_method?: Database['public']['Enums']['scan_method'] | null;
        };
        Relationships: [
          {
            foreignKeyName: 'custody_events_actor_fkey';
            columns: ['actor'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'custody_events_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
        ];
      };
      dataset_releases: {
        Row: {
          built_at: string | null;
          buyer: string | null;
          checks: Json | null;
          compromised_label: boolean;
          created_at: string;
          created_by: string | null;
          generator_version: string;
          held_out_exception: string | null;
          held_out_exception_by: string | null;
          id: string;
          include_annotations: boolean;
          include_evidence: boolean;
          include_instruments: boolean;
          include_partial: boolean;
          include_predictions: boolean;
          intended_uses: string[];
          license: string | null;
          manifest: Json | null;
          manifest_sha256: string | null;
          manufacturer_codes: NonNullable<Json>;
          program_id: string;
          rebuild_checked_at: string | null;
          rebuild_matches: boolean | null;
          release_kind: Database['public']['Enums']['release_kind'];
          released_at: string | null;
          rules_version: string;
          scope: NonNullable<Json>;
          source_path: string | null;
          source_sha256: string | null;
          state_note: string;
          status: Database['public']['Enums']['release_status'];
          storage_prefix: string | null;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          built_at?: string | null;
          buyer?: string | null;
          checks?: Json | null;
          compromised_label?: boolean;
          created_at?: string;
          created_by?: string | null;
          generator_version: string;
          held_out_exception?: string | null;
          held_out_exception_by?: string | null;
          id?: string;
          include_annotations?: boolean;
          include_evidence?: boolean;
          include_instruments?: boolean;
          include_partial?: boolean;
          include_predictions?: boolean;
          intended_uses?: string[];
          license?: string | null;
          manifest?: Json | null;
          manifest_sha256?: string | null;
          manufacturer_codes?: NonNullable<Json>;
          program_id: string;
          rebuild_checked_at?: string | null;
          rebuild_matches?: boolean | null;
          release_kind: Database['public']['Enums']['release_kind'];
          released_at?: string | null;
          rules_version: string;
          scope?: NonNullable<Json>;
          source_path?: string | null;
          source_sha256?: string | null;
          state_note?: string;
          status?: Database['public']['Enums']['release_status'];
          storage_prefix?: string | null;
          version: string;
        };
        Update: {
          built_at?: string | null;
          buyer?: string | null;
          checks?: Json | null;
          compromised_label?: boolean;
          created_at?: string;
          created_by?: string | null;
          generator_version?: string;
          held_out_exception?: string | null;
          held_out_exception_by?: string | null;
          id?: string;
          include_annotations?: boolean;
          include_evidence?: boolean;
          include_instruments?: boolean;
          include_partial?: boolean;
          include_predictions?: boolean;
          intended_uses?: string[];
          license?: string | null;
          manifest?: Json | null;
          manifest_sha256?: string | null;
          manufacturer_codes?: NonNullable<Json>;
          program_id?: string;
          rebuild_checked_at?: string | null;
          rebuild_matches?: boolean | null;
          release_kind?: Database['public']['Enums']['release_kind'];
          released_at?: string | null;
          rules_version?: string;
          scope?: NonNullable<Json>;
          source_path?: string | null;
          source_sha256?: string | null;
          state_note?: string;
          status?: Database['public']['Enums']['release_status'];
          storage_prefix?: string | null;
          version?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'dataset_releases_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'dataset_releases_held_out_exception_by_fkey';
            columns: ['held_out_exception_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'dataset_releases_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
        ];
      };
      design_allocations: {
        Row: {
          design_condition_id: string;
          id: string;
          organization_id: string;
          protocol_version_id: string;
          runs: number;
        };
        ComputedFields: never;
        Insert: {
          design_condition_id: string;
          id?: string;
          organization_id: string;
          protocol_version_id: string;
          runs: number;
        };
        Update: {
          design_condition_id?: string;
          id?: string;
          organization_id?: string;
          protocol_version_id?: string;
          runs?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'design_allocations_design_condition_id_fkey';
            columns: ['design_condition_id'];
            isOneToOne: false;
            referencedRelation: 'design_conditions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'design_allocations_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'design_allocations_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      design_conditions: {
        Row: {
          code: string;
          formula: NonNullable<Json>;
          id: string;
          is_control: boolean;
          label: string;
          protocol_version_id: string;
          replicates: number;
          targets: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          formula?: NonNullable<Json>;
          id?: string;
          is_control?: boolean;
          label?: string;
          protocol_version_id: string;
          replicates?: number;
          targets?: NonNullable<Json>;
        };
        Update: {
          code?: string;
          formula?: NonNullable<Json>;
          id?: string;
          is_control?: boolean;
          label?: string;
          protocol_version_id?: string;
          replicates?: number;
          targets?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'design_conditions_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      design_warning_acks: {
        Row: {
          acknowledged_at: string;
          acknowledged_by: string;
          detail: string;
          id: string;
          kind: string;
          protocol_version_id: string;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          acknowledged_at?: string;
          acknowledged_by: string;
          detail: string;
          id?: string;
          kind: string;
          protocol_version_id: string;
          reason: string;
        };
        Update: {
          acknowledged_at?: string;
          acknowledged_by?: string;
          detail?: string;
          id?: string;
          kind?: string;
          protocol_version_id?: string;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'design_warning_acks_acknowledged_by_fkey';
            columns: ['acknowledged_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'design_warning_acks_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      deviations: {
        Row: {
          actual_value: number;
          created_at: string;
          id: string;
          measurement_id: string;
          note: string;
          protocol_breaking: boolean;
          protocol_breaking_at: string | null;
          protocol_breaking_by: string | null;
          protocol_breaking_reason: string | null;
          run_id: string;
          target_value: number;
          tolerance: number;
          variable_id: string;
        };
        ComputedFields: never;
        Insert: {
          actual_value: number;
          created_at?: string;
          id?: string;
          measurement_id: string;
          note: string;
          protocol_breaking?: boolean;
          protocol_breaking_at?: string | null;
          protocol_breaking_by?: string | null;
          protocol_breaking_reason?: string | null;
          run_id: string;
          target_value: number;
          tolerance: number;
          variable_id: string;
        };
        Update: {
          actual_value?: number;
          created_at?: string;
          id?: string;
          measurement_id?: string;
          note?: string;
          protocol_breaking?: boolean;
          protocol_breaking_at?: string | null;
          protocol_breaking_by?: string | null;
          protocol_breaking_reason?: string | null;
          run_id?: string;
          target_value?: number;
          tolerance?: number;
          variable_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'deviations_measurement_id_fkey';
            columns: ['measurement_id'];
            isOneToOne: true;
            referencedRelation: 'measurements';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deviations_protocol_breaking_by_fkey';
            columns: ['protocol_breaking_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deviations_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deviations_variable_id_fkey';
            columns: ['variable_id'];
            isOneToOne: false;
            referencedRelation: 'variables';
            referencedColumns: ['id'];
          },
        ];
      };
      device_backlogs: {
        Row: {
          device_id: string;
          device_label: string;
          oldest_saved_at: string | null;
          reported_at: string;
          unsent_count: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          device_id: string;
          device_label?: string;
          oldest_saved_at?: string | null;
          reported_at?: string;
          unsent_count: number;
          user_id: string;
        };
        Update: {
          device_id?: string;
          device_label?: string;
          oldest_saved_at?: string | null;
          reported_at?: string;
          unsent_count?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'device_backlogs_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      device_checks: {
        Row: {
          camera_available: boolean;
          checked_at: string;
          checked_by: string;
          devices: string;
          id: string;
          note: string;
          operating_systems: string;
          organization_id: string;
          photo_alternative: string;
          photography_allowed: boolean;
          production_signal: Database['public']['Enums']['signal_quality'];
          storage_signal: Database['public']['Enums']['signal_quality'];
          test_capture_ok: boolean;
          test_upload_ok: boolean;
        };
        ComputedFields: never;
        Insert: {
          camera_available: boolean;
          checked_at?: string;
          checked_by: string;
          devices: string;
          id?: string;
          note?: string;
          operating_systems?: string;
          organization_id: string;
          photo_alternative?: string;
          photography_allowed: boolean;
          production_signal: Database['public']['Enums']['signal_quality'];
          storage_signal: Database['public']['Enums']['signal_quality'];
          test_capture_ok: boolean;
          test_upload_ok: boolean;
        };
        Update: {
          camera_available?: boolean;
          checked_at?: string;
          checked_by?: string;
          devices?: string;
          id?: string;
          note?: string;
          operating_systems?: string;
          organization_id?: string;
          photo_alternative?: string;
          photography_allowed?: boolean;
          production_signal?: Database['public']['Enums']['signal_quality'];
          storage_signal?: Database['public']['Enums']['signal_quality'];
          test_capture_ok?: boolean;
          test_upload_ok?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'device_checks_checked_by_fkey';
            columns: ['checked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'device_checks_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      device_tests: {
        Row: {
          area: string;
          area_label: string;
          camera_ok: boolean;
          device: string;
          id: string;
          latency_ms: number | null;
          organization_id: string;
          photo_quality: NonNullable<Json>;
          tested_at: string;
          tested_by: string;
          upload_kbps: number | null;
          upload_ok: boolean;
        };
        ComputedFields: never;
        Insert: {
          area: string;
          area_label?: string;
          camera_ok: boolean;
          device: string;
          id?: string;
          latency_ms?: number | null;
          organization_id: string;
          photo_quality?: NonNullable<Json>;
          tested_at?: string;
          tested_by: string;
          upload_kbps?: number | null;
          upload_ok: boolean;
        };
        Update: {
          area?: string;
          area_label?: string;
          camera_ok?: boolean;
          device?: string;
          id?: string;
          latency_ms?: number | null;
          organization_id?: string;
          photo_quality?: NonNullable<Json>;
          tested_at?: string;
          tested_by?: string;
          upload_kbps?: number | null;
          upload_ok?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'device_tests_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'device_tests_tested_by_fkey';
            columns: ['tested_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      disputes: {
        Row: {
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string;
          id: string;
          opened_at: string;
          opened_by: string;
          reason: string;
          review_id: string;
          run_id: string;
          status: Database['public']['Enums']['dispute_status'];
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          id?: string;
          opened_at?: string;
          opened_by: string;
          reason: string;
          review_id: string;
          run_id: string;
          status?: Database['public']['Enums']['dispute_status'];
        };
        Update: {
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          id?: string;
          opened_at?: string;
          opened_by?: string;
          reason?: string;
          review_id?: string;
          run_id?: string;
          status?: Database['public']['Enums']['dispute_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'disputes_decided_by_fkey';
            columns: ['decided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'disputes_opened_by_fkey';
            columns: ['opened_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'disputes_review_id_fkey';
            columns: ['review_id'];
            isOneToOne: false;
            referencedRelation: 'reviews';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'disputes_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      drive_folders: {
        Row: {
          created_at: string;
          drive_folder_id: string;
          ref_id: string;
          scope: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          drive_folder_id: string;
          ref_id: string;
          scope: string;
        };
        Update: {
          created_at?: string;
          drive_folder_id?: string;
          ref_id?: string;
          scope?: string;
        };
        Relationships: [];
      };
      equipment: {
        Row: {
          approved_equipment_id: string | null;
          calibration_certificate: string;
          calibration_valid_until: string | null;
          capacity: string;
          created_at: string;
          created_by: string | null;
          expiry_handled_for: string | null;
          id: string;
          label_code: string;
          model: string;
          name: string;
          organization_id: string;
          owner: Database['public']['Enums']['equipment_owner'];
          precision: string;
          retired_at: string | null;
          serial_number: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          approved_equipment_id?: string | null;
          calibration_certificate?: string;
          calibration_valid_until?: string | null;
          capacity?: string;
          created_at?: string;
          created_by?: string | null;
          expiry_handled_for?: string | null;
          id?: string;
          label_code: string;
          model?: string;
          name: string;
          organization_id: string;
          owner?: Database['public']['Enums']['equipment_owner'];
          precision?: string;
          retired_at?: string | null;
          serial_number?: string;
          updated_at?: string;
        };
        Update: {
          approved_equipment_id?: string | null;
          calibration_certificate?: string;
          calibration_valid_until?: string | null;
          capacity?: string;
          created_at?: string;
          created_by?: string | null;
          expiry_handled_for?: string | null;
          id?: string;
          label_code?: string;
          model?: string;
          name?: string;
          organization_id?: string;
          owner?: Database['public']['Enums']['equipment_owner'];
          precision?: string;
          retired_at?: string | null;
          serial_number?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'equipment_approved_equipment_id_fkey';
            columns: ['approved_equipment_id'];
            isOneToOne: false;
            referencedRelation: 'approved_equipment';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'equipment_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'equipment_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      equipment_check_items: {
        Row: {
          calibrated: boolean;
          check_id: string;
          equipment_id: string;
          reading_ok: boolean;
          scan_method: Database['public']['Enums']['scan_method'];
        };
        ComputedFields: never;
        Insert: {
          calibrated: boolean;
          check_id: string;
          equipment_id: string;
          reading_ok: boolean;
          scan_method: Database['public']['Enums']['scan_method'];
        };
        Update: {
          calibrated?: boolean;
          check_id?: string;
          equipment_id?: string;
          reading_ok?: boolean;
          scan_method?: Database['public']['Enums']['scan_method'];
        };
        Relationships: [
          {
            foreignKeyName: 'equipment_check_items_check_id_fkey';
            columns: ['check_id'];
            isOneToOne: false;
            referencedRelation: 'equipment_checks';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'equipment_check_items_equipment_id_fkey';
            columns: ['equipment_id'];
            isOneToOne: false;
            referencedRelation: 'equipment';
            referencedColumns: ['id'];
          },
        ];
      };
      equipment_checks: {
        Row: {
          device_offset_ms: number | null;
          id: string;
          note: string;
          organization_id: string;
          passed: boolean;
          problems: NonNullable<Json>;
          program_id: string;
          recorded_at: string;
          recorded_by: string;
          run_id: string;
        };
        ComputedFields: never;
        Insert: {
          device_offset_ms?: number | null;
          id?: string;
          note?: string;
          organization_id: string;
          passed: boolean;
          problems?: NonNullable<Json>;
          program_id: string;
          recorded_at?: string;
          recorded_by: string;
          run_id: string;
        };
        Update: {
          device_offset_ms?: number | null;
          id?: string;
          note?: string;
          organization_id?: string;
          passed?: boolean;
          problems?: NonNullable<Json>;
          program_id?: string;
          recorded_at?: string;
          recorded_by?: string;
          run_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'equipment_checks_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'equipment_checks_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'equipment_checks_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'equipment_checks_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      equipment_constraints: {
        Row: {
          created_at: string;
          created_by: string | null;
          equipment_id: string;
          id: string;
          max_value: number | null;
          min_value: number | null;
          note: string;
          parameter: string;
          unit: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          equipment_id: string;
          id?: string;
          max_value?: number | null;
          min_value?: number | null;
          note?: string;
          parameter: string;
          unit?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          equipment_id?: string;
          id?: string;
          max_value?: number | null;
          min_value?: number | null;
          note?: string;
          parameter?: string;
          unit?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'equipment_constraints_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'equipment_constraints_equipment_id_fkey';
            columns: ['equipment_id'];
            isOneToOne: false;
            referencedRelation: 'equipment';
            referencedColumns: ['id'];
          },
        ];
      };
      equipment_documents: {
        Row: {
          byte_size: number;
          created_at: string;
          equipment_id: string;
          file_name: string;
          id: string;
          kind: Database['public']['Enums']['equipment_document_kind'];
          mime_type: string;
          performed_on: string | null;
          received_at: string | null;
          sha256: string;
          storage_path: string;
          title: string;
          uploaded_by: string;
        };
        ComputedFields: never;
        Insert: {
          byte_size: number;
          created_at?: string;
          equipment_id: string;
          file_name: string;
          id?: string;
          kind: Database['public']['Enums']['equipment_document_kind'];
          mime_type: string;
          performed_on?: string | null;
          received_at?: string | null;
          sha256: string;
          storage_path: string;
          title: string;
          uploaded_by: string;
        };
        Update: {
          byte_size?: number;
          created_at?: string;
          equipment_id?: string;
          file_name?: string;
          id?: string;
          kind?: Database['public']['Enums']['equipment_document_kind'];
          mime_type?: string;
          performed_on?: string | null;
          received_at?: string | null;
          sha256?: string;
          storage_path?: string;
          title?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'equipment_documents_equipment_id_fkey';
            columns: ['equipment_id'];
            isOneToOne: false;
            referencedRelation: 'equipment';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'equipment_documents_uploaded_by_fkey';
            columns: ['uploaded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      escalations: {
        Row: {
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string;
          expert_approved_at: string | null;
          expert_id: string | null;
          expert_note: string | null;
          id: string;
          item_id: string;
          reason: string;
          requested_at: string;
          requested_by: string;
          status: Database['public']['Enums']['escalation_status'];
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          expert_approved_at?: string | null;
          expert_id?: string | null;
          expert_note?: string | null;
          id?: string;
          item_id: string;
          reason: string;
          requested_at?: string;
          requested_by: string;
          status?: Database['public']['Enums']['escalation_status'];
        };
        Update: {
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string;
          expert_approved_at?: string | null;
          expert_id?: string | null;
          expert_note?: string | null;
          id?: string;
          item_id?: string;
          reason?: string;
          requested_at?: string;
          requested_by?: string;
          status?: Database['public']['Enums']['escalation_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'escalations_decided_by_fkey';
            columns: ['decided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'escalations_expert_id_fkey';
            columns: ['expert_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'escalations_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'qualification_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'escalations_requested_by_fkey';
            columns: ['requested_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      evidence: {
        Row: {
          byte_size: number;
          capture_method: Database['public']['Enums']['capture_method'];
          capture_session_id: string | null;
          client_captured_at: string | null;
          created_at: string;
          device: string;
          device_offset_ms: number | null;
          height: number | null;
          id: string;
          kind: Database['public']['Enums']['evidence_kind'];
          mime_type: string;
          observation_id: string | null;
          phash: string | null;
          quality: NonNullable<Json>;
          quality_override_reason: string | null;
          received_at: string | null;
          request_id: string;
          run_id: string;
          sample_id: string | null;
          server_quality: Json | null;
          sha256: string;
          sha256_verified_at: string | null;
          status: Database['public']['Enums']['evidence_status'];
          storage_path: string;
          uploaded_by: string | null;
          width: number | null;
        };
        ComputedFields: never;
        Insert: {
          byte_size: number;
          capture_method: Database['public']['Enums']['capture_method'];
          capture_session_id?: string | null;
          client_captured_at?: string | null;
          created_at?: string;
          device?: string;
          device_offset_ms?: number | null;
          height?: number | null;
          id?: string;
          kind: Database['public']['Enums']['evidence_kind'];
          mime_type: string;
          observation_id?: string | null;
          phash?: string | null;
          quality?: NonNullable<Json>;
          quality_override_reason?: string | null;
          received_at?: string | null;
          request_id: string;
          run_id: string;
          sample_id?: string | null;
          server_quality?: Json | null;
          sha256: string;
          sha256_verified_at?: string | null;
          status?: Database['public']['Enums']['evidence_status'];
          storage_path: string;
          uploaded_by?: string | null;
          width?: number | null;
        };
        Update: {
          byte_size?: number;
          capture_method?: Database['public']['Enums']['capture_method'];
          capture_session_id?: string | null;
          client_captured_at?: string | null;
          created_at?: string;
          device?: string;
          device_offset_ms?: number | null;
          height?: number | null;
          id?: string;
          kind?: Database['public']['Enums']['evidence_kind'];
          mime_type?: string;
          observation_id?: string | null;
          phash?: string | null;
          quality?: NonNullable<Json>;
          quality_override_reason?: string | null;
          received_at?: string | null;
          request_id?: string;
          run_id?: string;
          sample_id?: string | null;
          server_quality?: Json | null;
          sha256?: string;
          sha256_verified_at?: string | null;
          status?: Database['public']['Enums']['evidence_status'];
          storage_path?: string;
          uploaded_by?: string | null;
          width?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'evidence_observation_id_fkey';
            columns: ['observation_id'];
            isOneToOne: false;
            referencedRelation: 'observations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'evidence_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'evidence_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'evidence_uploaded_by_fkey';
            columns: ['uploaded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      evidence_derivatives: {
        Row: {
          byte_size: number;
          created_at: string;
          evidence_id: string;
          height: number;
          id: string;
          kind: string;
          sha256: string;
          storage_path: string;
          width: number;
        };
        ComputedFields: never;
        Insert: {
          byte_size: number;
          created_at?: string;
          evidence_id: string;
          height: number;
          id?: string;
          kind: string;
          sha256: string;
          storage_path: string;
          width: number;
        };
        Update: {
          byte_size?: number;
          created_at?: string;
          evidence_id?: string;
          height?: number;
          id?: string;
          kind?: string;
          sha256?: string;
          storage_path?: string;
          width?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'evidence_derivatives_evidence_id_fkey';
            columns: ['evidence_id'];
            isOneToOne: false;
            referencedRelation: 'evidence';
            referencedColumns: ['id'];
          },
        ];
      };
      evidence_locations: {
        Row: {
          accuracy_m: number | null;
          evidence_id: string;
          latitude: number;
          longitude: number;
          recorded_at: string;
        };
        ComputedFields: never;
        Insert: {
          accuracy_m?: number | null;
          evidence_id: string;
          latitude: number;
          longitude: number;
          recorded_at?: string;
        };
        Update: {
          accuracy_m?: number | null;
          evidence_id?: string;
          latitude?: number;
          longitude?: number;
          recorded_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'evidence_locations_evidence_id_fkey';
            columns: ['evidence_id'];
            isOneToOne: true;
            referencedRelation: 'evidence';
            referencedColumns: ['id'];
          },
        ];
      };
      evidence_requests: {
        Row: {
          answered_at: string | null;
          code: string;
          due_at: string;
          evidence_id: string | null;
          id: string;
          requested_at: string;
          requested_by: string | null;
          run_id: string;
          sample_id: string;
          status: Database['public']['Enums']['evidence_request_status'];
        };
        ComputedFields: never;
        Insert: {
          answered_at?: string | null;
          code: string;
          due_at: string;
          evidence_id?: string | null;
          id?: string;
          requested_at?: string;
          requested_by?: string | null;
          run_id: string;
          sample_id: string;
          status?: Database['public']['Enums']['evidence_request_status'];
        };
        Update: {
          answered_at?: string | null;
          code?: string;
          due_at?: string;
          evidence_id?: string | null;
          id?: string;
          requested_at?: string;
          requested_by?: string | null;
          run_id?: string;
          sample_id?: string;
          status?: Database['public']['Enums']['evidence_request_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'evidence_requests_evidence_id_fkey';
            columns: ['evidence_id'];
            isOneToOne: false;
            referencedRelation: 'evidence';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'evidence_requests_requested_by_fkey';
            columns: ['requested_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'evidence_requests_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'evidence_requests_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
        ];
      };
      expert_annotations: {
        Row: {
          alternatives: string;
          author: string;
          confidence: Database['public']['Enums']['confidence_level'];
          created_at: string;
          evidence_ids: string[];
          id: string;
          level: Database['public']['Enums']['annotation_level'];
          limitations: string;
          linked_run_ids: string[];
          run_id: string;
          statement: string;
        };
        ComputedFields: never;
        Insert: {
          alternatives?: string;
          author: string;
          confidence: Database['public']['Enums']['confidence_level'];
          created_at?: string;
          evidence_ids?: string[];
          id?: string;
          level: Database['public']['Enums']['annotation_level'];
          limitations?: string;
          linked_run_ids?: string[];
          run_id: string;
          statement: string;
        };
        Update: {
          alternatives?: string;
          author?: string;
          confidence?: Database['public']['Enums']['confidence_level'];
          created_at?: string;
          evidence_ids?: string[];
          id?: string;
          level?: Database['public']['Enums']['annotation_level'];
          limitations?: string;
          linked_run_ids?: string[];
          run_id?: string;
          statement?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'expert_annotations_author_fkey';
            columns: ['author'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expert_annotations_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      expert_approvals: {
        Row: {
          acknowledged_warnings: NonNullable<Json>;
          approved_at: string;
          expert_id: string;
          expert_profile: NonNullable<Json>;
          id: string;
          limitations: string;
          protocol_version_id: string;
          qualifications: string;
          scope: string;
          significant_sha256: string;
        };
        ComputedFields: never;
        Insert: {
          acknowledged_warnings?: NonNullable<Json>;
          approved_at?: string;
          expert_id: string;
          expert_profile?: NonNullable<Json>;
          id?: string;
          limitations?: string;
          protocol_version_id: string;
          qualifications: string;
          scope: string;
          significant_sha256: string;
        };
        Update: {
          acknowledged_warnings?: NonNullable<Json>;
          approved_at?: string;
          expert_id?: string;
          expert_profile?: NonNullable<Json>;
          id?: string;
          limitations?: string;
          protocol_version_id?: string;
          qualifications?: string;
          scope?: string;
          significant_sha256?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'expert_approvals_expert_id_fkey';
            columns: ['expert_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expert_approvals_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      expert_profiles: {
        Row: {
          conflict_organizations: string[];
          conflicts: string;
          created_at: string;
          created_by: string | null;
          degree_or_role: string;
          fields: string;
          program_types: Database['public']['Enums']['program_type'][];
          qualifications: string;
          synthetic: boolean;
          updated_at: string;
          user_id: string;
          years_experience: number | null;
        };
        ComputedFields: never;
        Insert: {
          conflict_organizations?: string[];
          conflicts?: string;
          created_at?: string;
          created_by?: string | null;
          degree_or_role?: string;
          fields?: string;
          program_types?: Database['public']['Enums']['program_type'][];
          qualifications: string;
          synthetic?: boolean;
          updated_at?: string;
          user_id: string;
          years_experience?: number | null;
        };
        Update: {
          conflict_organizations?: string[];
          conflicts?: string;
          created_at?: string;
          created_by?: string | null;
          degree_or_role?: string;
          fields?: string;
          program_types?: Database['public']['Enums']['program_type'][];
          qualifications?: string;
          synthetic?: boolean;
          updated_at?: string;
          user_id?: string;
          years_experience?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'expert_profiles_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'expert_profiles_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      field_requests: {
        Row: {
          created_at: string;
          field_name: string;
          id: string;
          organization_id: string;
          program_id: string;
          reason: string;
          requested_by: string;
          responded_at: string | null;
          responded_by: string | null;
          response: string | null;
          status: Database['public']['Enums']['field_request_status'];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          field_name: string;
          id?: string;
          organization_id: string;
          program_id: string;
          reason: string;
          requested_by: string;
          responded_at?: string | null;
          responded_by?: string | null;
          response?: string | null;
          status?: Database['public']['Enums']['field_request_status'];
        };
        Update: {
          created_at?: string;
          field_name?: string;
          id?: string;
          organization_id?: string;
          program_id?: string;
          reason?: string;
          requested_by?: string;
          responded_at?: string | null;
          responded_by?: string | null;
          response?: string | null;
          status?: Database['public']['Enums']['field_request_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'field_requests_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'field_requests_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'field_requests_requested_by_fkey';
            columns: ['requested_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'field_requests_responded_by_fkey';
            columns: ['responded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      file_copies: {
        Row: {
          archived_at: string | null;
          bucket: string;
          byte_size: number;
          copied_at: string | null;
          copy_attempts: number;
          created_at: string;
          drive_error: string | null;
          drive_file_id: string | null;
          drive_sha256: string | null;
          drive_size: number | null;
          drive_status: Database['public']['Enums']['drive_copy_status'];
          file_id: string;
          file_kind: string;
          id: string;
          program_id: string;
          restore_error: string | null;
          restore_sha256: string | null;
          restore_status: Database['public']['Enums']['restore_status'];
          restored_at: string | null;
          run_id: string;
          sample_id: string | null;
          sha256: string;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          bucket: string;
          byte_size: number;
          copied_at?: string | null;
          copy_attempts?: number;
          created_at?: string;
          drive_error?: string | null;
          drive_file_id?: string | null;
          drive_sha256?: string | null;
          drive_size?: number | null;
          drive_status?: Database['public']['Enums']['drive_copy_status'];
          file_id: string;
          file_kind: string;
          id?: string;
          program_id: string;
          restore_error?: string | null;
          restore_sha256?: string | null;
          restore_status?: Database['public']['Enums']['restore_status'];
          restored_at?: string | null;
          run_id: string;
          sample_id?: string | null;
          sha256: string;
          storage_path: string;
        };
        Update: {
          archived_at?: string | null;
          bucket?: string;
          byte_size?: number;
          copied_at?: string | null;
          copy_attempts?: number;
          created_at?: string;
          drive_error?: string | null;
          drive_file_id?: string | null;
          drive_sha256?: string | null;
          drive_size?: number | null;
          drive_status?: Database['public']['Enums']['drive_copy_status'];
          file_id?: string;
          file_kind?: string;
          id?: string;
          program_id?: string;
          restore_error?: string | null;
          restore_sha256?: string | null;
          restore_status?: Database['public']['Enums']['restore_status'];
          restored_at?: string | null;
          run_id?: string;
          sample_id?: string | null;
          sha256?: string;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'file_copies_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'file_copies_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'file_copies_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
        ];
      };
      flags: {
        Row: {
          created_at: string;
          detail: string;
          id: string;
          kind: string;
          measurement_id: string | null;
          observation_id: string | null;
          risk_weight: number;
          run_id: string;
          sample_id: string | null;
          series_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          detail?: string;
          id?: string;
          kind: string;
          measurement_id?: string | null;
          observation_id?: string | null;
          risk_weight?: number;
          run_id: string;
          sample_id?: string | null;
          series_id?: string | null;
        };
        Update: {
          created_at?: string;
          detail?: string;
          id?: string;
          kind?: string;
          measurement_id?: string | null;
          observation_id?: string | null;
          risk_weight?: number;
          run_id?: string;
          sample_id?: string | null;
          series_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'flags_measurement_id_fkey';
            columns: ['measurement_id'];
            isOneToOne: false;
            referencedRelation: 'measurements';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'flags_observation_id_fkey';
            columns: ['observation_id'];
            isOneToOne: false;
            referencedRelation: 'observations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'flags_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'flags_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'flags_series_id_fkey';
            columns: ['series_id'];
            isOneToOne: false;
            referencedRelation: 'measurement_series';
            referencedColumns: ['id'];
          },
        ];
      };
      formula_ingredients: {
        Row: {
          coa_required: boolean;
          id: string;
          key: string;
          name: string;
          protocol_version_id: string;
          quantity: number;
          sort_order: number;
          specification: string;
          tolerance_pct: number | null;
          unit: string;
        };
        ComputedFields: never;
        Insert: {
          coa_required?: boolean;
          id?: string;
          key: string;
          name: string;
          protocol_version_id: string;
          quantity: number;
          sort_order?: number;
          specification?: string;
          tolerance_pct?: number | null;
          unit: string;
        };
        Update: {
          coa_required?: boolean;
          id?: string;
          key?: string;
          name?: string;
          protocol_version_id?: string;
          quantity?: number;
          sort_order?: number;
          specification?: string;
          tolerance_pct?: number | null;
          unit?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'formula_ingredients_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      guideline_acks: {
        Row: {
          acknowledged_at: string;
          protocol_version_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          acknowledged_at?: string;
          protocol_version_id: string;
          user_id: string;
        };
        Update: {
          acknowledged_at?: string;
          protocol_version_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'guideline_acks_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'guideline_acks_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      guideline_files: {
        Row: {
          byte_size: number;
          caption: string;
          created_at: string;
          created_by: string | null;
          file_name: string;
          id: string;
          kind: Database['public']['Enums']['guideline_file_kind'];
          mime_type: string;
          protocol_version_id: string;
          received_at: string | null;
          sha256: string;
          sort_order: number;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          byte_size: number;
          caption?: string;
          created_at?: string;
          created_by?: string | null;
          file_name: string;
          id?: string;
          kind: Database['public']['Enums']['guideline_file_kind'];
          mime_type: string;
          protocol_version_id: string;
          received_at?: string | null;
          sha256: string;
          sort_order?: number;
          storage_path: string;
        };
        Update: {
          byte_size?: number;
          caption?: string;
          created_at?: string;
          created_by?: string | null;
          file_name?: string;
          id?: string;
          kind?: Database['public']['Enums']['guideline_file_kind'];
          mime_type?: string;
          protocol_version_id?: string;
          received_at?: string | null;
          sha256?: string;
          sort_order?: number;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'guideline_files_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'guideline_files_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      guidelines: {
        Row: {
          body: string;
          id: string;
          kind: Database['public']['Enums']['guideline_kind'];
          protocol_version_id: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          id?: string;
          kind: Database['public']['Enums']['guideline_kind'];
          protocol_version_id: string;
          sort_order?: number;
        };
        Update: {
          body?: string;
          id?: string;
          kind?: Database['public']['Enums']['guideline_kind'];
          protocol_version_id?: string;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'guidelines_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      inbox_items: {
        Row: {
          created_at: string;
          id: string;
          kind: string;
          link: string;
          organization_id: string;
          program_code: string | null;
          ref: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          kind: string;
          link: string;
          organization_id: string;
          program_code?: string | null;
          ref?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: string;
          link?: string;
          organization_id?: string;
          program_code?: string | null;
          ref?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'inbox_items_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
      inbox_reads: {
        Row: {
          item_id: string;
          read_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          item_id: string;
          read_at?: string;
          user_id: string;
        };
        Update: {
          item_id?: string;
          read_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'inbox_reads_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inbox_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'inbox_reads_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      incident_evidence: {
        Row: {
          created_at: string;
          evidence_id: string;
          incident_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          evidence_id: string;
          incident_id: string;
        };
        Update: {
          created_at?: string;
          evidence_id?: string;
          incident_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'incident_evidence_evidence_id_fkey';
            columns: ['evidence_id'];
            isOneToOne: true;
            referencedRelation: 'evidence';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'incident_evidence_incident_id_fkey';
            columns: ['incident_id'];
            isOneToOne: false;
            referencedRelation: 'incidents';
            referencedColumns: ['id'];
          },
        ];
      };
      incidents: {
        Row: {
          actions_taken: string;
          id: string;
          reported_at: string;
          reported_by: string;
          request_id: string;
          run_id: string;
          safety_stop: boolean;
          what_happened: string;
        };
        ComputedFields: never;
        Insert: {
          actions_taken?: string;
          id?: string;
          reported_at?: string;
          reported_by: string;
          request_id: string;
          run_id: string;
          safety_stop?: boolean;
          what_happened: string;
        };
        Update: {
          actions_taken?: string;
          id?: string;
          reported_at?: string;
          reported_by?: string;
          request_id?: string;
          run_id?: string;
          safety_stop?: boolean;
          what_happened?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'incidents_reported_by_fkey';
            columns: ['reported_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'incidents_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      instrument_files: {
        Row: {
          byte_size: number;
          clock_offset_s: number;
          created_at: string;
          equipment_id: string;
          file_name: string;
          id: string;
          mime_type: string;
          parsed_at: string | null;
          received_at: string | null;
          request_id: string;
          run_id: string;
          sha256: string;
          sha256_verified_at: string | null;
          status: Database['public']['Enums']['instrument_file_status'];
          status_detail: string;
          storage_path: string;
          uploaded_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          byte_size: number;
          clock_offset_s?: number;
          created_at?: string;
          equipment_id: string;
          file_name: string;
          id?: string;
          mime_type: string;
          parsed_at?: string | null;
          received_at?: string | null;
          request_id: string;
          run_id: string;
          sha256: string;
          sha256_verified_at?: string | null;
          status?: Database['public']['Enums']['instrument_file_status'];
          status_detail?: string;
          storage_path: string;
          uploaded_by?: string | null;
        };
        Update: {
          byte_size?: number;
          clock_offset_s?: number;
          created_at?: string;
          equipment_id?: string;
          file_name?: string;
          id?: string;
          mime_type?: string;
          parsed_at?: string | null;
          received_at?: string | null;
          request_id?: string;
          run_id?: string;
          sha256?: string;
          sha256_verified_at?: string | null;
          status?: Database['public']['Enums']['instrument_file_status'];
          status_detail?: string;
          storage_path?: string;
          uploaded_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'instrument_files_equipment_id_fkey';
            columns: ['equipment_id'];
            isOneToOne: false;
            referencedRelation: 'equipment';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'instrument_files_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'instrument_files_uploaded_by_fkey';
            columns: ['uploaded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      instrument_mappings: {
        Row: {
          columns: NonNullable<Json>;
          equipment_id: string;
          id: string;
          program_id: string;
          saved_at: string;
          saved_by: string | null;
          time_column: string;
        };
        ComputedFields: never;
        Insert: {
          columns: NonNullable<Json>;
          equipment_id: string;
          id?: string;
          program_id: string;
          saved_at?: string;
          saved_by?: string | null;
          time_column: string;
        };
        Update: {
          columns?: NonNullable<Json>;
          equipment_id?: string;
          id?: string;
          program_id?: string;
          saved_at?: string;
          saved_by?: string | null;
          time_column?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'instrument_mappings_equipment_id_fkey';
            columns: ['equipment_id'];
            isOneToOne: false;
            referencedRelation: 'equipment';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'instrument_mappings_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'instrument_mappings_saved_by_fkey';
            columns: ['saved_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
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
      ledger_entries: {
        Row: {
          amount_minor: number;
          assignment_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          id: string;
          idempotency_key: string;
          kind: Database['public']['Enums']['ledger_kind'];
          organization_id: string;
          program_id: string;
          run_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount_minor: number;
          assignment_id: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          id?: string;
          idempotency_key: string;
          kind: Database['public']['Enums']['ledger_kind'];
          organization_id: string;
          program_id: string;
          run_id?: string | null;
        };
        Update: {
          amount_minor?: number;
          assignment_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          idempotency_key?: string;
          kind?: Database['public']['Enums']['ledger_kind'];
          organization_id?: string;
          program_id?: string;
          run_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'ledger_entries_assignment_id_fkey';
            columns: ['assignment_id'];
            isOneToOne: false;
            referencedRelation: 'assignments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ledger_entries_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ledger_entries_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ledger_entries_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ledger_entries_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      maintenance_logs: {
        Row: {
          description: string;
          equipment_id: string;
          id: string;
          kind: Database['public']['Enums']['maintenance_kind'];
          performed_by: string;
          performed_on: string;
          recorded_at: string;
          recorded_by: string;
        };
        ComputedFields: never;
        Insert: {
          description: string;
          equipment_id: string;
          id?: string;
          kind: Database['public']['Enums']['maintenance_kind'];
          performed_by?: string;
          performed_on: string;
          recorded_at?: string;
          recorded_by: string;
        };
        Update: {
          description?: string;
          equipment_id?: string;
          id?: string;
          kind?: Database['public']['Enums']['maintenance_kind'];
          performed_by?: string;
          performed_on?: string;
          recorded_at?: string;
          recorded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'maintenance_logs_equipment_id_fkey';
            columns: ['equipment_id'];
            isOneToOne: false;
            referencedRelation: 'equipment';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'maintenance_logs_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      manufacturer_capabilities: {
        Row: {
          batch_max: number | null;
          batch_min: number | null;
          batch_unit: string;
          categories: string[];
          certifications: string[];
          in_house_testing: string[];
          organization_id: string;
          safety_contact: string;
          sites: string[];
          storage_conditions: string[];
          trained_staff: number | null;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          batch_max?: number | null;
          batch_min?: number | null;
          batch_unit?: string;
          categories?: string[];
          certifications?: string[];
          in_house_testing?: string[];
          organization_id: string;
          safety_contact?: string;
          sites?: string[];
          storage_conditions?: string[];
          trained_staff?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          batch_max?: number | null;
          batch_min?: number | null;
          batch_unit?: string;
          categories?: string[];
          certifications?: string[];
          in_house_testing?: string[];
          organization_id?: string;
          safety_contact?: string;
          sites?: string[];
          storage_conditions?: string[];
          trained_staff?: number | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'manufacturer_capabilities_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: true;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'manufacturer_capabilities_updated_by_fkey';
            columns: ['updated_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      material_receipt_files: {
        Row: {
          byte_size: number;
          created_at: string;
          file_name: string;
          id: string;
          kind: Database['public']['Enums']['receipt_file_kind'];
          mime_type: string;
          receipt_id: string;
          received_at: string | null;
          sha256: string;
          storage_path: string;
          uploaded_by: string;
        };
        ComputedFields: never;
        Insert: {
          byte_size: number;
          created_at?: string;
          file_name: string;
          id?: string;
          kind: Database['public']['Enums']['receipt_file_kind'];
          mime_type: string;
          receipt_id: string;
          received_at?: string | null;
          sha256: string;
          storage_path: string;
          uploaded_by: string;
        };
        Update: {
          byte_size?: number;
          created_at?: string;
          file_name?: string;
          id?: string;
          kind?: Database['public']['Enums']['receipt_file_kind'];
          mime_type?: string;
          receipt_id?: string;
          received_at?: string | null;
          sha256?: string;
          storage_path?: string;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'material_receipt_files_receipt_id_fkey';
            columns: ['receipt_id'];
            isOneToOne: false;
            referencedRelation: 'material_receipts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'material_receipt_files_uploaded_by_fkey';
            columns: ['uploaded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      material_receipts: {
        Row: {
          condition: Database['public']['Enums']['material_condition'];
          created_at: string;
          expected_on: string | null;
          id: string;
          lot_number: string;
          material_name: string;
          non_conforming_reason: string | null;
          ordered_on: string | null;
          organization_id: string;
          program_id: string | null;
          quantity: number;
          received_on: string;
          recorded_by: string;
          resolution: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          source: Database['public']['Enums']['material_source'];
          supplier_name: string;
          unit: string;
        };
        ComputedFields: never;
        Insert: {
          condition: Database['public']['Enums']['material_condition'];
          created_at?: string;
          expected_on?: string | null;
          id?: string;
          lot_number: string;
          material_name: string;
          non_conforming_reason?: string | null;
          ordered_on?: string | null;
          organization_id: string;
          program_id?: string | null;
          quantity: number;
          received_on: string;
          recorded_by: string;
          resolution?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          source: Database['public']['Enums']['material_source'];
          supplier_name?: string;
          unit: string;
        };
        Update: {
          condition?: Database['public']['Enums']['material_condition'];
          created_at?: string;
          expected_on?: string | null;
          id?: string;
          lot_number?: string;
          material_name?: string;
          non_conforming_reason?: string | null;
          ordered_on?: string | null;
          organization_id?: string;
          program_id?: string | null;
          quantity?: number;
          received_on?: string;
          recorded_by?: string;
          resolution?: string | null;
          resolved_at?: string | null;
          resolved_by?: string | null;
          source?: Database['public']['Enums']['material_source'];
          supplier_name?: string;
          unit?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'material_receipts_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'material_receipts_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'material_receipts_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'material_receipts_resolved_by_fkey';
            columns: ['resolved_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      measurement_series: {
        Row: {
          created_at: string;
          ended_at: string;
          equipment_calibrated: boolean | null;
          equipment_id: string | null;
          id: string;
          instrument_file_id: string | null;
          max_value: number;
          mean_value: number;
          min_value: number;
          peak_deviation: number | null;
          reading_count: number;
          run_id: string;
          seconds_outside_tolerance: number | null;
          source: string;
          started_at: string;
          target_value: number | null;
          tolerance: number | null;
          unit: string | null;
          variable_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          ended_at: string;
          equipment_calibrated?: boolean | null;
          equipment_id?: string | null;
          id?: string;
          instrument_file_id?: string | null;
          max_value: number;
          mean_value: number;
          min_value: number;
          peak_deviation?: number | null;
          reading_count: number;
          run_id: string;
          seconds_outside_tolerance?: number | null;
          source?: string;
          started_at: string;
          target_value?: number | null;
          tolerance?: number | null;
          unit?: string | null;
          variable_id: string;
        };
        Update: {
          created_at?: string;
          ended_at?: string;
          equipment_calibrated?: boolean | null;
          equipment_id?: string | null;
          id?: string;
          instrument_file_id?: string | null;
          max_value?: number;
          mean_value?: number;
          min_value?: number;
          peak_deviation?: number | null;
          reading_count?: number;
          run_id?: string;
          seconds_outside_tolerance?: number | null;
          source?: string;
          started_at?: string;
          target_value?: number | null;
          tolerance?: number | null;
          unit?: string | null;
          variable_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'measurement_series_equipment_id_fkey';
            columns: ['equipment_id'];
            isOneToOne: false;
            referencedRelation: 'equipment';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'measurement_series_instrument_file_id_fkey';
            columns: ['instrument_file_id'];
            isOneToOne: false;
            referencedRelation: 'instrument_files';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'measurement_series_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'measurement_series_variable_id_fkey';
            columns: ['variable_id'];
            isOneToOne: false;
            referencedRelation: 'variables';
            referencedColumns: ['id'];
          },
        ];
      };
      measurements: {
        Row: {
          entered_unit: string | null;
          entered_value: number | null;
          equipment_calibrated: boolean | null;
          equipment_id: string | null;
          id: string;
          method: string;
          note: string;
          observation_id: string | null;
          out_of_expected_range: boolean;
          outside_tolerance: boolean;
          received_at: string;
          recorded_at: string | null;
          recorded_by: string | null;
          run_id: string;
          sample_id: string | null;
          source: string;
          stage: Database['public']['Enums']['record_stage'];
          step_record_id: string | null;
          superseded_by: string | null;
          target_value: number | null;
          unit: string | null;
          value_boolean: boolean | null;
          value_json: Json | null;
          value_number: number | null;
          value_text: string | null;
          variable_id: string;
        };
        ComputedFields: never;
        Insert: {
          entered_unit?: string | null;
          entered_value?: number | null;
          equipment_calibrated?: boolean | null;
          equipment_id?: string | null;
          id?: string;
          method?: string;
          note?: string;
          observation_id?: string | null;
          out_of_expected_range?: boolean;
          outside_tolerance?: boolean;
          received_at?: string;
          recorded_at?: string | null;
          recorded_by?: string | null;
          run_id: string;
          sample_id?: string | null;
          source?: string;
          stage: Database['public']['Enums']['record_stage'];
          step_record_id?: string | null;
          superseded_by?: string | null;
          target_value?: number | null;
          unit?: string | null;
          value_boolean?: boolean | null;
          value_json?: Json | null;
          value_number?: number | null;
          value_text?: string | null;
          variable_id: string;
        };
        Update: {
          entered_unit?: string | null;
          entered_value?: number | null;
          equipment_calibrated?: boolean | null;
          equipment_id?: string | null;
          id?: string;
          method?: string;
          note?: string;
          observation_id?: string | null;
          out_of_expected_range?: boolean;
          outside_tolerance?: boolean;
          received_at?: string;
          recorded_at?: string | null;
          recorded_by?: string | null;
          run_id?: string;
          sample_id?: string | null;
          source?: string;
          stage?: Database['public']['Enums']['record_stage'];
          step_record_id?: string | null;
          superseded_by?: string | null;
          target_value?: number | null;
          unit?: string | null;
          value_boolean?: boolean | null;
          value_json?: Json | null;
          value_number?: number | null;
          value_text?: string | null;
          variable_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'measurements_entered_unit_fkey';
            columns: ['entered_unit'];
            isOneToOne: false;
            referencedRelation: 'units';
            referencedColumns: ['code'];
          },
          {
            foreignKeyName: 'measurements_equipment_id_fkey';
            columns: ['equipment_id'];
            isOneToOne: false;
            referencedRelation: 'equipment';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'measurements_observation_id_fkey';
            columns: ['observation_id'];
            isOneToOne: false;
            referencedRelation: 'observations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'measurements_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'measurements_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'measurements_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'measurements_step_record_id_fkey';
            columns: ['step_record_id'];
            isOneToOne: false;
            referencedRelation: 'run_step_records';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'measurements_superseded_by_fkey';
            columns: ['superseded_by'];
            isOneToOne: false;
            referencedRelation: 'measurements';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'measurements_variable_id_fkey';
            columns: ['variable_id'];
            isOneToOne: false;
            referencedRelation: 'variables';
            referencedColumns: ['id'];
          },
        ];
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
      model_predictions: {
        Row: {
          confidence: number | null;
          config: NonNullable<Json>;
          context: string;
          created_at: string;
          id: string;
          locked_at: string | null;
          model_id: string;
          predicted_at: string;
          predictions: NonNullable<Json>;
          program_id: string;
          prompt: string;
          protocol_version_id: string;
          provider: string;
          response: string;
          rubric_version: string;
          sha256: string | null;
          system_instructions: string;
          tools: string;
        };
        ComputedFields: never;
        Insert: {
          confidence?: number | null;
          config?: NonNullable<Json>;
          context?: string;
          created_at?: string;
          id?: string;
          locked_at?: string | null;
          model_id: string;
          predicted_at?: string;
          predictions: NonNullable<Json>;
          program_id: string;
          prompt: string;
          protocol_version_id: string;
          provider: string;
          response?: string;
          rubric_version: string;
          sha256?: string | null;
          system_instructions?: string;
          tools?: string;
        };
        Update: {
          confidence?: number | null;
          config?: NonNullable<Json>;
          context?: string;
          created_at?: string;
          id?: string;
          locked_at?: string | null;
          model_id?: string;
          predicted_at?: string;
          predictions?: NonNullable<Json>;
          program_id?: string;
          prompt?: string;
          protocol_version_id?: string;
          provider?: string;
          response?: string;
          rubric_version?: string;
          sha256?: string | null;
          system_instructions?: string;
          tools?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'model_predictions_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'model_predictions_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      notifications: {
        Row: {
          channel: Database['public']['Enums']['notification_channel'];
          created_at: string;
          event: string;
          id: string;
          idempotency_key: string;
          link_path: string;
          payload: NonNullable<Json>;
          program_id: string;
          run_id: string | null;
          sent_at: string | null;
          slack_channel: string | null;
          slack_ts: string | null;
          status: Database['public']['Enums']['notification_status'];
        };
        ComputedFields: never;
        Insert: {
          channel: Database['public']['Enums']['notification_channel'];
          created_at?: string;
          event: string;
          id?: string;
          idempotency_key: string;
          link_path: string;
          payload: NonNullable<Json>;
          program_id: string;
          run_id?: string | null;
          sent_at?: string | null;
          slack_channel?: string | null;
          slack_ts?: string | null;
          status?: Database['public']['Enums']['notification_status'];
        };
        Update: {
          channel?: Database['public']['Enums']['notification_channel'];
          created_at?: string;
          event?: string;
          id?: string;
          idempotency_key?: string;
          link_path?: string;
          payload?: NonNullable<Json>;
          program_id?: string;
          run_id?: string | null;
          sent_at?: string | null;
          slack_channel?: string | null;
          slack_ts?: string | null;
          status?: Database['public']['Enums']['notification_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'notifications_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      observation_templates: {
        Row: {
          day_offset: number;
          id: string;
          label_in_photo: boolean;
          late_limit_days: number;
          optional: boolean;
          photo_required: boolean;
          protocol_version_id: string;
          sample_group_id: string | null;
          variable_keys: string[];
          video_required: boolean;
          window_days: number;
        };
        ComputedFields: never;
        Insert: {
          day_offset: number;
          id?: string;
          label_in_photo?: boolean;
          late_limit_days?: number;
          optional?: boolean;
          photo_required?: boolean;
          protocol_version_id: string;
          sample_group_id?: string | null;
          variable_keys?: string[];
          video_required?: boolean;
          window_days?: number;
        };
        Update: {
          day_offset?: number;
          id?: string;
          label_in_photo?: boolean;
          late_limit_days?: number;
          optional?: boolean;
          photo_required?: boolean;
          protocol_version_id?: string;
          sample_group_id?: string | null;
          variable_keys?: string[];
          video_required?: boolean;
          window_days?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'observation_templates_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'observation_templates_sample_group_id_fkey';
            columns: ['sample_group_id'];
            isOneToOne: false;
            referencedRelation: 'sample_groups';
            referencedColumns: ['id'];
          },
        ];
      };
      observations: {
        Row: {
          actual_day_offset: number | null;
          created_at: string;
          day_offset: number | null;
          device_offset_ms: number | null;
          extended_at: string | null;
          extended_by: string | null;
          extension_note: string | null;
          id: string;
          kind: Database['public']['Enums']['observation_kind'];
          late: boolean;
          late_until: string | null;
          note: string;
          received_at: string | null;
          request_id: string | null;
          run_id: string;
          sample_id: string;
          scan_method: Database['public']['Enums']['scan_method'] | null;
          status: Database['public']['Enums']['observation_status'];
          status_reason: string;
          submitted_at: string | null;
          submitted_by: string | null;
          template_id: string | null;
          window_end: string | null;
          window_start: string | null;
        };
        ComputedFields: never;
        Insert: {
          actual_day_offset?: number | null;
          created_at?: string;
          day_offset?: number | null;
          device_offset_ms?: number | null;
          extended_at?: string | null;
          extended_by?: string | null;
          extension_note?: string | null;
          id?: string;
          kind: Database['public']['Enums']['observation_kind'];
          late?: boolean;
          late_until?: string | null;
          note?: string;
          received_at?: string | null;
          request_id?: string | null;
          run_id: string;
          sample_id: string;
          scan_method?: Database['public']['Enums']['scan_method'] | null;
          status?: Database['public']['Enums']['observation_status'];
          status_reason?: string;
          submitted_at?: string | null;
          submitted_by?: string | null;
          template_id?: string | null;
          window_end?: string | null;
          window_start?: string | null;
        };
        Update: {
          actual_day_offset?: number | null;
          created_at?: string;
          day_offset?: number | null;
          device_offset_ms?: number | null;
          extended_at?: string | null;
          extended_by?: string | null;
          extension_note?: string | null;
          id?: string;
          kind?: Database['public']['Enums']['observation_kind'];
          late?: boolean;
          late_until?: string | null;
          note?: string;
          received_at?: string | null;
          request_id?: string | null;
          run_id?: string;
          sample_id?: string;
          scan_method?: Database['public']['Enums']['scan_method'] | null;
          status?: Database['public']['Enums']['observation_status'];
          status_reason?: string;
          submitted_at?: string | null;
          submitted_by?: string | null;
          template_id?: string | null;
          window_end?: string | null;
          window_start?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'observations_extended_by_fkey';
            columns: ['extended_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'observations_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'observations_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'observations_submitted_by_fkey';
            columns: ['submitted_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'observations_template_id_fkey';
            columns: ['template_id'];
            isOneToOne: false;
            referencedRelation: 'observation_templates';
            referencedColumns: ['id'];
          },
        ];
      };
      org_notices: {
        Row: {
          created_at: string;
          id: string;
          kind: string;
          organization_id: string;
          payment_id: string | null;
          read_at: string | null;
          read_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          kind: string;
          organization_id: string;
          payment_id?: string | null;
          read_at?: string | null;
          read_by?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: string;
          organization_id?: string;
          payment_id?: string | null;
          read_at?: string | null;
          read_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'org_notices_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'org_notices_payment_id_fkey';
            columns: ['payment_id'];
            isOneToOne: false;
            referencedRelation: 'payments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'org_notices_read_by_fkey';
            columns: ['read_by'];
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
          earnings_visible_to_members: boolean;
          id: string;
          kind: Database['public']['Enums']['organization_kind'];
          name: string;
          time_zone: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          earnings_visible_to_members?: boolean;
          id?: string;
          kind: Database['public']['Enums']['organization_kind'];
          name: string;
          time_zone?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          earnings_visible_to_members?: boolean;
          id?: string;
          kind?: Database['public']['Enums']['organization_kind'];
          name?: string;
          time_zone?: string;
        };
        Relationships: [];
      };
      parameter_catalog: {
        Row: {
          entered_by: string;
          frequency: string;
          id: string;
          name: string;
          process: string;
          route: string;
          section: string;
          sort_order: number;
          suggested_key: string;
          suggested_role: Database['public']['Enums']['variable_role'];
          suggested_stage: Database['public']['Enums']['record_stage'];
          suggested_type: Database['public']['Enums']['variable_type'];
          suggested_unit: string | null;
          tool: string;
          unit_text: string;
        };
        ComputedFields: never;
        Insert: {
          entered_by?: string;
          frequency?: string;
          id?: string;
          name: string;
          process: string;
          route?: string;
          section: string;
          sort_order: number;
          suggested_key: string;
          suggested_role: Database['public']['Enums']['variable_role'];
          suggested_stage: Database['public']['Enums']['record_stage'];
          suggested_type: Database['public']['Enums']['variable_type'];
          suggested_unit?: string | null;
          tool?: string;
          unit_text?: string;
        };
        Update: {
          entered_by?: string;
          frequency?: string;
          id?: string;
          name?: string;
          process?: string;
          route?: string;
          section?: string;
          sort_order?: number;
          suggested_key?: string;
          suggested_role?: Database['public']['Enums']['variable_role'];
          suggested_stage?: Database['public']['Enums']['record_stage'];
          suggested_type?: Database['public']['Enums']['variable_type'];
          suggested_unit?: string | null;
          tool?: string;
          unit_text?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'parameter_catalog_suggested_unit_fkey';
            columns: ['suggested_unit'];
            isOneToOne: false;
            referencedRelation: 'units';
            referencedColumns: ['code'];
          },
        ];
      };
      payment_deductions: {
        Row: {
          amount_minor: number;
          assignment_id: string;
          created_at: string;
          currency: string;
          decided_by: string;
          id: string;
          reason: string;
          run_id: string;
          suggested_minor: number;
        };
        ComputedFields: never;
        Insert: {
          amount_minor: number;
          assignment_id: string;
          created_at?: string;
          currency: string;
          decided_by: string;
          id?: string;
          reason: string;
          run_id: string;
          suggested_minor: number;
        };
        Update: {
          amount_minor?: number;
          assignment_id?: string;
          created_at?: string;
          currency?: string;
          decided_by?: string;
          id?: string;
          reason?: string;
          run_id?: string;
          suggested_minor?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_deductions_assignment_id_fkey';
            columns: ['assignment_id'];
            isOneToOne: false;
            referencedRelation: 'assignments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_deductions_decided_by_fkey';
            columns: ['decided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_deductions_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_documents: {
        Row: {
          assignment_id: string;
          byte_size: number;
          created_at: string;
          file_name: string;
          id: string;
          kind: Database['public']['Enums']['payment_document_kind'];
          mime_type: string;
          payment_id: string | null;
          received_at: string | null;
          sha256: string;
          storage_path: string;
          uploaded_by: string;
          void_reason: string | null;
          voided_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          assignment_id: string;
          byte_size: number;
          created_at?: string;
          file_name: string;
          id?: string;
          kind: Database['public']['Enums']['payment_document_kind'];
          mime_type: string;
          payment_id?: string | null;
          received_at?: string | null;
          sha256: string;
          storage_path: string;
          uploaded_by: string;
          void_reason?: string | null;
          voided_at?: string | null;
        };
        Update: {
          assignment_id?: string;
          byte_size?: number;
          created_at?: string;
          file_name?: string;
          id?: string;
          kind?: Database['public']['Enums']['payment_document_kind'];
          mime_type?: string;
          payment_id?: string | null;
          received_at?: string | null;
          sha256?: string;
          storage_path?: string;
          uploaded_by?: string;
          void_reason?: string | null;
          voided_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_documents_assignment_id_fkey';
            columns: ['assignment_id'];
            isOneToOne: false;
            referencedRelation: 'assignments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_documents_payment_id_fkey';
            columns: ['payment_id'];
            isOneToOne: false;
            referencedRelation: 'payments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_documents_uploaded_by_fkey';
            columns: ['uploaded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      payment_settings: {
        Row: {
          currency: string;
          second_approval_threshold_minor: number;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          currency: string;
          second_approval_threshold_minor: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          currency?: string;
          second_approval_threshold_minor?: number;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'payment_settings_updated_by_fkey';
            columns: ['updated_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      payments: {
        Row: {
          amount_minor: number;
          approved_by: string | null;
          assignment_id: string;
          bank_reference: string | null;
          confirmed_amount_minor: number | null;
          confirmed_at: string | null;
          confirmed_by: string | null;
          created_at: string;
          currency: string;
          dispute_reason: string | null;
          id: string;
          idempotency_key: string;
          invoice_document_id: string | null;
          program_id: string;
          proof_document_id: string | null;
          released_at: string | null;
          released_by: string | null;
          second_approved_at: string | null;
          second_approved_by: string | null;
          split_transfer: boolean;
          status: Database['public']['Enums']['payment_status'];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_minor: number;
          approved_by?: string | null;
          assignment_id: string;
          bank_reference?: string | null;
          confirmed_amount_minor?: number | null;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          currency: string;
          dispute_reason?: string | null;
          id?: string;
          idempotency_key: string;
          invoice_document_id?: string | null;
          program_id: string;
          proof_document_id?: string | null;
          released_at?: string | null;
          released_by?: string | null;
          second_approved_at?: string | null;
          second_approved_by?: string | null;
          split_transfer?: boolean;
          status?: Database['public']['Enums']['payment_status'];
          updated_at?: string;
        };
        Update: {
          amount_minor?: number;
          approved_by?: string | null;
          assignment_id?: string;
          bank_reference?: string | null;
          confirmed_amount_minor?: number | null;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          created_at?: string;
          currency?: string;
          dispute_reason?: string | null;
          id?: string;
          idempotency_key?: string;
          invoice_document_id?: string | null;
          program_id?: string;
          proof_document_id?: string | null;
          released_at?: string | null;
          released_by?: string | null;
          second_approved_at?: string | null;
          second_approved_by?: string | null;
          split_transfer?: boolean;
          status?: Database['public']['Enums']['payment_status'];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payments_approved_by_fkey';
            columns: ['approved_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_assignment_id_fkey';
            columns: ['assignment_id'];
            isOneToOne: false;
            referencedRelation: 'assignments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_confirmed_by_fkey';
            columns: ['confirmed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_invoice_document';
            columns: ['invoice_document_id'];
            isOneToOne: false;
            referencedRelation: 'payment_documents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_proof_document';
            columns: ['proof_document_id'];
            isOneToOne: false;
            referencedRelation: 'payment_documents';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_released_by_fkey';
            columns: ['released_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_second_approved_by_fkey';
            columns: ['second_approved_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      process_steps: {
        Row: {
          approved_equipment_id: string | null;
          equipment_required: boolean;
          id: string;
          instruction: string;
          photo_required: boolean;
          planned_seconds: number | null;
          protocol_version_id: string;
          step_number: number;
          timed: boolean;
          title: string;
          variable_keys: string[];
          video_required: boolean;
        };
        ComputedFields: never;
        Insert: {
          approved_equipment_id?: string | null;
          equipment_required?: boolean;
          id?: string;
          instruction: string;
          photo_required?: boolean;
          planned_seconds?: number | null;
          protocol_version_id: string;
          step_number: number;
          timed?: boolean;
          title?: string;
          variable_keys?: string[];
          video_required?: boolean;
        };
        Update: {
          approved_equipment_id?: string | null;
          equipment_required?: boolean;
          id?: string;
          instruction?: string;
          photo_required?: boolean;
          planned_seconds?: number | null;
          protocol_version_id?: string;
          step_number?: number;
          timed?: boolean;
          title?: string;
          variable_keys?: string[];
          video_required?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'process_steps_approved_equipment_id_fkey';
            columns: ['approved_equipment_id'];
            isOneToOne: false;
            referencedRelation: 'approved_equipment';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'process_steps_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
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
      program_confidential: {
        Row: {
          hypothesis: string;
          intended_use: string;
          program_id: string;
          research_question: string;
          target_capability: string;
        };
        ComputedFields: never;
        Insert: {
          hypothesis?: string;
          intended_use?: string;
          program_id: string;
          research_question?: string;
          target_capability?: string;
        };
        Update: {
          hypothesis?: string;
          intended_use?: string;
          program_id?: string;
          research_question?: string;
          target_capability?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'program_confidential_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: true;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
        ];
      };
      program_qualifications: {
        Row: {
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          organization_id: string;
          program_id: string;
          status: Database['public']['Enums']['qualification_status'];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          organization_id: string;
          program_id: string;
          status?: Database['public']['Enums']['qualification_status'];
        };
        Update: {
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          organization_id?: string;
          program_id?: string;
          status?: Database['public']['Enums']['qualification_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'program_qualifications_decided_by_fkey';
            columns: ['decided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'program_qualifications_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'program_qualifications_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
        ];
      };
      program_templates: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          snapshot: NonNullable<Json>;
          source_protocol_version_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name: string;
          snapshot: NonNullable<Json>;
          source_protocol_version_id?: string | null;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name?: string;
          snapshot?: NonNullable<Json>;
          source_protocol_version_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'program_templates_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'program_templates_source_protocol_version_id_fkey';
            columns: ['source_protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      programs: {
        Row: {
          closed_at: string | null;
          code: string;
          created_at: string;
          equipment_check_required: boolean;
          expert_verification: boolean;
          id: string;
          name: string;
          program_type: Database['public']['Enums']['program_type'];
          require_location: boolean;
          required_data_uses: string[];
          retained_sample_every: number | null;
          status: Database['public']['Enums']['program_status'];
          supervisor_review: boolean;
        };
        ComputedFields: never;
        Insert: {
          closed_at?: string | null;
          code: string;
          created_at?: string;
          equipment_check_required?: boolean;
          expert_verification?: boolean;
          id?: string;
          name: string;
          program_type: Database['public']['Enums']['program_type'];
          require_location?: boolean;
          required_data_uses?: string[];
          retained_sample_every?: number | null;
          status?: Database['public']['Enums']['program_status'];
          supervisor_review?: boolean;
        };
        Update: {
          closed_at?: string | null;
          code?: string;
          created_at?: string;
          equipment_check_required?: boolean;
          expert_verification?: boolean;
          id?: string;
          name?: string;
          program_type?: Database['public']['Enums']['program_type'];
          require_location?: boolean;
          required_data_uses?: string[];
          retained_sample_every?: number | null;
          status?: Database['public']['Enums']['program_status'];
          supervisor_review?: boolean;
        };
        Relationships: [];
      };
      protocol_versions: {
        Row: {
          acceptance_criteria: string;
          created_at: string;
          created_by: string | null;
          id: string;
          photo_protocol: string;
          program_id: string;
          published_at: string | null;
          randomise_run_order: boolean;
          safety_stop: string;
          status: Database['public']['Enums']['protocol_status'];
          version: number;
        };
        ComputedFields: never;
        Insert: {
          acceptance_criteria?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          photo_protocol?: string;
          program_id: string;
          published_at?: string | null;
          randomise_run_order?: boolean;
          safety_stop?: string;
          status?: Database['public']['Enums']['protocol_status'];
          version: number;
        };
        Update: {
          acceptance_criteria?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          photo_protocol?: string;
          program_id?: string;
          published_at?: string | null;
          randomise_run_order?: boolean;
          safety_stop?: string;
          status?: Database['public']['Enums']['protocol_status'];
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'protocol_versions_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'protocol_versions_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
        ];
      };
      qualification_items: {
        Row: {
          decided_at: string | null;
          decided_by: string | null;
          escalated_by: string | null;
          escalation_reason: string | null;
          id: string;
          kind: Database['public']['Enums']['qualification_item_kind'];
          label: string;
          note: string;
          qualification_id: string;
          requirement: string | null;
          second_approver: string | null;
          status: Database['public']['Enums']['qualification_item_status'];
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string | null;
          decided_by?: string | null;
          escalated_by?: string | null;
          escalation_reason?: string | null;
          id?: string;
          kind: Database['public']['Enums']['qualification_item_kind'];
          label: string;
          note?: string;
          qualification_id: string;
          requirement?: string | null;
          second_approver?: string | null;
          status?: Database['public']['Enums']['qualification_item_status'];
        };
        Update: {
          decided_at?: string | null;
          decided_by?: string | null;
          escalated_by?: string | null;
          escalation_reason?: string | null;
          id?: string;
          kind?: Database['public']['Enums']['qualification_item_kind'];
          label?: string;
          note?: string;
          qualification_id?: string;
          requirement?: string | null;
          second_approver?: string | null;
          status?: Database['public']['Enums']['qualification_item_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'qualification_items_decided_by_fkey';
            columns: ['decided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'qualification_items_escalated_by_fkey';
            columns: ['escalated_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'qualification_items_qualification_id_fkey';
            columns: ['qualification_id'];
            isOneToOne: false;
            referencedRelation: 'program_qualifications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'qualification_items_second_approver_fkey';
            columns: ['second_approver'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      readings: {
        Row: {
          read_at: string;
          series_id: string;
          value: number;
        };
        ComputedFields: never;
        Insert: {
          read_at: string;
          series_id: string;
          value: number;
        };
        Update: {
          read_at?: string;
          series_id?: string;
          value?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'readings_series_id_fkey';
            columns: ['series_id'];
            isOneToOne: false;
            referencedRelation: 'measurement_series';
            referencedColumns: ['id'];
          },
        ];
      };
      reconciliation_items: {
        Row: {
          amount_minor: number;
          assignment_id: string;
          created_at: string;
          currency: string;
          detail: string;
          id: string;
          kind: Database['public']['Enums']['reconciliation_kind'];
          payment_id: string | null;
          resolution_note: string;
          resolved_at: string | null;
          resolved_by: string | null;
          status: Database['public']['Enums']['reconciliation_status'];
        };
        ComputedFields: never;
        Insert: {
          amount_minor: number;
          assignment_id: string;
          created_at?: string;
          currency: string;
          detail?: string;
          id?: string;
          kind: Database['public']['Enums']['reconciliation_kind'];
          payment_id?: string | null;
          resolution_note?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: Database['public']['Enums']['reconciliation_status'];
        };
        Update: {
          amount_minor?: number;
          assignment_id?: string;
          created_at?: string;
          currency?: string;
          detail?: string;
          id?: string;
          kind?: Database['public']['Enums']['reconciliation_kind'];
          payment_id?: string | null;
          resolution_note?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          status?: Database['public']['Enums']['reconciliation_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'reconciliation_items_assignment_id_fkey';
            columns: ['assignment_id'];
            isOneToOne: false;
            referencedRelation: 'assignments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'reconciliation_items_payment_id_fkey';
            columns: ['payment_id'];
            isOneToOne: false;
            referencedRelation: 'payments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'reconciliation_items_resolved_by_fkey';
            columns: ['resolved_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      release_deliveries: {
        Row: {
          buyer: string;
          delivered_at: string;
          id: string;
          license: string;
          recorded_by: string;
          release_id: string;
        };
        ComputedFields: never;
        Insert: {
          buyer: string;
          delivered_at?: string;
          id?: string;
          license: string;
          recorded_by: string;
          release_id: string;
        };
        Update: {
          buyer?: string;
          delivered_at?: string;
          id?: string;
          license?: string;
          recorded_by?: string;
          release_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'release_deliveries_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'release_deliveries_release_id_fkey';
            columns: ['release_id'];
            isOneToOne: false;
            referencedRelation: 'dataset_releases';
            referencedColumns: ['id'];
          },
        ];
      };
      release_download_links: {
        Row: {
          created_at: string;
          created_by: string;
          expires_at: string;
          id: string;
          recipient: string;
          release_id: string;
          revoked_at: string | null;
          revoked_by: string | null;
          token_sha256: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          expires_at: string;
          id?: string;
          recipient: string;
          release_id: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
          token_sha256: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          expires_at?: string;
          id?: string;
          recipient?: string;
          release_id?: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
          token_sha256?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'release_download_links_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'release_download_links_release_id_fkey';
            columns: ['release_id'];
            isOneToOne: false;
            referencedRelation: 'dataset_releases';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'release_download_links_revoked_by_fkey';
            columns: ['revoked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      release_downloads: {
        Row: {
          downloaded_at: string;
          file: string;
          id: number;
          link_id: string;
        };
        ComputedFields: never;
        Insert: {
          downloaded_at?: string;
          file: string;
          id?: never;
          link_id: string;
        };
        Update: {
          downloaded_at?: string;
          file?: string;
          id?: never;
          link_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'release_downloads_link_id_fkey';
            columns: ['link_id'];
            isOneToOne: false;
            referencedRelation: 'release_download_links';
            referencedColumns: ['id'];
          },
        ];
      };
      release_items: {
        Row: {
          included: boolean;
          outcome: Database['public']['Enums']['run_outcome'] | null;
          quality_status: Database['public']['Enums']['data_quality'];
          reason: string;
          release_id: string;
          run_id: string;
          source_revision: number;
        };
        ComputedFields: never;
        Insert: {
          included: boolean;
          outcome?: Database['public']['Enums']['run_outcome'] | null;
          quality_status: Database['public']['Enums']['data_quality'];
          reason: string;
          release_id: string;
          run_id: string;
          source_revision: number;
        };
        Update: {
          included?: boolean;
          outcome?: Database['public']['Enums']['run_outcome'] | null;
          quality_status?: Database['public']['Enums']['data_quality'];
          reason?: string;
          release_id?: string;
          run_id?: string;
          source_revision?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'release_items_release_id_fkey';
            columns: ['release_id'];
            isOneToOne: false;
            referencedRelation: 'dataset_releases';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'release_items_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      release_redactions: {
        Row: {
          action: string;
          created_at: string;
          created_by: string;
          id: string;
          key: string;
          reason: string;
          release_id: string;
          target: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          created_at?: string;
          created_by: string;
          id?: string;
          key: string;
          reason: string;
          release_id: string;
          target: string;
        };
        Update: {
          action?: string;
          created_at?: string;
          created_by?: string;
          id?: string;
          key?: string;
          reason?: string;
          release_id?: string;
          target?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'release_redactions_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'release_redactions_release_id_fkey';
            columns: ['release_id'];
            isOneToOne: false;
            referencedRelation: 'dataset_releases';
            referencedColumns: ['id'];
          },
        ];
      };
      release_samples: {
        Row: {
          included: boolean;
          reason: string;
          release_id: string;
          sample_id: string;
          side: Database['public']['Enums']['split_side'] | null;
        };
        ComputedFields: never;
        Insert: {
          included: boolean;
          reason: string;
          release_id: string;
          sample_id: string;
          side?: Database['public']['Enums']['split_side'] | null;
        };
        Update: {
          included?: boolean;
          reason?: string;
          release_id?: string;
          sample_id?: string;
          side?: Database['public']['Enums']['split_side'] | null;
        };
        Relationships: [
          {
            foreignKeyName: 'release_samples_release_id_fkey';
            columns: ['release_id'];
            isOneToOne: false;
            referencedRelation: 'dataset_releases';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'release_samples_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
        ];
      };
      release_signoffs: {
        Row: {
          expert_profile: NonNullable<Json>;
          kind: Database['public']['Enums']['signoff_kind'];
          note: string;
          release_id: string;
          signed_at: string;
          signed_by: string;
        };
        ComputedFields: never;
        Insert: {
          expert_profile?: NonNullable<Json>;
          kind: Database['public']['Enums']['signoff_kind'];
          note: string;
          release_id: string;
          signed_at?: string;
          signed_by: string;
        };
        Update: {
          expert_profile?: NonNullable<Json>;
          kind?: Database['public']['Enums']['signoff_kind'];
          note?: string;
          release_id?: string;
          signed_at?: string;
          signed_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'release_signoffs_release_id_fkey';
            columns: ['release_id'];
            isOneToOne: false;
            referencedRelation: 'dataset_releases';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'release_signoffs_signed_by_fkey';
            columns: ['signed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      reminder_deliveries: {
        Row: {
          created_at: string;
          detail: string;
          due_count: number;
          id: string;
          local_day: string;
          overdue_count: number;
          status: Database['public']['Enums']['reminder_status'];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          detail?: string;
          due_count: number;
          id?: string;
          local_day: string;
          overdue_count: number;
          status: Database['public']['Enums']['reminder_status'];
          user_id: string;
        };
        Update: {
          created_at?: string;
          detail?: string;
          due_count?: number;
          id?: string;
          local_day?: string;
          overdue_count?: number;
          status?: Database['public']['Enums']['reminder_status'];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'reminder_deliveries_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      retention_policies: {
        Row: {
          archive_after_days: number | null;
          program_id: string;
          updated_at: string;
          updated_by: string;
        };
        ComputedFields: never;
        Insert: {
          archive_after_days?: number | null;
          program_id: string;
          updated_at?: string;
          updated_by: string;
        };
        Update: {
          archive_after_days?: number | null;
          program_id?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'retention_policies_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: true;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'retention_policies_updated_by_fkey';
            columns: ['updated_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      reviews: {
        Row: {
          decided_at: string;
          decision: Database['public']['Enums']['review_decision'];
          field_instructions: NonNullable<Json>;
          id: string;
          note: string;
          outcome: Database['public']['Enums']['run_outcome'] | null;
          reviewer: string;
          revision: number;
          run_id: string;
          stage: Database['public']['Enums']['review_stage'];
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string;
          decision: Database['public']['Enums']['review_decision'];
          field_instructions?: NonNullable<Json>;
          id?: string;
          note?: string;
          outcome?: Database['public']['Enums']['run_outcome'] | null;
          reviewer: string;
          revision: number;
          run_id: string;
          stage: Database['public']['Enums']['review_stage'];
        };
        Update: {
          decided_at?: string;
          decision?: Database['public']['Enums']['review_decision'];
          field_instructions?: NonNullable<Json>;
          id?: string;
          note?: string;
          outcome?: Database['public']['Enums']['run_outcome'] | null;
          reviewer?: string;
          revision?: number;
          run_id?: string;
          stage?: Database['public']['Enums']['review_stage'];
        };
        Relationships: [
          {
            foreignKeyName: 'reviews_reviewer_fkey';
            columns: ['reviewer'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'reviews_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      revisions: {
        Row: {
          actor: string;
          created_at: string;
          id: string;
          new_measurement_id: string;
          new_value: NonNullable<Json>;
          old_measurement_id: string;
          old_value: NonNullable<Json>;
          reason: string;
          run_id: string;
          run_revision: number;
          variable_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor: string;
          created_at?: string;
          id?: string;
          new_measurement_id: string;
          new_value: NonNullable<Json>;
          old_measurement_id: string;
          old_value: NonNullable<Json>;
          reason: string;
          run_id: string;
          run_revision: number;
          variable_id: string;
        };
        Update: {
          actor?: string;
          created_at?: string;
          id?: string;
          new_measurement_id?: string;
          new_value?: NonNullable<Json>;
          old_measurement_id?: string;
          old_value?: NonNullable<Json>;
          reason?: string;
          run_id?: string;
          run_revision?: number;
          variable_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'revisions_actor_fkey';
            columns: ['actor'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'revisions_new_measurement_id_fkey';
            columns: ['new_measurement_id'];
            isOneToOne: true;
            referencedRelation: 'measurements';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'revisions_old_measurement_id_fkey';
            columns: ['old_measurement_id'];
            isOneToOne: true;
            referencedRelation: 'measurements';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'revisions_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'revisions_variable_id_fkey';
            columns: ['variable_id'];
            isOneToOne: false;
            referencedRelation: 'variables';
            referencedColumns: ['id'];
          },
        ];
      };
      run_equipment: {
        Row: {
          attached_at: string;
          attached_by: string;
          calibrated: boolean;
          equipment_id: string;
          run_id: string;
          scan_method: Database['public']['Enums']['scan_method'];
        };
        ComputedFields: never;
        Insert: {
          attached_at?: string;
          attached_by: string;
          calibrated: boolean;
          equipment_id: string;
          run_id: string;
          scan_method: Database['public']['Enums']['scan_method'];
        };
        Update: {
          attached_at?: string;
          attached_by?: string;
          calibrated?: boolean;
          equipment_id?: string;
          run_id?: string;
          scan_method?: Database['public']['Enums']['scan_method'];
        };
        Relationships: [
          {
            foreignKeyName: 'run_equipment_attached_by_fkey';
            columns: ['attached_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'run_equipment_equipment_id_fkey';
            columns: ['equipment_id'];
            isOneToOne: false;
            referencedRelation: 'equipment';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'run_equipment_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      run_step_evidence: {
        Row: {
          created_at: string;
          evidence_id: string;
          step_record_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          evidence_id: string;
          step_record_id: string;
        };
        Update: {
          created_at?: string;
          evidence_id?: string;
          step_record_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'run_step_evidence_evidence_id_fkey';
            columns: ['evidence_id'];
            isOneToOne: true;
            referencedRelation: 'evidence';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'run_step_evidence_step_record_id_fkey';
            columns: ['step_record_id'];
            isOneToOne: false;
            referencedRelation: 'run_step_records';
            referencedColumns: ['id'];
          },
        ];
      };
      run_step_records: {
        Row: {
          device_offset_ms: number;
          ended_at: string | null;
          id: string;
          note: string;
          received_at: string;
          recorded_by: string;
          request_id: string;
          run_id: string;
          started_at: string | null;
          step_id: string;
        };
        ComputedFields: never;
        Insert: {
          device_offset_ms: number;
          ended_at?: string | null;
          id?: string;
          note?: string;
          received_at?: string;
          recorded_by: string;
          request_id: string;
          run_id: string;
          started_at?: string | null;
          step_id: string;
        };
        Update: {
          device_offset_ms?: number;
          ended_at?: string | null;
          id?: string;
          note?: string;
          received_at?: string;
          recorded_by?: string;
          request_id?: string;
          run_id?: string;
          started_at?: string | null;
          step_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'run_step_records_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'run_step_records_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'run_step_records_step_id_fkey';
            columns: ['step_id'];
            isOneToOne: false;
            referencedRelation: 'process_steps';
            referencedColumns: ['id'];
          },
        ];
      };
      run_terms_changes: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          agreement_id: string;
          id: string;
          proposed_at: string;
          proposed_by: string;
          run_id: string;
          status: Database['public']['Enums']['run_terms_change_status'];
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          agreement_id: string;
          id?: string;
          proposed_at?: string;
          proposed_by: string;
          run_id: string;
          status?: Database['public']['Enums']['run_terms_change_status'];
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          agreement_id?: string;
          id?: string;
          proposed_at?: string;
          proposed_by?: string;
          run_id?: string;
          status?: Database['public']['Enums']['run_terms_change_status'];
        };
        Relationships: [
          {
            foreignKeyName: 'run_terms_changes_accepted_by_fkey';
            columns: ['accepted_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'run_terms_changes_agreement_id_fkey';
            columns: ['agreement_id'];
            isOneToOne: false;
            referencedRelation: 'agreements';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'run_terms_changes_proposed_by_fkey';
            columns: ['proposed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'run_terms_changes_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      runs: {
        Row: {
          agreement_id: string | null;
          assigned_to: string | null;
          assignment_id: string | null;
          closed_early_at: string | null;
          code: string | null;
          committed_at: string | null;
          committed_by: string | null;
          created_at: string;
          currency: string | null;
          design_condition_id: string;
          expert_status: Database['public']['Enums']['expert_status'];
          id: string;
          outcome: Database['public']['Enums']['run_outcome'] | null;
          payment_terms: Database['public']['Enums']['payment_terms'] | null;
          produced_at: string | null;
          production_device_offset_ms: number | null;
          production_logged_by: string | null;
          production_milestone_pct: number | null;
          production_received_at: string | null;
          production_request_id: string | null;
          production_verified_at: string | null;
          production_verified_by: string | null;
          program_id: string;
          proposed_outcome: Database['public']['Enums']['run_outcome'] | null;
          protocol_version_id: string;
          quality_status: Database['public']['Enums']['data_quality'];
          rate_minor: number | null;
          revision: number;
          run_number: number;
          stage: Database['public']['Enums']['run_stage'];
          terms_version: number | null;
        };
        ComputedFields: never;
        Insert: {
          agreement_id?: string | null;
          assigned_to?: string | null;
          assignment_id?: string | null;
          closed_early_at?: string | null;
          code?: never;
          committed_at?: string | null;
          committed_by?: string | null;
          created_at?: string;
          currency?: string | null;
          design_condition_id: string;
          expert_status?: Database['public']['Enums']['expert_status'];
          id?: string;
          outcome?: Database['public']['Enums']['run_outcome'] | null;
          payment_terms?: Database['public']['Enums']['payment_terms'] | null;
          produced_at?: string | null;
          production_device_offset_ms?: number | null;
          production_logged_by?: string | null;
          production_milestone_pct?: number | null;
          production_received_at?: string | null;
          production_request_id?: string | null;
          production_verified_at?: string | null;
          production_verified_by?: string | null;
          program_id: string;
          proposed_outcome?: Database['public']['Enums']['run_outcome'] | null;
          protocol_version_id: string;
          quality_status?: Database['public']['Enums']['data_quality'];
          rate_minor?: number | null;
          revision?: number;
          run_number: number;
          stage?: Database['public']['Enums']['run_stage'];
          terms_version?: number | null;
        };
        Update: {
          agreement_id?: string | null;
          assigned_to?: string | null;
          assignment_id?: string | null;
          closed_early_at?: string | null;
          code?: never;
          committed_at?: string | null;
          committed_by?: string | null;
          created_at?: string;
          currency?: string | null;
          design_condition_id?: string;
          expert_status?: Database['public']['Enums']['expert_status'];
          id?: string;
          outcome?: Database['public']['Enums']['run_outcome'] | null;
          payment_terms?: Database['public']['Enums']['payment_terms'] | null;
          produced_at?: string | null;
          production_device_offset_ms?: number | null;
          production_logged_by?: string | null;
          production_milestone_pct?: number | null;
          production_received_at?: string | null;
          production_request_id?: string | null;
          production_verified_at?: string | null;
          production_verified_by?: string | null;
          program_id?: string;
          proposed_outcome?: Database['public']['Enums']['run_outcome'] | null;
          protocol_version_id?: string;
          quality_status?: Database['public']['Enums']['data_quality'];
          rate_minor?: number | null;
          revision?: number;
          run_number?: number;
          stage?: Database['public']['Enums']['run_stage'];
          terms_version?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'runs_agreement_id_fkey';
            columns: ['agreement_id'];
            isOneToOne: false;
            referencedRelation: 'agreements';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'runs_assigned_to_fkey';
            columns: ['assigned_to'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'runs_assignment_id_fkey';
            columns: ['assignment_id'];
            isOneToOne: false;
            referencedRelation: 'assignments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'runs_committed_by_fkey';
            columns: ['committed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'runs_design_condition_id_fkey';
            columns: ['design_condition_id'];
            isOneToOne: false;
            referencedRelation: 'design_conditions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'runs_production_logged_by_fkey';
            columns: ['production_logged_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'runs_production_verified_by_fkey';
            columns: ['production_verified_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'runs_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'runs_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      sample_groups: {
        Row: {
          container: string;
          id: string;
          name: string;
          protocol_version_id: string;
          samples_per_run: number;
          storage: string;
        };
        ComputedFields: never;
        Insert: {
          container?: string;
          id?: string;
          name: string;
          protocol_version_id: string;
          samples_per_run: number;
          storage?: string;
        };
        Update: {
          container?: string;
          id?: string;
          name?: string;
          protocol_version_id?: string;
          samples_per_run?: number;
          storage?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'sample_groups_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
        ];
      };
      samples: {
        Row: {
          code: string;
          created_at: string;
          id: string;
          labelled_at: string | null;
          labels_printed_at: string | null;
          parent_sample_id: string | null;
          run_id: string;
          sample_group_id: string;
          sample_number: number;
          status: Database['public']['Enums']['sample_status'];
          status_changed_at: string | null;
          status_reason: string;
          storage_condition: string;
          storage_location: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          id?: string;
          labelled_at?: string | null;
          labels_printed_at?: string | null;
          parent_sample_id?: string | null;
          run_id: string;
          sample_group_id: string;
          sample_number: number;
          status?: Database['public']['Enums']['sample_status'];
          status_changed_at?: string | null;
          status_reason?: string;
          storage_condition?: string;
          storage_location?: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          id?: string;
          labelled_at?: string | null;
          labels_printed_at?: string | null;
          parent_sample_id?: string | null;
          run_id?: string;
          sample_group_id?: string;
          sample_number?: number;
          status?: Database['public']['Enums']['sample_status'];
          status_changed_at?: string | null;
          status_reason?: string;
          storage_condition?: string;
          storage_location?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'samples_parent_sample_id_fkey';
            columns: ['parent_sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'samples_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'samples_sample_group_id_fkey';
            columns: ['sample_group_id'];
            isOneToOne: false;
            referencedRelation: 'sample_groups';
            referencedColumns: ['id'];
          },
        ];
      };
      shipment_samples: {
        Row: {
          sample_id: string;
          shipment_id: string;
        };
        ComputedFields: never;
        Insert: {
          sample_id: string;
          shipment_id: string;
        };
        Update: {
          sample_id?: string;
          shipment_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'shipment_samples_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: false;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'shipment_samples_shipment_id_fkey';
            columns: ['shipment_id'];
            isOneToOne: false;
            referencedRelation: 'shipments';
            referencedColumns: ['id'];
          },
        ];
      };
      shipments: {
        Row: {
          carrier: string;
          created_at: string;
          destination: string;
          id: string;
          note: string;
          organization_id: string;
          received_by: string | null;
          received_on: string | null;
          recorded_by: string;
          shipped_on: string;
          tracking_number: string;
        };
        ComputedFields: never;
        Insert: {
          carrier: string;
          created_at?: string;
          destination: string;
          id?: string;
          note?: string;
          organization_id: string;
          received_by?: string | null;
          received_on?: string | null;
          recorded_by: string;
          shipped_on: string;
          tracking_number?: string;
        };
        Update: {
          carrier?: string;
          created_at?: string;
          destination?: string;
          id?: string;
          note?: string;
          organization_id?: string;
          received_by?: string | null;
          received_on?: string | null;
          recorded_by?: string;
          shipped_on?: string;
          tracking_number?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'shipments_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'shipments_received_by_fkey';
            columns: ['received_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'shipments_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      simulation_ledger_entries: {
        Row: {
          amount_minor: number;
          assignment_id: string;
          created_at: string;
          created_by: string | null;
          currency: string;
          id: string;
          idempotency_key: string;
          kind: Database['public']['Enums']['ledger_kind'];
          organization_id: string;
          program_id: string;
          run_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount_minor: number;
          assignment_id: string;
          created_at?: string;
          created_by?: string | null;
          currency: string;
          id?: string;
          idempotency_key: string;
          kind: Database['public']['Enums']['ledger_kind'];
          organization_id: string;
          program_id: string;
          run_id?: string | null;
        };
        Update: {
          amount_minor?: number;
          assignment_id?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          idempotency_key?: string;
          kind?: Database['public']['Enums']['ledger_kind'];
          organization_id?: string;
          program_id?: string;
          run_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'simulation_ledger_entries_assignment_id_fkey';
            columns: ['assignment_id'];
            isOneToOne: false;
            referencedRelation: 'assignments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'simulation_ledger_entries_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'simulation_ledger_entries_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'simulation_ledger_entries_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      slack_threads: {
        Row: {
          created_at: string;
          run_id: string;
          slack_channel: string;
          thread_ts: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          run_id: string;
          slack_channel: string;
          thread_ts: string;
        };
        Update: {
          created_at?: string;
          run_id?: string;
          slack_channel?: string;
          thread_ts?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'slack_threads_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: true;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
        ];
      };
      sop_acknowledgements: {
        Row: {
          acknowledged_at: string;
          sop_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          acknowledged_at?: string;
          sop_id: string;
          user_id: string;
        };
        Update: {
          acknowledged_at?: string;
          sop_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'sop_acknowledgements_sop_id_fkey';
            columns: ['sop_id'];
            isOneToOne: false;
            referencedRelation: 'sops';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'sop_acknowledgements_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      sops: {
        Row: {
          byte_size: number;
          code: string;
          created_at: string;
          created_by: string;
          effective_on: string;
          file_name: string;
          id: string;
          received_at: string | null;
          sha256: string;
          storage_path: string;
          summary: string;
          title: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          byte_size: number;
          code: string;
          created_at?: string;
          created_by: string;
          effective_on: string;
          file_name: string;
          id?: string;
          received_at?: string | null;
          sha256: string;
          storage_path: string;
          summary?: string;
          title: string;
          version: number;
        };
        Update: {
          byte_size?: number;
          code?: string;
          created_at?: string;
          created_by?: string;
          effective_on?: string;
          file_name?: string;
          id?: string;
          received_at?: string | null;
          sha256?: string;
          storage_path?: string;
          summary?: string;
          title?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'sops_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      split_assignments: {
        Row: {
          assigned_at: string;
          assigned_by: string;
          program_id: string;
          sample_id: string;
          side: Database['public']['Enums']['split_side'];
        };
        ComputedFields: never;
        Insert: {
          assigned_at?: string;
          assigned_by: string;
          program_id: string;
          sample_id: string;
          side: Database['public']['Enums']['split_side'];
        };
        Update: {
          assigned_at?: string;
          assigned_by?: string;
          program_id?: string;
          sample_id?: string;
          side?: Database['public']['Enums']['split_side'];
        };
        Relationships: [
          {
            foreignKeyName: 'split_assignments_assigned_by_fkey';
            columns: ['assigned_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'split_assignments_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'split_assignments_sample_id_fkey';
            columns: ['sample_id'];
            isOneToOne: true;
            referencedRelation: 'samples';
            referencedColumns: ['id'];
          },
        ];
      };
      split_policies: {
        Row: {
          grouping_level: Database['public']['Enums']['split_level'];
          locked_at: string | null;
          locked_by: string | null;
          program_id: string;
          rationale: string;
          set_at: string;
          set_by: string;
        };
        ComputedFields: never;
        Insert: {
          grouping_level: Database['public']['Enums']['split_level'];
          locked_at?: string | null;
          locked_by?: string | null;
          program_id: string;
          rationale: string;
          set_at?: string;
          set_by: string;
        };
        Update: {
          grouping_level?: Database['public']['Enums']['split_level'];
          locked_at?: string | null;
          locked_by?: string | null;
          program_id?: string;
          rationale?: string;
          set_at?: string;
          set_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'split_policies_locked_by_fkey';
            columns: ['locked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'split_policies_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: true;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'split_policies_set_by_fkey';
            columns: ['set_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      supervisor_holds: {
        Row: {
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          kind: string;
          note: string;
          observation_id: string | null;
          run_id: string;
          status: Database['public']['Enums']['supervisor_hold_status'];
          submitted_at: string;
          submitted_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          kind: string;
          note?: string;
          observation_id?: string | null;
          run_id: string;
          status?: Database['public']['Enums']['supervisor_hold_status'];
          submitted_at?: string;
          submitted_by?: string | null;
        };
        Update: {
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          kind?: string;
          note?: string;
          observation_id?: string | null;
          run_id?: string;
          status?: Database['public']['Enums']['supervisor_hold_status'];
          submitted_at?: string;
          submitted_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'supervisor_holds_decided_by_fkey';
            columns: ['decided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'supervisor_holds_observation_id_fkey';
            columns: ['observation_id'];
            isOneToOne: false;
            referencedRelation: 'observations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'supervisor_holds_run_id_fkey';
            columns: ['run_id'];
            isOneToOne: false;
            referencedRelation: 'runs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'supervisor_holds_submitted_by_fkey';
            columns: ['submitted_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      supply_requests: {
        Row: {
          carrier: string | null;
          created_at: string;
          id: string;
          item: string;
          needed_by: string | null;
          note: string;
          organization_id: string;
          program_id: string | null;
          quantity: number;
          receipt_id: string | null;
          requested_by: string;
          response: string | null;
          shipped_on: string | null;
          status: Database['public']['Enums']['supply_request_status'];
          tracking_number: string | null;
          unit: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          carrier?: string | null;
          created_at?: string;
          id?: string;
          item: string;
          needed_by?: string | null;
          note?: string;
          organization_id: string;
          program_id?: string | null;
          quantity: number;
          receipt_id?: string | null;
          requested_by: string;
          response?: string | null;
          shipped_on?: string | null;
          status?: Database['public']['Enums']['supply_request_status'];
          tracking_number?: string | null;
          unit: string;
          updated_at?: string;
        };
        Update: {
          carrier?: string | null;
          created_at?: string;
          id?: string;
          item?: string;
          needed_by?: string | null;
          note?: string;
          organization_id?: string;
          program_id?: string | null;
          quantity?: number;
          receipt_id?: string | null;
          requested_by?: string;
          response?: string | null;
          shipped_on?: string | null;
          status?: Database['public']['Enums']['supply_request_status'];
          tracking_number?: string | null;
          unit?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'supply_requests_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'supply_requests_program_id_fkey';
            columns: ['program_id'];
            isOneToOne: false;
            referencedRelation: 'programs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'supply_requests_receipt_id_fkey';
            columns: ['receipt_id'];
            isOneToOne: false;
            referencedRelation: 'material_receipts';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'supply_requests_requested_by_fkey';
            columns: ['requested_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      units: {
        Row: {
          code: string;
          dimension: string;
          sort_order: number;
          to_base_factor: number;
          to_base_offset: number;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          dimension: string;
          sort_order?: number;
          to_base_factor: number;
          to_base_offset?: number;
        };
        Update: {
          code?: string;
          dimension?: string;
          sort_order?: number;
          to_base_factor?: number;
          to_base_offset?: number;
        };
        Relationships: [];
      };
      variables: {
        Row: {
          alternative_units: string[];
          choices: string[] | null;
          config: NonNullable<Json>;
          data_type: Database['public']['Enums']['variable_type'];
          expected_max: number | null;
          expected_min: number | null;
          hard_max: number | null;
          hard_min: number | null;
          id: string;
          key: string;
          levels: number[] | null;
          method: string;
          name: string;
          protocol_version_id: string;
          role: Database['public']['Enums']['variable_role'];
          sort_order: number;
          stage: Database['public']['Enums']['record_stage'];
          target: number | null;
          tolerance: number | null;
          unit: string | null;
        };
        ComputedFields: never;
        Insert: {
          alternative_units?: string[];
          choices?: string[] | null;
          config?: NonNullable<Json>;
          data_type: Database['public']['Enums']['variable_type'];
          expected_max?: number | null;
          expected_min?: number | null;
          hard_max?: number | null;
          hard_min?: number | null;
          id?: string;
          key: string;
          levels?: number[] | null;
          method?: string;
          name: string;
          protocol_version_id: string;
          role: Database['public']['Enums']['variable_role'];
          sort_order?: number;
          stage: Database['public']['Enums']['record_stage'];
          target?: number | null;
          tolerance?: number | null;
          unit?: string | null;
        };
        Update: {
          alternative_units?: string[];
          choices?: string[] | null;
          config?: NonNullable<Json>;
          data_type?: Database['public']['Enums']['variable_type'];
          expected_max?: number | null;
          expected_min?: number | null;
          hard_max?: number | null;
          hard_min?: number | null;
          id?: string;
          key?: string;
          levels?: number[] | null;
          method?: string;
          name?: string;
          protocol_version_id?: string;
          role?: Database['public']['Enums']['variable_role'];
          sort_order?: number;
          stage?: Database['public']['Enums']['record_stage'];
          target?: number | null;
          tolerance?: number | null;
          unit?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'variables_protocol_version_id_fkey';
            columns: ['protocol_version_id'];
            isOneToOne: false;
            referencedRelation: 'protocol_versions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'variables_unit_fk';
            columns: ['unit'];
            isOneToOne: false;
            referencedRelation: 'units';
            referencedColumns: ['code'];
          },
        ];
      };
      view_as_events: {
        Row: {
          actor_id: string;
          created_at: string;
          id: string;
          role: Database['public']['Enums']['app_role'];
          target_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          created_at?: string;
          id?: string;
          role: Database['public']['Enums']['app_role'];
          target_id: string;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          id?: string;
          role?: Database['public']['Enums']['app_role'];
          target_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'view_as_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'view_as_events_target_id_fkey';
            columns: ['target_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      earnings_by_organization: {
        Row: {
          currency: string;
          earned_minor: number | null;
          organization_id: string;
          payable_minor: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'ledger_entries_organization_id_fkey';
            columns: ['organization_id'];
            isOneToOne: false;
            referencedRelation: 'organizations';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Functions: {
      accept_agreement: {
        Args: {
          p_agreement: string;
          p_full_name: string;
          p_ip: string;
          p_job_title: string;
          p_terms_sha256: string;
          p_user_agent: string;
        };
        Returns: string;
      };
      accept_invite: { Args: { p_token: string }; Returns: string };
      accept_run_terms: { Args: { p_change: string }; Returns: undefined };
      acknowledge_correction_notice: {
        Args: { p_case: string; p_delivery: string; p_note: string };
        Returns: undefined;
      };
      acknowledge_design_warning: {
        Args: { p_detail: string; p_kind: string; p_reason: string; p_version: string };
        Returns: undefined;
      };
      acknowledge_guidelines: { Args: { p_version: string }; Returns: string };
      acknowledge_sop: { Args: { p_sop: string }; Returns: string };
      add_checklist_item: {
        Args: {
          p_assignment: string;
          p_due_date: string;
          p_instructions: string;
          p_requires_proof: boolean;
          p_run: string;
          p_sample: string;
          p_title: string;
        };
        Returns: string;
      };
      add_equipment_constraint: { Args: { p: Json; p_equipment: string }; Returns: string };
      add_expert_annotation: {
        Args: {
          p_alternatives?: string;
          p_confidence: Database['public']['Enums']['confidence_level'];
          p_evidence_ids: string[];
          p_level: Database['public']['Enums']['annotation_level'];
          p_limitations?: string;
          p_linked_run_ids?: string[];
          p_run: string;
          p_statement: string;
        };
        Returns: string;
      };
      add_qualification_item: {
        Args: { p_label: string; p_qualification: string; p_requirement: string };
        Returns: string;
      };
      allocate_run: { Args: { p_assignment: string; p_run: string }; Returns: undefined };
      answer_evidence_request: { Args: { p_evidence: string; p_request: string }; Returns: string };
      answer_supply_request: {
        Args: {
          p: Json;
          p_request: string;
          p_status: Database['public']['Enums']['supply_request_status'];
        };
        Returns: undefined;
      };
      approve_payment: {
        Args: { p_assignment: string; p_idempotency_key: string };
        Returns: string;
      };
      approve_protocol_version: {
        Args: { p_limitations?: string; p_scope: string; p_version: string };
        Returns: string;
      };
      assign_split: { Args: { p_assignments: Json; p_program: string }; Returns: number };
      assignment_checklist: {
        Args: { p_program: string };
        Returns: {
          agreement_signed: string;
          assignment_id: string;
          equipment_calibrated: string;
          guidelines_acknowledged: string;
          organization_code: string;
          payment_released: string;
          runs_verified: string;
        }[];
      };
      assignment_money: {
        Args: { p_assignment: string };
        Returns: {
          contract_value_minor: number;
          currency: string;
          rate_minor: number;
          run_code: string;
          run_id: string;
          terms_version: number;
        }[];
      };
      assignment_outstanding: { Args: { p_assignment: string }; Returns: number };
      attach_incident_evidence: {
        Args: { p_evidence: string; p_incident: string };
        Returns: undefined;
      };
      attach_run_equipment: {
        Args: {
          p_code: string;
          p_method: Database['public']['Enums']['scan_method'];
          p_run: string;
        };
        Returns: string;
      };
      balance_allocation: { Args: { p_version: string }; Returns: number };
      begin_archive: { Args: { p_copy: string }; Returns: boolean };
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
      close_assignment_early: {
        Args: { p_assignment: string; p_close_on: string; p_reason: string };
        Returns: Json;
      };
      close_audit: {
        Args: { p_audit: string; p_note: string; p_passed: boolean };
        Returns: undefined;
      };
      close_program: { Args: { p_program: string }; Returns: undefined };
      commit_run: { Args: { p_run: string }; Returns: string };
      company_document_status: {
        Args: { p_org: string };
        Returns: {
          days_left: number;
          document_id: string;
          status: string;
          superseded: boolean;
        }[];
      };
      complete_checklist_item: { Args: { p_item: string; p_note: string }; Returns: undefined };
      complete_job: { Args: { p_job: string; p_worker: string }; Returns: boolean };
      confirm_calibration_certificate: { Args: { p_calibration: string }; Returns: string };
      confirm_checklist_proof: { Args: { p_item: string }; Returns: string };
      confirm_company_document: { Args: { p_document: string }; Returns: string };
      confirm_equipment_document: { Args: { p_document: string }; Returns: string };
      confirm_evidence: { Args: { p_evidence: string }; Returns: string };
      confirm_guideline_file: { Args: { p_file: string }; Returns: string };
      confirm_instrument_file: { Args: { p_file: string }; Returns: string };
      confirm_payment: {
        Args: { p_amount_received_minor: number; p_payment: string };
        Returns: undefined;
      };
      confirm_payment_document: { Args: { p_document: string }; Returns: string };
      confirm_receipt_file: { Args: { p_file: string }; Returns: string };
      confirm_sop: { Args: { p_sop: string }; Returns: string };
      correct_batch_charge: {
        Args: { p_charge: string; p_entry: Json; p_reason: string };
        Returns: string;
      };
      correct_measurement: {
        Args: { p_entry: Json; p_measurement: string; p_reason: string };
        Returns: string;
      };
      create_assignment: {
        Args: {
          p_contract_value_minor: number;
          p_org: string;
          p_program: string;
          p_version: string;
        };
        Returns: string;
      };
      create_dataset_release: {
        Args: { p: Json; p_generator_version: string; p_program: string };
        Returns: string;
      };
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
      create_program: {
        Args: {
          p_name: string;
          p_template?: string;
          p_type: Database['public']['Enums']['program_type'];
        };
        Returns: string;
      };
      create_protocol_version: { Args: { p_program: string }; Returns: string };
      create_release: {
        Args: {
          p_generator_version: string;
          p_include_partial: boolean;
          p_program: string;
          p_version: string;
        };
        Returns: string;
      };
      create_release_download_link: {
        Args: { p_days: number; p_recipient: string; p_release: string; p_token_sha256: string };
        Returns: string;
      };
      decide_correction_case: {
        Args: {
          p_case: string;
          p_decision: Database['public']['Enums']['correction_decision'];
          p_note: string;
        };
        Returns: number;
      };
      decide_dispute: {
        Args: { p_dispute: string; p_note: string; p_uphold: boolean };
        Returns: undefined;
      };
      decide_escalation: {
        Args: { p_approve: boolean; p_escalation: string; p_note: string };
        Returns: undefined;
      };
      decide_qualification_item: {
        Args: {
          p_item: string;
          p_note: string;
          p_status: Database['public']['Enums']['qualification_item_status'];
        };
        Returns: undefined;
      };
      decline_agreement: { Args: { p_agreement: string; p_reason: string }; Returns: undefined };
      design_warnings: {
        Args: { p_version: string };
        Returns: {
          acknowledged: boolean;
          detail: string;
          kind: string;
          reason: string;
        }[];
      };
      dispute_payment: { Args: { p_payment: string; p_reason: string }; Returns: undefined };
      drive_copy_context: { Args: { p_copy: string }; Returns: Json };
      due_reminders: {
        Args: { p_min_local_hour?: number };
        Returns: {
          due_count: number;
          email: string;
          local_day: string;
          overdue_count: number;
          user_id: string;
        }[];
      };
      end_sample: {
        Args: {
          p_reason: string;
          p_sample: string;
          p_status: Database['public']['Enums']['sample_status'];
        };
        Returns: number;
      };
      enqueue_archive_jobs: { Args: { p_limit?: number }; Returns: number };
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
      expert_approve_escalation: {
        Args: { p_escalation: string; p_note: string };
        Returns: undefined;
      };
      expert_verify_run: {
        Args: {
          p_decision: Database['public']['Enums']['review_decision'];
          p_note?: string;
          p_outcome: Database['public']['Enums']['run_outcome'];
          p_revision: number;
          p_run: string;
        };
        Returns: string;
      };
      extend_observation: {
        Args: { p_days: number; p_note: string; p_observation: string };
        Returns: undefined;
      };
      fail_job: {
        Args: { p_error: string; p_job: string; p_worker: string };
        Returns: Database['public']['Enums']['job_status'];
      };
      generate_agreement: {
        Args: { p: Json; p_org: string; p_program: string; p_template: string };
        Returns: string;
      };
      generate_design: {
        Args: { p_include_control: boolean; p_replicates: number; p_version: string };
        Returns: number;
      };
      generate_qualification: { Args: { p_org: string; p_program: string }; Returns: string };
      instrument_parse_context: { Args: { p_file: string }; Returns: Json };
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
      lock_model_prediction: { Args: { p_prediction: string }; Returns: string };
      lock_split: { Args: { p_program: string }; Returns: string };
      log_production: {
        Args: {
          p_charges?: Json;
          p_produced_at: string;
          p_request_id: string;
          p_run: string;
          p_values: Json;
        };
        Returns: string;
      };
      manufacturer_performance: { Args: { p_org: string }; Returns: Json };
      mark_checklist_item_not_applicable: {
        Args: { p_item: string; p_reason: string };
        Returns: undefined;
      };
      mark_deviation_protocol_breaking: {
        Args: { p_deviation: string; p_reason: string };
        Returns: undefined;
      };
      mark_inbox_read: { Args: { p_items?: string[] }; Returns: number };
      mark_notice_read: { Args: { p_notice: string }; Returns: undefined };
      mark_supply_delivered: { Args: { p_receipt: string; p_request: string }; Returns: undefined };
      my_program_managers: {
        Args: Record<PropertyKey, never>;
        Returns: {
          assignment_id: string;
          manager_email: string;
          manager_name: string;
          program_code: string;
          program_name: string;
        }[];
      };
      notice_to_email: { Args: { p_notice: string }; Returns: Json };
      notification_to_post: { Args: { p_notification: string }; Returns: Json };
      open_audit: {
        Args: {
          p_kind: Database['public']['Enums']['audit_kind'];
          p_reason: string;
          p_run: string;
        };
        Returns: string;
      };
      open_dispute: { Args: { p_reason: string; p_run: string }; Returns: string };
      payment_overview: {
        Args: { p_assignment?: string };
        Returns: {
          assignment_id: string;
          currency: string;
          invoice_required: boolean;
          open_items: number;
          organization_code: string;
          organization_id: string;
          outstanding_minor: number;
          paid_minor: number;
          payable_minor: number;
          program_code: string;
          program_id: string;
        }[];
      };
      program_storage_summary: { Args: { p_program: string }; Returns: Json };
      propose_outcome: {
        Args: { p_outcome: Database['public']['Enums']['run_outcome']; p_run: string };
        Returns: undefined;
      };
      propose_run_terms: { Args: { p_agreement: string; p_run: string }; Returns: string };
      publish_protocol_version: { Args: { p_version: string }; Returns: string };
      publish_release: { Args: { p_release: string }; Returns: string };
      queue_daily_digest: { Args: Record<PropertyKey, never>; Returns: number };
      reassign_run: { Args: { p_run: string; p_user: string }; Returns: undefined };
      receive_shipment: { Args: { p_received_on: string; p_shipment: string }; Returns: undefined };
      record_ai_review: {
        Args: {
          p_detail: string;
          p_evidence: string;
          p_model: string;
          p_model_version: string;
          p_prompt_version: string;
          p_result: Json;
          p_status: Database['public']['Enums']['ai_review_status'];
        };
        Returns: string;
      };
      record_archive: {
        Args: { p_copy: string; p_deleted: boolean; p_detail: string };
        Returns: undefined;
      };
      record_calibration: {
        Args: {
          p_calibrated_on: string;
          p_certificate: string;
          p_equipment: string;
          p_valid_until: string;
        };
        Returns: string;
      };
      record_custody: {
        Args: {
          p_kind: Database['public']['Enums']['custody_kind'];
          p_location?: string;
          p_note: string;
          p_sample: string;
        };
        Returns: string;
      };
      record_deduction: {
        Args: { p_amount_minor: number; p_reason: string; p_run: string };
        Returns: string;
      };
      record_device_check: { Args: { p: Json; p_org: string }; Returns: string };
      record_device_test: { Args: { p: Json; p_org: string }; Returns: string };
      record_drive_copy: {
        Args: {
          p_copy: string;
          p_drive_file_id: string;
          p_error: string;
          p_sha256: string;
          p_size: number;
          p_status: Database['public']['Enums']['drive_copy_status'];
        };
        Returns: Database['public']['Enums']['drive_copy_status'];
      };
      record_drive_folder: {
        Args: { p_folder: string; p_ref: string; p_scope: string };
        Returns: string;
      };
      record_equipment_check: {
        Args: { p_items: Json; p_note?: string; p_run: string };
        Returns: string;
      };
      record_evidence_location: {
        Args: { p_accuracy_m: number; p_evidence: string; p_latitude: number; p_longitude: number };
        Returns: undefined;
      };
      record_evidence_phash: { Args: { p_evidence: string; p_phash: string }; Returns: number };
      record_evidence_processing: {
        Args: { p_derivatives: Json; p_evidence: string; p_server_quality: Json; p_sha256: string };
        Returns: undefined;
      };
      record_instrument_parse: {
        Args: { p_file: string; p_result: Json; p_sha256: string };
        Returns: number;
      };
      record_job_effect: { Args: { p_effect: string; p_job: string }; Returns: boolean };
      record_label_print: { Args: { p_reason?: string; p_run: string }; Returns: boolean };
      record_maintenance: { Args: { p: Json; p_equipment: string }; Returns: string };
      record_material_receipt: { Args: { p: Json; p_org: string }; Returns: string };
      record_notification: {
        Args: {
          p_notification: string;
          p_slack_channel?: string;
          p_slack_ts?: string;
          p_status: Database['public']['Enums']['notification_status'];
        };
        Returns: undefined;
      };
      record_release_build: {
        Args: {
          p_manifest: Json;
          p_manifest_sha256: string;
          p_release: string;
          p_storage_prefix: string;
        };
        Returns: undefined;
      };
      record_release_build_v2: {
        Args: {
          p_checks: Json;
          p_manifest: Json;
          p_manifest_sha256: string;
          p_release: string;
          p_source_path: string;
          p_source_sha256: string;
          p_storage_prefix: string;
        };
        Returns: undefined;
      };
      record_release_download: { Args: { p_file: string; p_link: string }; Returns: undefined };
      record_release_rebuild: {
        Args: { p_manifest_sha256: string; p_release: string };
        Returns: boolean;
      };
      record_reminder: {
        Args: {
          p_detail: string;
          p_due: number;
          p_local_day: string;
          p_overdue: number;
          p_status: Database['public']['Enums']['reminder_status'];
          p_user: string;
        };
        Returns: undefined;
      };
      record_restore_test: {
        Args: { p_copy: string; p_error: string; p_sha256: string };
        Returns: Database['public']['Enums']['restore_status'];
      };
      record_run_step: {
        Args: {
          p_device_now: string;
          p_ended_at: string;
          p_evidence?: string[];
          p_note?: string;
          p_request_id: string;
          p_run: string;
          p_started_at: string;
          p_step: string;
          p_values: Json;
        };
        Returns: string;
      };
      record_shipment: { Args: { p: Json; p_org: string; p_samples: string[] }; Returns: string };
      record_unscheduled_observation: {
        Args: {
          p_note?: string;
          p_request_id: string;
          p_sample: string;
          p_scan_method: Database['public']['Enums']['scan_method'];
          p_values: Json;
        };
        Returns: string;
      };
      redact_release_field: {
        Args: {
          p_action: string;
          p_key: string;
          p_reason: string;
          p_release: string;
          p_target: string;
        };
        Returns: undefined;
      };
      refresh_qualification: {
        Args: { p_qualification: string };
        Returns: Database['public']['Enums']['qualification_status'];
      };
      register_calibration_certificate: {
        Args: {
          p_byte_size: number;
          p_calibration: string;
          p_file_name: string;
          p_mime_type: string;
          p_sha256: string;
        };
        Returns: string;
      };
      register_checklist_proof: {
        Args: {
          p_byte_size: number;
          p_file_name: string;
          p_item: string;
          p_mime_type: string;
          p_sha256: string;
        };
        Returns: string;
      };
      register_company_document: {
        Args: {
          p: Json;
          p_byte_size: number;
          p_file_name: string;
          p_mime_type: string;
          p_org: string;
          p_sha256: string;
        };
        Returns: Json;
      };
      register_equipment_document: {
        Args: {
          p_byte_size: number;
          p_equipment: string;
          p_file_name: string;
          p_kind: Database['public']['Enums']['equipment_document_kind'];
          p_mime_type: string;
          p_performed_on: string;
          p_sha256: string;
          p_title: string;
        };
        Returns: Json;
      };
      register_evidence: {
        Args: {
          p_byte_size: number;
          p_capture_method: Database['public']['Enums']['capture_method'];
          p_capture_session: string;
          p_client_captured_at: string;
          p_device: string;
          p_height: number;
          p_kind: Database['public']['Enums']['evidence_kind'];
          p_mime_type: string;
          p_observation: string;
          p_override_reason: string;
          p_quality: Json;
          p_request_id: string;
          p_run: string;
          p_sample: string;
          p_sha256: string;
          p_width: number;
        };
        Returns: {
          evidence_id: string;
          storage_path: string;
        }[];
      };
      register_guideline_file: {
        Args: {
          p_byte_size: number;
          p_caption: string;
          p_file_name: string;
          p_kind: Database['public']['Enums']['guideline_file_kind'];
          p_mime_type: string;
          p_sha256: string;
          p_version: string;
        };
        Returns: Json;
      };
      register_instrument_file: {
        Args: {
          p_byte_size: number;
          p_equipment: string;
          p_file_name: string;
          p_mime_type: string;
          p_request_id: string;
          p_run: string;
          p_sha256: string;
        };
        Returns: {
          id: string;
          storage_path: string;
        }[];
      };
      register_payment_document: {
        Args: {
          p_assignment: string;
          p_byte_size: number;
          p_file_name: string;
          p_kind: Database['public']['Enums']['payment_document_kind'];
          p_mime_type: string;
          p_payment: string;
          p_sha256: string;
        };
        Returns: {
          id: string;
          storage_path: string;
        }[];
      };
      register_receipt_file: {
        Args: {
          p_byte_size: number;
          p_file_name: string;
          p_kind: Database['public']['Enums']['receipt_file_kind'];
          p_mime_type: string;
          p_receipt: string;
          p_sha256: string;
        };
        Returns: Json;
      };
      register_sop: {
        Args: {
          p_byte_size: number;
          p_code: string;
          p_effective_on: string;
          p_file_name: string;
          p_sha256: string;
          p_summary: string;
          p_title: string;
        };
        Returns: Json;
      };
      release_identifiers: { Args: { p_release: string }; Returns: string[] };
      release_payment: {
        Args: {
          p_bank_reference: string;
          p_payment: string;
          p_proof: string;
          p_split_transfer?: boolean;
        };
        Returns: string;
      };
      release_redactable: {
        Args: { p_release: string };
        Returns: {
          key: string;
          name: string;
          target: string;
        }[];
      };
      release_to_tenkara: { Args: { p_hold: string; p_note?: string }; Returns: undefined };
      remove_equipment_constraint: { Args: { p_constraint: string }; Returns: undefined };
      remove_guideline_file: { Args: { p_file: string }; Returns: undefined };
      report_incident: {
        Args: {
          p_actions: string;
          p_request_id: string;
          p_run: string;
          p_safety_stop: boolean;
          p_what: string;
        };
        Returns: string;
      };
      report_unsent_work: {
        Args: { p_count: number; p_device_id: string; p_device_label: string; p_oldest: string };
        Returns: undefined;
      };
      request_escalation: { Args: { p_item: string; p_reason: string }; Returns: string };
      request_evidence: { Args: { p_hours?: number; p_sample: string }; Returns: string };
      request_field: {
        Args: { p_field_name: string; p_org: string; p_program: string; p_reason: string };
        Returns: string;
      };
      request_random_evidence: {
        Args: { p_count: number; p_hours?: number; p_program: string };
        Returns: number;
      };
      request_release_rebuild: { Args: { p_release: string }; Returns: undefined };
      request_supplies: { Args: { p: Json; p_org: string }; Returns: string };
      requeue_drive_copies: { Args: { p_limit?: number }; Returns: number };
      resend_invite: { Args: { p_invite: string }; Returns: string };
      resend_to_supervisor: { Args: { p_hold: string }; Returns: undefined };
      resolve_non_conforming: {
        Args: { p_receipt: string; p_resolution: string };
        Returns: undefined;
      };
      resolve_reconciliation: {
        Args: {
          p_item: string;
          p_note: string;
          p_status: Database['public']['Enums']['reconciliation_status'];
        };
        Returns: undefined;
      };
      resolve_release_download: {
        Args: { p_token_sha256: string };
        Returns: {
          expires_at: string;
          link_id: string;
          manifest: Json;
          program_code: string;
          recipient: string;
          release_id: string;
          storage_prefix: string;
          version: string;
        }[];
      };
      respond_field_request: {
        Args: { p_accept: boolean; p_request: string; p_response: string };
        Returns: undefined;
      };
      retry_dead_job: { Args: { p_job: string }; Returns: boolean };
      return_to_operator: { Args: { p_hold: string; p_note: string }; Returns: undefined };
      reverse_payment: { Args: { p_payment: string; p_reason: string }; Returns: undefined };
      review_production: {
        Args: { p_note?: string; p_revision: number; p_run: string };
        Returns: string;
      };
      review_run: {
        Args: {
          p_decision: Database['public']['Enums']['review_decision'];
          p_fields?: Json;
          p_note?: string;
          p_outcome: Database['public']['Enums']['run_outcome'];
          p_revision: number;
          p_run: string;
        };
        Returns: string;
      };
      revoke_invite: { Args: { p_invite: string }; Returns: undefined };
      revoke_release_download_link: { Args: { p_link: string }; Returns: undefined };
      run_equipment_warnings: {
        Args: { p_run: string };
        Returns: {
          equipment_id: string;
          equipment_name: string;
          max_value: number;
          min_value: number;
          parameter: string;
          target: number;
          unit: string;
        }[];
      };
      run_location_wanted: { Args: { p_run: string }; Returns: boolean };
      run_rate: {
        Args: { p_run: string };
        Returns: {
          currency: string;
          rate_minor: number;
          terms_version: number;
        }[];
      };
      save_agreement_template: { Args: { p_body: string; p_name: string }; Returns: string };
      save_approved_equipment: { Args: { p: Json; p_id: string }; Returns: string };
      save_capabilities: { Args: { p: Json; p_org: string }; Returns: string };
      save_equipment: { Args: { p: Json; p_id: string; p_org: string }; Returns: string };
      save_expert_profile: { Args: { p: Json; p_user: string }; Returns: undefined };
      save_instrument_mapping: {
        Args: { p_columns: Json; p_equipment: string; p_program: string; p_time_column: string };
        Returns: string;
      };
      save_program_template: { Args: { p_name: string; p_version: string }; Returns: string };
      scan_sample: {
        Args: {
          p_code: string;
          p_expected_sample?: string;
          p_method: Database['public']['Enums']['scan_method'];
        };
        Returns: {
          open_observation_id: string;
          run_id: string;
          sample_code: string;
          sample_id: string;
        }[];
      };
      second_approve_payment: { Args: { p_payment: string }; Returns: undefined };
      set_condition_formula: {
        Args: { p_condition: string; p_ingredient_key: string; p_quantity: number };
        Returns: undefined;
      };
      set_earnings_visibility: { Args: { p_org: string; p_visible: boolean }; Returns: undefined };
      set_equipment_check_required: {
        Args: { p_on: boolean; p_program: string };
        Returns: undefined;
      };
      set_equipment_register: {
        Args: {
          p_approved: string;
          p_equipment: string;
          p_owner: Database['public']['Enums']['equipment_owner'];
        };
        Returns: undefined;
      };
      set_instrument_clock_offset: {
        Args: { p_file: string; p_seconds: number };
        Returns: undefined;
      };
      set_location_consent: {
        Args: { p_assignment: string; p_consent: boolean };
        Returns: undefined;
      };
      set_location_requirement: {
        Args: { p_program: string; p_required: boolean };
        Returns: undefined;
      };
      set_program_manager: { Args: { p_assignment: string; p_user: string }; Returns: undefined };
      set_required_data_uses: { Args: { p_program: string; p_uses: string[] }; Returns: undefined };
      set_retained_sample_rate: {
        Args: { p_every: number; p_program: string };
        Returns: undefined;
      };
      set_retention_policy: {
        Args: { p_archive_after_days: number; p_program: string };
        Returns: undefined;
      };
      set_second_approval_threshold: {
        Args: { p_currency: string; p_threshold_minor: number };
        Returns: undefined;
      };
      set_split_policy: {
        Args: {
          p_level: Database['public']['Enums']['split_level'];
          p_program: string;
          p_rationale: string;
        };
        Returns: undefined;
      };
      set_supervisor_review: { Args: { p_on: boolean; p_program: string }; Returns: undefined };
      shipping_receiving_log: {
        Args: { p_month: string; p_org: string };
        Returns: {
          carrier: string;
          condition: string;
          counterpart: string;
          direction: string;
          happened_on: string;
          lot_or_samples: string;
          quantity: string;
          tracking: string;
          what: string;
        }[];
      };
      sign_off_safety: { Args: { p_item: string; p_note: string }; Returns: string };
      sign_release: {
        Args: {
          p_kind: Database['public']['Enums']['signoff_kind'];
          p_note: string;
          p_release: string;
        };
        Returns: undefined;
      };
      simulate_days_passing: { Args: { p_days: number; p_run: string }; Returns: undefined };
      sla_breaches: {
        Args: { p_assignment: string };
        Returns: {
          amount_minor: number;
          breach: string;
          currency: string;
          detail: number;
          rate_pct: number;
          run_code: string;
          run_deducted_minor: number;
          run_id: string;
          run_suggested_minor: number;
        }[];
      };
      split_conflicts: {
        Args: { p_program: string };
        Returns: {
          group_key: string;
          samples: number;
        }[];
      };
      step_sensor_summary: {
        Args: { p_run: string };
        Returns: {
          max_value: number;
          mean_value: number;
          min_value: number;
          reading_count: number;
          seconds_from_end: number;
          step_number: number;
          step_title: string;
          unit: string;
          value_at_end: number;
          variable_key: string;
          variable_name: string;
        }[];
      };
      sub_sample: {
        Args: { p_count: number; p_note: string; p_sample: string };
        Returns: string[];
      };
      submit_observation: {
        Args: {
          p_note?: string;
          p_observation: string;
          p_request_id: string;
          p_scan_method: Database['public']['Enums']['scan_method'];
          p_values: Json;
        };
        Returns: string;
      };
      sweep_calibrations: { Args: Record<PropertyKey, never>; Returns: number };
      sweep_evidence_requests: { Args: Record<PropertyKey, never>; Returns: number };
      sweep_observation_schedule: { Args: Record<PropertyKey, never>; Returns: number };
      unread_inbox_count: { Args: Record<PropertyKey, never>; Returns: number };
      void_payment_document: { Args: { p_document: string; p_reason: string }; Returns: undefined };
      withdraw_agreement: { Args: { p_agreement: string }; Returns: undefined };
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
      ai_review_status: 'completed' | 'unavailable';
      annotation_level:
        'observed_fact' | 'interpretation' | 'hypothesis' | 'supported_causal_conclusion';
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
      audit_kind: 'video_call' | 'site_visit' | 'retained_sample' | 'document_check';
      audit_status: 'open' | 'passed' | 'failed';
      capture_method: 'in_app' | 'file_picker';
      checklist_item_status: 'open' | 'done' | 'not_applicable';
      company_document_kind: 'registration' | 'permit' | 'certificate' | 'insurance' | 'other';
      confidence_level: 'low' | 'medium' | 'high';
      correction_decision: 'supersede' | 'withdraw' | 'recall';
      custody_kind:
        | 'created'
        | 'labelled'
        | 'scanned'
        | 'moved'
        | 'label_reprinted'
        | 'consumed'
        | 'disposed'
        | 'sub_sampled'
        | 'shipped'
        | 'received'
        | 'destroyed'
        | 'lost'
        | 'transferred';
      data_quality:
        'draft' | 'pending_review' | 'needs_correction' | 'verified' | 'incomplete' | 'invalid';
      dispute_status: 'open' | 'upheld' | 'rejected';
      drive_copy_status: 'pending' | 'copied' | 'failed' | 'not_configured';
      equipment_document_kind: 'manual' | 'iq' | 'oq' | 'pq' | 'other';
      equipment_owner: 'partner' | 'tenkara';
      escalation_status: 'pending' | 'approved' | 'rejected';
      evidence_kind: 'photo' | 'video';
      evidence_request_status: 'requested' | 'answered' | 'expired';
      evidence_status: 'pending_upload' | 'received';
      expert_status: 'not_required' | 'pending' | 'verified';
      field_request_status: 'open' | 'accepted' | 'declined';
      guideline_file_kind: 'attachment' | 'good_example' | 'bad_example';
      guideline_kind: 'procedure' | 'safety' | 'photography' | 'labelling' | 'storage' | 'problems';
      instrument_file_status: 'pending_upload' | 'received' | 'needs_mapping' | 'parsed' | 'failed';
      job_status: 'queued' | 'running' | 'succeeded' | 'failed' | 'dead';
      ledger_kind:
        | 'earned'
        | 'payable'
        | 'approved'
        | 'released'
        | 'confirmed'
        | 'void'
        | 'reversal'
        | 'variance';
      maintenance_kind: 'preventive' | 'repair' | 'inspection' | 'cleaning';
      material_condition: 'conforming' | 'non_conforming';
      material_source: 'tenkara' | 'supplier';
      membership_status: 'active' | 'disabled';
      notification_channel: 'review' | 'payments' | 'demo';
      notification_status: 'pending' | 'sent' | 'not_configured';
      observation_kind: 'scheduled' | 'unscheduled';
      observation_status:
        'scheduled' | 'submitted' | 'needs_correction' | 'verified' | 'missed' | 'not_applicable';
      organization_kind: 'datafield' | 'manufacturer' | 'expert_partner';
      payment_document_kind: 'invoice' | 'proof_of_transfer';
      payment_status:
        'awaiting_second_approval' | 'approved' | 'released' | 'confirmed' | 'disputed';
      payment_terms: 'at_completion' | 'per_verified_run' | 'milestones';
      program_status: 'designing' | 'active' | 'closed';
      program_type: 'draft' | 'synthetic' | 'internal_test' | 'real';
      protocol_status: 'draft' | 'published';
      qualification_item_kind: 'hard_blocker' | 'conditional';
      qualification_item_status: 'open' | 'passed' | 'escalated' | 'failed';
      qualification_status: 'in_progress' | 'passed' | 'failed';
      receipt_file_kind: 'coa' | 'packing_slip' | 'photo' | 'other';
      reconciliation_kind: 'overpaid' | 'variance';
      reconciliation_status: 'open' | 'offset' | 'repayment_requested' | 'resolved';
      record_stage: 'setup' | 'production' | 'observation';
      release_kind: 'synthetic_demo' | 'commercial';
      release_status:
        'draft' | 'building' | 'built' | 'released' | 'superseded' | 'withdrawn' | 'recalled';
      reminder_status: 'sent' | 'not_sent';
      restore_status: 'untested' | 'passed' | 'failed';
      review_decision: 'verified' | 'needs_correction' | 'invalid';
      review_stage: 'data' | 'expert' | 'production';
      run_outcome:
        'successful' | 'partially_successful' | 'failed' | 'aborted_for_safety' | 'inconclusive';
      run_stage: 'planned' | 'committed' | 'produced';
      run_terms_change_status: 'proposed' | 'accepted' | 'withdrawn';
      sample_status:
        'awaiting_label' | 'active' | 'consumed' | 'destroyed' | 'lost' | 'transferred';
      scan_method: 'camera' | 'typed';
      signal_quality: 'good' | 'weak' | 'none';
      signoff_kind: 'scientific' | 'data_rights';
      split_level: 'sample' | 'run' | 'condition' | 'manufacturer' | 'program';
      split_side: 'training' | 'held_out';
      supervisor_hold_status: 'with_supervisor' | 'returned' | 'released';
      supply_request_status: 'requested' | 'approved' | 'declined' | 'shipped' | 'delivered';
      variable_role: 'independent' | 'controlled' | 'dependent' | 'observed' | 'judgment';
      variable_type:
        | 'number'
        | 'integer'
        | 'boolean'
        | 'single_choice'
        | 'text'
        | 'photo'
        | 'multiple_choice'
        | 'datetime'
        | 'table'
        | 'video'
        | 'instrument_file';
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
      ai_review_status: ['completed', 'unavailable'],
      annotation_level: [
        'observed_fact',
        'interpretation',
        'hypothesis',
        'supported_causal_conclusion',
      ],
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
      audit_kind: ['video_call', 'site_visit', 'retained_sample', 'document_check'],
      audit_status: ['open', 'passed', 'failed'],
      capture_method: ['in_app', 'file_picker'],
      checklist_item_status: ['open', 'done', 'not_applicable'],
      company_document_kind: ['registration', 'permit', 'certificate', 'insurance', 'other'],
      confidence_level: ['low', 'medium', 'high'],
      correction_decision: ['supersede', 'withdraw', 'recall'],
      custody_kind: [
        'created',
        'labelled',
        'scanned',
        'moved',
        'label_reprinted',
        'consumed',
        'disposed',
        'sub_sampled',
        'shipped',
        'received',
        'destroyed',
        'lost',
        'transferred',
      ],
      data_quality: [
        'draft',
        'pending_review',
        'needs_correction',
        'verified',
        'incomplete',
        'invalid',
      ],
      dispute_status: ['open', 'upheld', 'rejected'],
      drive_copy_status: ['pending', 'copied', 'failed', 'not_configured'],
      equipment_document_kind: ['manual', 'iq', 'oq', 'pq', 'other'],
      equipment_owner: ['partner', 'tenkara'],
      escalation_status: ['pending', 'approved', 'rejected'],
      evidence_kind: ['photo', 'video'],
      evidence_request_status: ['requested', 'answered', 'expired'],
      evidence_status: ['pending_upload', 'received'],
      expert_status: ['not_required', 'pending', 'verified'],
      field_request_status: ['open', 'accepted', 'declined'],
      guideline_file_kind: ['attachment', 'good_example', 'bad_example'],
      guideline_kind: ['procedure', 'safety', 'photography', 'labelling', 'storage', 'problems'],
      instrument_file_status: ['pending_upload', 'received', 'needs_mapping', 'parsed', 'failed'],
      job_status: ['queued', 'running', 'succeeded', 'failed', 'dead'],
      ledger_kind: [
        'earned',
        'payable',
        'approved',
        'released',
        'confirmed',
        'void',
        'reversal',
        'variance',
      ],
      maintenance_kind: ['preventive', 'repair', 'inspection', 'cleaning'],
      material_condition: ['conforming', 'non_conforming'],
      material_source: ['tenkara', 'supplier'],
      membership_status: ['active', 'disabled'],
      notification_channel: ['review', 'payments', 'demo'],
      notification_status: ['pending', 'sent', 'not_configured'],
      observation_kind: ['scheduled', 'unscheduled'],
      observation_status: [
        'scheduled',
        'submitted',
        'needs_correction',
        'verified',
        'missed',
        'not_applicable',
      ],
      organization_kind: ['datafield', 'manufacturer', 'expert_partner'],
      payment_document_kind: ['invoice', 'proof_of_transfer'],
      payment_status: ['awaiting_second_approval', 'approved', 'released', 'confirmed', 'disputed'],
      payment_terms: ['at_completion', 'per_verified_run', 'milestones'],
      program_status: ['designing', 'active', 'closed'],
      program_type: ['draft', 'synthetic', 'internal_test', 'real'],
      protocol_status: ['draft', 'published'],
      qualification_item_kind: ['hard_blocker', 'conditional'],
      qualification_item_status: ['open', 'passed', 'escalated', 'failed'],
      qualification_status: ['in_progress', 'passed', 'failed'],
      receipt_file_kind: ['coa', 'packing_slip', 'photo', 'other'],
      reconciliation_kind: ['overpaid', 'variance'],
      reconciliation_status: ['open', 'offset', 'repayment_requested', 'resolved'],
      record_stage: ['setup', 'production', 'observation'],
      release_kind: ['synthetic_demo', 'commercial'],
      release_status: [
        'draft',
        'building',
        'built',
        'released',
        'superseded',
        'withdrawn',
        'recalled',
      ],
      reminder_status: ['sent', 'not_sent'],
      restore_status: ['untested', 'passed', 'failed'],
      review_decision: ['verified', 'needs_correction', 'invalid'],
      review_stage: ['data', 'expert', 'production'],
      run_outcome: [
        'successful',
        'partially_successful',
        'failed',
        'aborted_for_safety',
        'inconclusive',
      ],
      run_stage: ['planned', 'committed', 'produced'],
      run_terms_change_status: ['proposed', 'accepted', 'withdrawn'],
      sample_status: ['awaiting_label', 'active', 'consumed', 'destroyed', 'lost', 'transferred'],
      scan_method: ['camera', 'typed'],
      signal_quality: ['good', 'weak', 'none'],
      signoff_kind: ['scientific', 'data_rights'],
      split_level: ['sample', 'run', 'condition', 'manufacturer', 'program'],
      split_side: ['training', 'held_out'],
      supervisor_hold_status: ['with_supervisor', 'returned', 'released'],
      supply_request_status: ['requested', 'approved', 'declined', 'shipped', 'delivered'],
      variable_role: ['independent', 'controlled', 'dependent', 'observed', 'judgment'],
      variable_type: [
        'number',
        'integer',
        'boolean',
        'single_choice',
        'text',
        'photo',
        'multiple_choice',
        'datetime',
        'table',
        'video',
        'instrument_file',
      ],
    },
  },
} as const;
