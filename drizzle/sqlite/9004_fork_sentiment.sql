-- Fork (sentiment). Numbered 9004 so it never collides with an upstream
-- migration name; see FORK.md.
CREATE TABLE `ai_match_sentiment` (
	`match_id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`label` text NOT NULL,
	`score` real NOT NULL,
	`reason` text NOT NULL,
	`quote` text NOT NULL,
	`model` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`match_id`) REFERENCES `ai_matches`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ai_match_sentiment_project_idx` ON `ai_match_sentiment` (`project_id`);
--> statement-breakpoint
CREATE TABLE `ai_tracker_fork_settings` (
	`tracker_id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`sentiment_enabled` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`tracker_id`) REFERENCES `ai_trackers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
