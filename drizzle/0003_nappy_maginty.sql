ALTER TYPE "public"."assessment_status" ADD VALUE 'REPORTING' BEFORE 'COMPLETED';--> statement-breakpoint
ALTER TYPE "public"."assessment_status" ADD VALUE 'DELIVERED' BEFORE 'COMPLETED';--> statement-breakpoint
ALTER TYPE "public"."assessment_status" ADD VALUE 'RETEST' BEFORE 'COMPLETED';