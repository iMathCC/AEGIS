CREATE TABLE `personal_records` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`ref_id` text NOT NULL,
	`data` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_operation_id` text,
	`updated_operation_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT "personal_records_kind" CHECK("personal_records"."kind" IN ('opportunity', 'reading_review', 'reading_goal')),
	CONSTRAINT "personal_records_status" CHECK("personal_records"."status" IN ('active', 'archived')),
	CONSTRAINT "personal_records_version_positive" CHECK("personal_records"."version" > 0),
	CONSTRAINT "personal_records_data_size" CHECK(length("personal_records"."data") <= 8000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_personal_records_kind_ref` ON `personal_records` (`kind`,`ref_id`);--> statement-breakpoint
CREATE INDEX `idx_personal_records_kind_status` ON `personal_records` (`kind`,`status`);