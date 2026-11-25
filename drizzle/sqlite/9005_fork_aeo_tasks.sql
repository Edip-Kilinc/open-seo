-- Fork (AEO tasks). Numbered 9005 so it never collides with an upstream
-- migration name; see FORK.md.
CREATE TABLE `aeo_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`type` text NOT NULL,
	`topic_key` text NOT NULL,
	`title` text NOT NULL,
	`rationale` text NOT NULL,
	`steps` text,
	`priority` integer NOT NULL,
	`priority_breakdown` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`mention_rate_before` real,
	`mention_rate_after` real,
	`formulated_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`done_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `aeo_tasks_project_topic_idx` ON `aeo_tasks` (`project_id`,`topic_key`);
--> statement-breakpoint
CREATE INDEX `aeo_tasks_project_status_idx` ON `aeo_tasks` (`project_id`,`status`,`priority`);
--> statement-breakpoint
CREATE TABLE `aeo_task_evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`ref_id` text,
	`value` text,
	FOREIGN KEY (`task_id`) REFERENCES `aeo_tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `aeo_task_evidence_task_idx` ON `aeo_task_evidence` (`task_id`);
--> statement-breakpoint
CREATE TABLE `aeo_task_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`project_id` text NOT NULL,
	`markdown` text NOT NULL,
	`model` text NOT NULL,
	`cost_usd` real NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `aeo_tasks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `aeo_task_drafts_task_idx` ON `aeo_task_drafts` (`task_id`,`created_at`);
