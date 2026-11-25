-- Fork (fact check). Numbered 9006 so it never collides with an upstream
-- migration name; see FORK.md.
CREATE TABLE `project_facts` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`category` text NOT NULL,
	`statement` text NOT NULL,
	`source_url` text,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `project_facts_project_idx` ON `project_facts` (`project_id`);
--> statement-breakpoint
CREATE TABLE `ai_fact_findings` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`observation_id` text NOT NULL,
	`fact_id` text NOT NULL,
	`quote` text NOT NULL,
	`explanation` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`observation_id`) REFERENCES `ai_observations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`fact_id`) REFERENCES `project_facts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_fact_findings_observation_fact_idx` ON `ai_fact_findings` (`observation_id`,`fact_id`);
--> statement-breakpoint
CREATE INDEX `ai_fact_findings_project_idx` ON `ai_fact_findings` (`project_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE `ai_tracker_fact_check` (
	`tracker_id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`tracker_id`) REFERENCES `ai_trackers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
