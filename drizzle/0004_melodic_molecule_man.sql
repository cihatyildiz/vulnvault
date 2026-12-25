CREATE TABLE "purge_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"title" text NOT NULL,
	"client_or_project_name" text NOT NULL,
	"retention_until" date,
	"reason" text NOT NULL,
	"actor" text NOT NULL,
	"finding_count" integer NOT NULL,
	"evidence_count" integer NOT NULL,
	"report_count" integer NOT NULL,
	"audit_entry_count" integer NOT NULL,
	"files_removed" integer DEFAULT 0 NOT NULL,
	"files_missing" integer DEFAULT 0 NOT NULL,
	"purged_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "retention_until" date;--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "retention_note" text;--> statement-breakpoint
CREATE INDEX "purge_log_purged_idx" ON "purge_log" USING btree ("purged_at" DESC NULLS LAST);