CREATE TABLE `weekly_plan_items` (
	`plan_id` text NOT NULL,
	`task_id` text NOT NULL,
	`position` integer NOT NULL,
	`task_title` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `weekly_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "weekly_plan_items_position" CHECK("weekly_plan_items"."position" BETWEEN 1 AND 5),
	CONSTRAINT "weekly_plan_items_title_length" CHECK(length("weekly_plan_items"."task_title") BETWEEN 1 AND 180)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_weekly_plan_items_task` ON `weekly_plan_items` (`plan_id`,`task_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_weekly_plan_items_position` ON `weekly_plan_items` (`plan_id`,`position`);--> statement-breakpoint
CREATE INDEX `idx_weekly_plan_items_task` ON `weekly_plan_items` (`task_id`);--> statement-breakpoint
CREATE TABLE `weekly_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`week_start` text NOT NULL,
	`week_end` text NOT NULL,
	`timezone` text NOT NULL,
	`intention` text,
	`source_id` text DEFAULT 'src_manual' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_operation_id` text,
	`updated_operation_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "weekly_plans_week_format" CHECK(length("weekly_plans"."week_start") = 10),
	CONSTRAINT "weekly_plans_week_order" CHECK("weekly_plans"."week_end" >= "weekly_plans"."week_start"),
	CONSTRAINT "weekly_plans_timezone_length" CHECK(length("weekly_plans"."timezone") BETWEEN 1 AND 80),
	CONSTRAINT "weekly_plans_intention_length" CHECK("weekly_plans"."intention" IS NULL OR length("weekly_plans"."intention") <= 500),
	CONSTRAINT "weekly_plans_version_positive" CHECK("weekly_plans"."version" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_weekly_plans_week` ON `weekly_plans` (`week_start`);--> statement-breakpoint
CREATE INDEX `idx_weekly_plans_source` ON `weekly_plans` (`source_id`);