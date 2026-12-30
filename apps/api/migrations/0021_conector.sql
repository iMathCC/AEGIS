CREATE TABLE `connector_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`client_name` text NOT NULL,
	`scope` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`last_used_at` text,
	`revoked_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "connector_grants_client" CHECK(length("connector_grants"."client_name") BETWEEN 1 AND 80),
	CONSTRAINT "connector_grants_scope" CHECK(length("connector_grants"."scope") BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE INDEX `idx_connector_grants_user` ON `connector_grants` (`user_id`);--> statement-breakpoint
CREATE TABLE `connector_tokens` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`grant_id` text NOT NULL,
	`kind` text NOT NULL,
	`code_challenge` text,
	`redirect_uri` text,
	`expires_at` text NOT NULL,
	`used_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`grant_id`) REFERENCES `connector_grants`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "connector_tokens_hash_length" CHECK(length("connector_tokens"."token_hash") = 64),
	CONSTRAINT "connector_tokens_kind" CHECK("connector_tokens"."kind" IN ('code','access','refresh')),
	CONSTRAINT "connector_tokens_code_fields" CHECK(("connector_tokens"."kind" = 'code') = ("connector_tokens"."code_challenge" IS NOT NULL AND "connector_tokens"."redirect_uri" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `idx_connector_tokens_grant` ON `connector_tokens` (`grant_id`);--> statement-breakpoint
CREATE INDEX `idx_connector_tokens_expires` ON `connector_tokens` (`expires_at`);