CREATE TYPE "public"."assessment_status" AS ENUM('DRAFT', 'IN_PROGRESS', 'COMPLETED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."assessment_type" AS ENUM('PENTEST', 'THREAT_MODEL', 'SECURE_CODE_REVIEW', 'COMPLIANCE', 'CUSTOM');--> statement-breakpoint
CREATE TYPE "public"."audit_action" AS ENUM('CREATE', 'UPDATE', 'DELETE', 'RESTORE', 'EXPORT');--> statement-breakpoint
CREATE TYPE "public"."finding_status" AS ENUM('DRAFT', 'CONFIRMED', 'REMEDIATED', 'ACCEPTED_RISK', 'FALSE_POSITIVE');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('DRAFT', 'FINAL');--> statement-breakpoint
CREATE TYPE "public"."retest_outcome" AS ENUM('NOT_RETESTED', 'FIXED', 'PARTIALLY_FIXED', 'NOT_FIXED');--> statement-breakpoint
CREATE TYPE "public"."severity" AS ENUM('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL');--> statement-breakpoint
CREATE TABLE "assessment_scope_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"asset" text NOT NULL,
	"kind" text,
	"in_scope" boolean DEFAULT true NOT NULL,
	"notes" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"client_or_project_name" text NOT NULL,
	"type" "assessment_type" NOT NULL,
	"status" "assessment_status" DEFAULT 'DRAFT' NOT NULL,
	"lead_assessor" text NOT NULL,
	"start_date" date,
	"end_date" date,
	"methodology_summary" text,
	"scope_summary" text,
	"finding_ref_prefix" varchar(8) DEFAULT 'F' NOT NULL,
	"finding_ref_counter" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "finding_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"finding_id" uuid NOT NULL,
	"scope_item_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"ref" varchar(24) NOT NULL,
	"type" "assessment_type" NOT NULL,
	"title" text NOT NULL,
	"severity" "severity" DEFAULT 'MEDIUM' NOT NULL,
	"severity_rank" smallint NOT NULL,
	"status" "finding_status" DEFAULT 'DRAFT' NOT NULL,
	"owner" text,
	"description" text DEFAULT '' NOT NULL,
	"impact" text DEFAULT '' NOT NULL,
	"remediation" text DEFAULT '' NOT NULL,
	"cwe_id" varchar(16),
	"cvss_vector" text,
	"cvss_score" numeric(3, 1),
	"cvss_version" varchar(8),
	"severity_overridden" boolean DEFAULT false NOT NULL,
	"severity_override_reason" text,
	"references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"discovered_at" timestamp with time zone,
	"remediated_at" timestamp with time zone,
	"retest_outcome" "retest_outcome" DEFAULT 'NOT_RETESTED' NOT NULL,
	"retest_at" timestamp with time zone,
	"retest_notes" text,
	"source_template_id" uuid,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('english',
        coalesce(title, '') || ' ' ||
        coalesce(description, '') || ' ' ||
        coalesce(impact, '') || ' ' ||
        coalesce(remediation, '') || ' ' ||
        coalesce(cwe_id, ''))) STORED
);
--> statement-breakpoint
CREATE TABLE "evidence_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"finding_id" uuid,
	"assessment_id" uuid,
	"original_file_name" text NOT NULL,
	"stored_path" text NOT NULL,
	"mime_type" text NOT NULL,
	"file_size" integer NOT NULL,
	"sha256" char(64) NOT NULL,
	"caption" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_retest_evidence" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_single_owner_chk" CHECK (("evidence_attachments"."finding_id" is not null)::int + ("evidence_attachments"."assessment_id" is not null)::int = 1)
);
--> statement-breakpoint
CREATE TABLE "vulnerability_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"assessment_type" "assessment_type" NOT NULL,
	"cwe_id" varchar(16),
	"default_severity" "severity" DEFAULT 'MEDIUM' NOT NULL,
	"default_cvss_vector" text,
	"description_template" text DEFAULT '' NOT NULL,
	"impact_template" text DEFAULT '' NOT NULL,
	"remediation_template" text DEFAULT '' NOT NULL,
	"default_references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"default_custom_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"usage_count" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('english',
        coalesce(title, '') || ' ' ||
        coalesce(description_template, '') || ' ' ||
        coalesce(remediation_template, '') || ' ' ||
        coalesce(cwe_id, ''))) STORED
);
--> statement-breakpoint
CREATE TABLE "report_findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"finding_id" uuid NOT NULL,
	"included" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"assessment_type" "assessment_type",
	"sections_config" jsonb NOT NULL,
	"header_footer_config" jsonb NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"report_template_id" uuid,
	"title" text NOT NULL,
	"version" varchar(16) DEFAULT '0.1' NOT NULL,
	"status" "report_status" DEFAULT 'DRAFT' NOT NULL,
	"executive_summary" text DEFAULT '' NOT NULL,
	"sections_config" jsonb NOT NULL,
	"header_footer_config" jsonb NOT NULL,
	"watermark" text,
	"distribution_note" text,
	"generated_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"action" "audit_action" NOT NULL,
	"field" text,
	"old_value" jsonb,
	"new_value" jsonb,
	"actor" text DEFAULT 'unknown' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assessment_scope_items" ADD CONSTRAINT "assessment_scope_items_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_assets" ADD CONSTRAINT "finding_assets_finding_id_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."findings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_assets" ADD CONSTRAINT "finding_assets_scope_item_id_assessment_scope_items_id_fk" FOREIGN KEY ("scope_item_id") REFERENCES "public"."assessment_scope_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_source_template_id_vulnerability_templates_id_fk" FOREIGN KEY ("source_template_id") REFERENCES "public"."vulnerability_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_attachments" ADD CONSTRAINT "evidence_attachments_finding_id_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."findings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_attachments" ADD CONSTRAINT "evidence_attachments_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_findings" ADD CONSTRAINT "report_findings_report_id_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_findings" ADD CONSTRAINT "report_findings_finding_id_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."findings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_report_template_id_report_templates_id_fk" FOREIGN KEY ("report_template_id") REFERENCES "public"."report_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scope_items_assessment_idx" ON "assessment_scope_items" USING btree ("assessment_id","sort_order");--> statement-breakpoint
