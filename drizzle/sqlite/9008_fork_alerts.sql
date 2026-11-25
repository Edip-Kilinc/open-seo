-- Fork (alerts, webhooks, brand memory). Numbered 9008 so it never collides
-- with an upstream migration name; see FORK.md.
CREATE TABLE `org_webhooks` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`url` text NOT NULL,
	`encrypted_secret` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `org_webhooks_org_idx` ON `org_webhooks` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `org_webhook_events` (
	`webhook_id` text NOT NULL,
	`event_type` text NOT NULL,
	PRIMARY KEY(`webhook_id`, `event_type`),
	FOREIGN KEY (`webhook_id`) REFERENCES `org_webhooks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `alert_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`threshold` real NOT NULL,
	`cadence` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`last_evaluated_at` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alert_rules_project_kind_idx` ON `alert_rules` (`project_id`,`kind`);
--> statement-breakpoint
CREATE TABLE `alert_events` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`rule_id` text,
	`type` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`delivered_at` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` text,
	`last_error` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`rule_id`) REFERENCES `alert_rules`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alert_events_dedupe_idx` ON `alert_events` (`project_id`,`type`,`dedupe_key`);
--> statement-breakpoint
CREATE INDEX `alert_events_due_idx` ON `alert_events` (`delivered_at`,`next_attempt_at`);
--> statement-breakpoint
CREATE TABLE `brand_memory_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`note` text NOT NULL,
	`origin` text NOT NULL,
	`source_ref` text,
	`status` text DEFAULT 'proposed' NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `brand_memory_notes_project_idx` ON `brand_memory_notes` (`project_id`,`status`);
