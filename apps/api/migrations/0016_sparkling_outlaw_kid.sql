CREATE TABLE `finance_budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL,
	`effective_from` text NOT NULL,
	`limit_cents` integer NOT NULL,
	`source_id` text DEFAULT 'src_manual' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_operation_id` text,
	`updated_operation_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `finance_categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "finance_budgets_month_format" CHECK(length("finance_budgets"."effective_from") = 7 AND substr("finance_budgets"."effective_from", 5, 1) = '-'),
	CONSTRAINT "finance_budgets_limit_range" CHECK("finance_budgets"."limit_cents" BETWEEN 0 AND 10000000000000),
	CONSTRAINT "finance_budgets_version_positive" CHECK("finance_budgets"."version" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_finance_budgets_category_month` ON `finance_budgets` (`category_id`,`effective_from`);--> statement-breakpoint
CREATE INDEX `idx_finance_budgets_source` ON `finance_budgets` (`source_id`);