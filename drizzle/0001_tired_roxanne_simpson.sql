ALTER TYPE "public"."assessment_type" ADD VALUE 'GRAYBOX_TEST' BEFORE 'THREAT_MODEL';--> statement-breakpoint
CREATE TABLE "assessment_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"type" "assessment_type" NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assessment_variables" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"name" varchar(60) NOT NULL,
	"value" text DEFAULT '' NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vulnerability_templates" ADD COLUMN "variables" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "vulnerability_templates" ADD COLUMN "created_from_finding_id" uuid;--> statement-breakpoint
ALTER TABLE "assessment_activities" ADD CONSTRAINT "assessment_activities_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_variables" ADD CONSTRAINT "assessment_variables_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_activities_uq" ON "assessment_activities" USING btree ("assessment_id","type");--> statement-breakpoint
CREATE INDEX "assessment_activities_assessment_idx" ON "assessment_activities" USING btree ("assessment_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_variables_uq" ON "assessment_variables" USING btree ("assessment_id","name");--> statement-breakpoint
-- Backfill (hand-written): projects created before scope was a set get their primary
-- type as their single selected activity, so no existing finding becomes out-of-scope.
INSERT INTO "assessment_activities" ("assessment_id", "type", "sort_order")
SELECT "id", "type", 0 FROM "assessments"
ON CONFLICT ("assessment_id", "type") DO NOTHING;