-- Fork (personas). Numbered 9003 so it never collides with an upstream
-- migration name; see FORK.md.
CREATE TABLE `project_personas` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `project_personas_project_idx` ON `project_personas` (`project_id`);
--> statement-breakpoint
CREATE TABLE `ai_prompt_meta` (
	`prompt_id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`persona_id` text,
	`intent` text,
	`stage` text,
	`branded` integer,
	`source` text DEFAULT 'manual' NOT NULL,
	FOREIGN KEY (`prompt_id`) REFERENCES `ai_prompts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`persona_id`) REFERENCES `project_personas`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `ai_prompt_meta_project_idx` ON `ai_prompt_meta` (`project_id`,`persona_id`);
--> statement-breakpoint
CREATE TABLE `ai_prompt_tags` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`color` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_prompt_tags_project_name_idx` ON `ai_prompt_tags` (`project_id`,`normalized_name`);
--> statement-breakpoint
CREATE TABLE `ai_prompt_tag_assignments` (
	`prompt_id` text NOT NULL,
	`tag_id` text NOT NULL,
	`project_id` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`prompt_id`) REFERENCES `ai_prompts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `ai_prompt_tags`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_prompt_tag_assignments_unique_idx` ON `ai_prompt_tag_assignments` (`prompt_id`,`tag_id`);
--> statement-breakpoint
CREATE INDEX `ai_prompt_tag_assignments_tag_idx` ON `ai_prompt_tag_assignments` (`project_id`,`tag_id`);
