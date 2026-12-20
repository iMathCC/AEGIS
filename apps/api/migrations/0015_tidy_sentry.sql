CREATE TABLE `auth_identities` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`subject` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`last_login_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "auth_identities_provider" CHECK("auth_identities"."provider" = 'google'),
	CONSTRAINT "auth_identities_email_verified" CHECK("auth_identities"."email_verified" IN (0, 1)),
	CONSTRAINT "auth_identities_subject_length" CHECK(length("auth_identities"."subject") BETWEEN 1 AND 255),
	CONSTRAINT "auth_identities_email_length" CHECK(length("auth_identities"."email") BETWEEN 3 AND 320)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_auth_identities_provider_subject` ON `auth_identities` (`provider`,`subject`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_auth_identities_user_provider` ON `auth_identities` (`user_id`,`provider`);--> statement-breakpoint
CREATE INDEX `idx_auth_identities_user` ON `auth_identities` (`user_id`);--> statement-breakpoint
CREATE TABLE `email_login_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`email` text NOT NULL,
	`code_hash` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`max_attempts` integer DEFAULT 5 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`expires_at` text NOT NULL,
	`last_sent_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`consumed_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "email_login_challenges_hash_length" CHECK(length("email_login_challenges"."code_hash") = 64),
	CONSTRAINT "email_login_challenges_attempts" CHECK("email_login_challenges"."attempts" BETWEEN 0 AND "email_login_challenges"."max_attempts"),
	CONSTRAINT "email_login_challenges_max_attempts" CHECK("email_login_challenges"."max_attempts" BETWEEN 1 AND 10),
	CONSTRAINT "email_login_challenges_expiry_after_creation" CHECK("email_login_challenges"."expires_at" > "email_login_challenges"."created_at")
);
--> statement-breakpoint
CREATE INDEX `idx_email_login_challenges_user` ON `email_login_challenges` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_email_login_challenges_expiry` ON `email_login_challenges` (`expires_at`);--> statement-breakpoint
CREATE TABLE `login_tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`purpose` text NOT NULL,
	`device_type` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`expires_at` text NOT NULL,
	`consumed_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "login_tickets_purpose" CHECK("login_tickets"."purpose" = 'google_login'),
	CONSTRAINT "login_tickets_device_type" CHECK("login_tickets"."device_type" IN ('desktop', 'mobile')),
	CONSTRAINT "login_tickets_hash_length" CHECK(length("login_tickets"."token_hash") = 64),
	CONSTRAINT "login_tickets_expiry_after_creation" CHECK("login_tickets"."expires_at" > "login_tickets"."created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_login_tickets_hash` ON `login_tickets` (`token_hash`);--> statement-breakpoint
CREATE INDEX `idx_login_tickets_user` ON `login_tickets` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_login_tickets_expiry` ON `login_tickets` (`expires_at`);--> statement-breakpoint
CREATE TABLE `mobile_auth_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`secret_hash` text NOT NULL,
	`user_code` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`requesting_user_agent` text,
	`requesting_ip_hash` text,
	`requesting_device_hash` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`expires_at` text NOT NULL,
	`approved_at` text,
	`approved_by_session_id` text,
	`approved_by_device_id` text,
	`rejected_at` text,
	`consumed_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "mobile_auth_requests_status" CHECK("mobile_auth_requests"."status" IN ('pending', 'approved', 'rejected', 'consumed', 'expired')),
	CONSTRAINT "mobile_auth_requests_code_format" CHECK(length("mobile_auth_requests"."user_code") = 6),
	CONSTRAINT "mobile_auth_requests_secret_hash_length" CHECK(length("mobile_auth_requests"."secret_hash") = 64),
	CONSTRAINT "mobile_auth_requests_device_hash_length" CHECK(length("mobile_auth_requests"."requesting_device_hash") = 64),
	CONSTRAINT "mobile_auth_requests_expiry_after_creation" CHECK("mobile_auth_requests"."expires_at" > "mobile_auth_requests"."created_at")
);
--> statement-breakpoint
CREATE INDEX `idx_mobile_auth_requests_user_status` ON `mobile_auth_requests` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_mobile_auth_requests_expiry` ON `mobile_auth_requests` (`expires_at`);--> statement-breakpoint
CREATE TABLE `oauth_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`state_hash` text NOT NULL,
	`nonce` text NOT NULL,
	`verifier_sealed` text NOT NULL,
	`mode` text NOT NULL,
	`device_type` text NOT NULL,
	`link_user_id` text,
	`redirect_uri` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`expires_at` text NOT NULL,
	`consumed_at` text,
	FOREIGN KEY (`link_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "oauth_transactions_provider" CHECK("oauth_transactions"."provider" = 'google'),
	CONSTRAINT "oauth_transactions_mode" CHECK("oauth_transactions"."mode" IN ('login', 'link')),
	CONSTRAINT "oauth_transactions_device_type" CHECK("oauth_transactions"."device_type" IN ('desktop', 'mobile')),
	CONSTRAINT "oauth_transactions_state_hash_length" CHECK(length("oauth_transactions"."state_hash") = 64),
	CONSTRAINT "oauth_transactions_expiry_after_creation" CHECK("oauth_transactions"."expires_at" > "oauth_transactions"."created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_oauth_transactions_state` ON `oauth_transactions` (`state_hash`);--> statement-breakpoint
CREATE INDEX `idx_oauth_transactions_expiry` ON `oauth_transactions` (`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_oauth_transactions_link_user` ON `oauth_transactions` (`link_user_id`);--> statement-breakpoint
CREATE TABLE `trusted_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`device_hash` text NOT NULL,
	`name` text NOT NULL,
	`user_agent` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`trusted_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`last_seen_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`revoked_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "trusted_devices_hash_length" CHECK(length("trusted_devices"."device_hash") = 64),
	CONSTRAINT "trusted_devices_name_length" CHECK(length("trusted_devices"."name") BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_trusted_devices_user_hash` ON `trusted_devices` (`user_id`,`device_hash`);--> statement-breakpoint
CREATE INDEX `idx_trusted_devices_user` ON `trusted_devices` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_trusted_devices_hash` ON `trusted_devices` (`device_hash`);