CREATE TABLE `habit_evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`habit_id` text NOT NULL,
	`local_date` text NOT NULL,
	`content` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`source_id` text DEFAULT 'src_manual' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_operation_id` text,
	`updated_operation_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "habit_evidence_date" CHECK(length("habit_evidence"."local_date") = 10),
	CONSTRAINT "habit_evidence_content" CHECK(length("habit_evidence"."content") BETWEEN 1 AND 200),
	CONSTRAINT "habit_evidence_status" CHECK("habit_evidence"."status" IN ('active','archived')),
	CONSTRAINT "habit_evidence_version_positive" CHECK("habit_evidence"."version" > 0)
);
--> statement-breakpoint
CREATE INDEX `idx_habit_evidence_habit_date` ON `habit_evidence` (`habit_id`,`local_date`);--> statement-breakpoint
CREATE INDEX `idx_habit_evidence_date` ON `habit_evidence` (`local_date`);--> statement-breakpoint
CREATE INDEX `idx_habit_evidence_source` ON `habit_evidence` (`source_id`);--> statement-breakpoint
CREATE TABLE `month_reviews` (
	`month` text PRIMARY KEY NOT NULL,
	`worked` text DEFAULT '' NOT NULL,
	`hindered` text DEFAULT '' NOT NULL,
	`change_text` text DEFAULT '' NOT NULL,
	`source_id` text DEFAULT 'src_manual' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_operation_id` text,
	`updated_operation_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "month_reviews_month" CHECK(length("month_reviews"."month") = 7),
	CONSTRAINT "month_reviews_worked" CHECK(length("month_reviews"."worked") <= 600),
	CONSTRAINT "month_reviews_hindered" CHECK(length("month_reviews"."hindered") <= 600),
	CONSTRAINT "month_reviews_change" CHECK(length("month_reviews"."change_text") <= 600),
	CONSTRAINT "month_reviews_version_positive" CHECK("month_reviews"."version" > 0)
);
--> statement-breakpoint
CREATE INDEX `idx_month_reviews_source` ON `month_reviews` (`source_id`);--> statement-breakpoint
CREATE TABLE `period_targets` (
	`id` text PRIMARY KEY NOT NULL,
	`period` text NOT NULL,
	`kind` text NOT NULL,
	`ref` text DEFAULT '' NOT NULL,
	`target` integer NOT NULL,
	`original_target` integer NOT NULL,
	`source_id` text DEFAULT 'src_manual' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_operation_id` text,
	`updated_operation_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "period_targets_period" CHECK(length("period_targets"."period") = 7),
	CONSTRAINT "period_targets_kind" CHECK("period_targets"."kind" IN ('study','training','books')),
	CONSTRAINT "period_targets_ref_length" CHECK(length("period_targets"."ref") <= 64),
	CONSTRAINT "period_targets_range" CHECK("period_targets"."target" BETWEEN 0 AND 100000),
	CONSTRAINT "period_targets_original" CHECK("period_targets"."original_target" BETWEEN 0 AND 100000),
	CONSTRAINT "period_targets_version_positive" CHECK("period_targets"."version" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_period_targets` ON `period_targets` (`period`,`kind`,`ref`);--> statement-breakpoint
CREATE INDEX `idx_period_targets_source` ON `period_targets` (`source_id`);--> statement-breakpoint
ALTER TABLE `reading_materials` ADD `finished_on` text;--> statement-breakpoint
ALTER TABLE `habits` ADD `auto_kind` text;--> statement-breakpoint
ALTER TABLE `habits` ADD `auto_ref` text;--> statement-breakpoint
ALTER TABLE `habits` ADD `auto_minutes` integer;