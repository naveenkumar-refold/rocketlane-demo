CREATE TABLE `rj_users` (
	`account_id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`display_name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rj_work_items` (
	`key` text PRIMARY KEY NOT NULL,
	`space_key` text NOT NULL,
	`type` text NOT NULL,
	`summary` text NOT NULL,
	`description` text,
	`status` text NOT NULL,
	`assignee_account_id` text,
	`priority` text,
	`labels` text,
	`due_date` text,
	`start_date` text,
	`parent_key` text,
	`fields` text,
	`created` integer NOT NULL,
	`updated` integer NOT NULL,
	`resolved` integer
);
--> statement-breakpoint
CREATE INDEX `rj_items_space` ON `rj_work_items` (`space_key`);