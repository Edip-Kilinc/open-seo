-- Fork (report schedules). Numbered 9007 so it never collides with an upstream
-- migration name; see FORK.md.
CREATE TABLE `report_schedules` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`template_id` text,
	`cadence` text NOT NULL,
	`weekday` integer,
	`day_of_month` integer,
	`hour_utc` integer NOT NULL,
	`next_run_at` text NOT NULL,
	`delivery` text NOT NULL,
	`enabled` integer NOT NULL,
	`last_report_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`template_id`) REFERENCES `report_templates`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `report_schedules_project_idx` ON `report_schedules` (`project_id`);
--> statement-breakpoint
CREATE INDEX `report_schedules_due_idx` ON `report_schedules` (`enabled`,`next_run_at`);
--> statement-breakpoint
CREATE TABLE `report_schedule_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`schedule_id` text NOT NULL,
	`project_id` text NOT NULL,
	`due_at` text NOT NULL,
	`report_id` text,
	`status` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`schedule_id`) REFERENCES `report_schedules`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `report_schedule_runs_due_idx` ON `report_schedule_runs` (`schedule_id`,`due_at`);
--> statement-breakpoint
CREATE INDEX `report_schedule_runs_project_idx` ON `report_schedule_runs` (`project_id`,`status`);
--> statement-breakpoint
CREATE TABLE `report_branding` (
	`organization_id` text PRIMARY KEY NOT NULL,
	`logo_type` text,
	`brand_color` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
