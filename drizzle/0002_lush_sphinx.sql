ALTER TABLE "assessment_activities" ALTER COLUMN "type" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "assessments" ALTER COLUMN "type" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "findings" ALTER COLUMN "type" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "vulnerability_templates" ALTER COLUMN "assessment_type" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "report_templates" ALTER COLUMN "assessment_type" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."assessment_type";--> statement-breakpoint
CREATE TYPE "public"."assessment_type" AS ENUM('EXTERNAL_WEB_APP', 'INTERNAL_WEB_APP', 'API_TEST', 'EXTERNAL_NETWORK', 'INTERNAL_NETWORK', 'MOBILE_APP', 'WIRELESS', 'SOCIAL_ENGINEERING', 'PHYSICAL', 'RED_TEAM', 'GRAYBOX_TEST', 'PENTEST', 'THREAT_MODEL', 'SECURE_CODE_REVIEW', 'CLOUD_REVIEW', 'COMPLIANCE', 'CUSTOM');--> statement-breakpoint
ALTER TABLE "assessment_activities" ALTER COLUMN "type" SET DATA TYPE "public"."assessment_type" USING "type"::"public"."assessment_type";--> statement-breakpoint
ALTER TABLE "assessments" ALTER COLUMN "type" SET DATA TYPE "public"."assessment_type" USING "type"::"public"."assessment_type";--> statement-breakpoint
ALTER TABLE "findings" ALTER COLUMN "type" SET DATA TYPE "public"."assessment_type" USING "type"::"public"."assessment_type";--> statement-breakpoint
ALTER TABLE "vulnerability_templates" ALTER COLUMN "assessment_type" SET DATA TYPE "public"."assessment_type" USING "assessment_type"::"public"."assessment_type";--> statement-breakpoint
ALTER TABLE "report_templates" ALTER COLUMN "assessment_type" SET DATA TYPE "public"."assessment_type" USING "assessment_type"::"public"."assessment_type";--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "client_contacts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "assessments_archived_idx" ON "assessments" USING btree ("archived_at" DESC NULLS LAST) WHERE "assessments"."deleted_at" is null;