CREATE INDEX "assessments_status_idx" ON "assessments" USING btree ("status") WHERE "assessments"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "assessments_type_idx" ON "assessments" USING btree ("type") WHERE "assessments"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "assessments_updated_idx" ON "assessments" USING btree ("updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "finding_assets_uq" ON "finding_assets" USING btree ("finding_id","scope_item_id");--> statement-breakpoint
CREATE INDEX "finding_assets_scope_idx" ON "finding_assets" USING btree ("scope_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "findings_assessment_ref_uq" ON "findings" USING btree ("assessment_id","ref");--> statement-breakpoint
CREATE INDEX "findings_assessment_severity_idx" ON "findings" USING btree ("assessment_id","severity_rank" DESC NULLS LAST) WHERE "findings"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "findings_assessment_status_idx" ON "findings" USING btree ("assessment_id","status") WHERE "findings"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "findings_assessment_sort_idx" ON "findings" USING btree ("assessment_id","sort_order") WHERE "findings"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "findings_type_idx" ON "findings" USING btree ("type");--> statement-breakpoint
CREATE INDEX "findings_cwe_idx" ON "findings" USING btree ("cwe_id");--> statement-breakpoint
CREATE INDEX "findings_template_idx" ON "findings" USING btree ("source_template_id");--> statement-breakpoint
CREATE INDEX "findings_search_idx" ON "findings" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "findings_severity_rank_idx" ON "findings" USING btree ("severity_rank" DESC NULLS LAST) WHERE "findings"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "evidence_finding_idx" ON "evidence_attachments" USING btree ("finding_id","sort_order");--> statement-breakpoint
CREATE INDEX "evidence_assessment_idx" ON "evidence_attachments" USING btree ("assessment_id","sort_order");--> statement-breakpoint
CREATE INDEX "evidence_sha256_idx" ON "evidence_attachments" USING btree ("sha256");--> statement-breakpoint
CREATE INDEX "kb_type_idx" ON "vulnerability_templates" USING btree ("assessment_type") WHERE "vulnerability_templates"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "kb_tags_idx" ON "vulnerability_templates" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "kb_search_idx" ON "vulnerability_templates" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "kb_usage_idx" ON "vulnerability_templates" USING btree ("usage_count" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "report_findings_uq" ON "report_findings" USING btree ("report_id","finding_id");--> statement-breakpoint
CREATE INDEX "report_findings_order_idx" ON "report_findings" USING btree ("report_id","sort_order");--> statement-breakpoint
CREATE INDEX "report_templates_type_idx" ON "report_templates" USING btree ("assessment_type");--> statement-breakpoint
CREATE INDEX "reports_assessment_idx" ON "reports" USING btree ("assessment_id") WHERE "reports"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "audit_entity_idx" ON "audit_log" USING btree ("entity_type","entity_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_created_idx" ON "audit_log" USING btree ("created_at" DESC NULLS LAST);