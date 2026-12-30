CREATE TABLE `habit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`habit_id` text NOT NULL,
	`local_date` text NOT NULL,
	`state` text NOT NULL,
	`source_id` text DEFAULT 'src_manual' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_operation_id` text,
	`updated_operation_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "habit_logs_date_format" CHECK(length("habit_logs"."local_date") = 10),
	CONSTRAINT "habit_logs_state" CHECK("habit_logs"."state" IN ('done','missed','excused','cleared')),
	CONSTRAINT "habit_logs_version_positive" CHECK("habit_logs"."version" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_habit_logs_habit_date` ON `habit_logs` (`habit_id`,`local_date`);--> statement-breakpoint
CREATE INDEX `idx_habit_logs_date` ON `habit_logs` (`local_date`);--> statement-breakpoint
CREATE INDEX `idx_habit_logs_source` ON `habit_logs` (`source_id`);--> statement-breakpoint
CREATE TABLE `habit_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`habit_id` text NOT NULL,
	`effective_from` text NOT NULL,
	`weight` integer NOT NULL,
	`rest_mask` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "habit_rules_month_format" CHECK(length("habit_rules"."effective_from") = 7 AND substr("habit_rules"."effective_from", 5, 1) = '-'),
	CONSTRAINT "habit_rules_weight" CHECK("habit_rules"."weight" BETWEEN 1 AND 5),
	CONSTRAINT "habit_rules_rest_mask" CHECK("habit_rules"."rest_mask" BETWEEN 0 AND 126)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_habit_rules_habit_month` ON `habit_rules` (`habit_id`,`effective_from`);--> statement-breakpoint
CREATE TABLE `habits` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`minimum` text DEFAULT '' NOT NULL,
	`position` integer NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`source_id` text DEFAULT 'src_manual' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_operation_id` text,
	`updated_operation_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "habits_name_length" CHECK(length("habits"."name") BETWEEN 1 AND 60),
	CONSTRAINT "habits_minimum_length" CHECK(length("habits"."minimum") <= 120),
	CONSTRAINT "habits_start_format" CHECK(length("habits"."start_date") = 10),
	CONSTRAINT "habits_end_format" CHECK("habits"."end_date" IS NULL OR length("habits"."end_date") = 10),
	CONSTRAINT "habits_version_positive" CHECK("habits"."version" > 0)
);
--> statement-breakpoint
CREATE INDEX `idx_habits_source` ON `habits` (`source_id`);