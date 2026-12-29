CREATE TABLE `link_targets` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`site` text NOT NULL,
	`page_url` text,
	`name` text,
	`reason` text NOT NULL,
	`contact_name` text,
	`contact_email` text,
	`contact_source_url` text,
	`status` text NOT NULL,
	`notes` text,
	`live_url` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`approved_at` text,
	`live_at` text,
	`closed_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `link_targets_project_kind_site_idx` ON `link_targets` (`project_id`,`kind`,`site`);--> statement-breakpoint
CREATE INDEX `link_targets_project_status_idx` ON `link_targets` (`project_id`,`status`);