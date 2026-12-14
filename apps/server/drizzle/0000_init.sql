CREATE TABLE `api_keys` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`key_hash` text NOT NULL,
	`key_prefix` text NOT NULL,
	`user_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_keys_hash` ON `api_keys` (`key_hash`);--> statement-breakpoint
CREATE TABLE `automations` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`trigger` text NOT NULL,
	`filter` text,
	`webhook_id` integer NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `budgets` (
	`id` integer PRIMARY KEY NOT NULL,
	`project_id` integer NOT NULL,
	`name` text NOT NULL,
	`billing_type` text NOT NULL,
	`revenue_recognition_type` text,
	`custom_rev_rec_config_id` integer,
	`currency` text,
	`start_date` text,
	`end_date` text,
	`amount` real,
	`hours` real,
	`is_default` integer DEFAULT false NOT NULL,
	`extra` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `companies` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text,
	`description` text,
	`visibility` text,
	`account_owner_id` integer,
	`is_account_company` integer DEFAULT false NOT NULL,
	`extra` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `company_notes` (
	`id` integer PRIMARY KEY NOT NULL,
	`company_id` integer NOT NULL,
	`field_id` integer NOT NULL,
	`title` text NOT NULL,
	`text` text,
	`tag_ids` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `conversations` (
	`id` integer PRIMARY KEY NOT NULL,
	`task_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`body` text NOT NULL,
	`private` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `custom_rev_rec_configs` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`billing_type` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `domain_events` (
	`event_id` text PRIMARY KEY NOT NULL,
	`event_type` text NOT NULL,
	`resource_type` text NOT NULL,
	`resource_id` integer NOT NULL,
	`project_id` integer,
	`before` text,
	`after` text,
	`changed_fields` text,
	`actor` text NOT NULL,
	`occurred_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `domain_events_time` ON `domain_events` (`occurred_at`);--> statement-breakpoint
CREATE TABLE `field_options` (
	`id` integer PRIMARY KEY NOT NULL,
	`field_id` integer NOT NULL,
	`value` integer NOT NULL,
	`label` text NOT NULL,
	`color` text,
	`position` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `field_options_field_value` ON `field_options` (`field_id`,`value`);--> statement-breakpoint
CREATE TABLE `field_values` (
	`object_type` text NOT NULL,
	`object_id` integer NOT NULL,
	`field_id` integer NOT NULL,
	`value` text,
	PRIMARY KEY(`object_type`, `object_id`, `field_id`)
);
--> statement-breakpoint
CREATE TABLE `fields` (
	`id` integer PRIMARY KEY NOT NULL,
	`object_type` text NOT NULL,
	`type` text NOT NULL,
	`label` text NOT NULL,
	`description` text,
	`enabled` integer DEFAULT true NOT NULL,
	`private` integer DEFAULT false NOT NULL,
	`native` integer DEFAULT false NOT NULL,
	`rating_scale` text,
	`section` text,
	`position` integer DEFAULT 0 NOT NULL,
	`next_option_value` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `fj_changelog` (
	`id` integer PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`at` integer NOT NULL,
	`changes` text NOT NULL,
	`source` text NOT NULL,
	`processed` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fj_fields` (
	`space_key` text NOT NULL,
	`work_type` text NOT NULL,
	`field_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`required_on_create` integer DEFAULT false NOT NULL,
	`read_only` integer DEFAULT false NOT NULL,
	`options` text,
	PRIMARY KEY(`space_key`, `work_type`, `field_id`)
);
--> statement-breakpoint
CREATE TABLE `fj_sites` (
	`id` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fj_spaces` (
	`key` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`tier` text NOT NULL,
	`next_number` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fj_statuses` (
	`space_key` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`space_key`, `name`)
);
--> statement-breakpoint
CREATE TABLE `fj_transitions` (
	`space_key` text NOT NULL,
	`from_status` text NOT NULL,
	`to_status` text NOT NULL,
	PRIMARY KEY(`space_key`, `from_status`, `to_status`)
);
--> statement-breakpoint
CREATE TABLE `fj_users` (
	`account_id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`display_name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fj_work_items` (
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
CREATE INDEX `fj_items_space` ON `fj_work_items` (`space_key`);--> statement-breakpoint
CREATE TABLE `fj_work_types` (
	`space_key` text NOT NULL,
	`name` text NOT NULL,
	`level` integer NOT NULL,
	`removed` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`space_key`, `name`)
);
--> statement-breakpoint
CREATE TABLE `holiday_calendars` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `id_seq` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL
);
--> statement-breakpoint
CREATE TABLE `invoice_lines` (
	`id` integer PRIMARY KEY NOT NULL,
	`invoice_id` integer NOT NULL,
	`data` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `invoice_payments` (
	`id` integer PRIMARY KEY NOT NULL,
	`invoice_id` integer NOT NULL,
	`data` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` integer PRIMARY KEY NOT NULL,
	`company_id` integer NOT NULL,
	`invoice_number` text NOT NULL,
	`date_of_issue` text,
	`due_date` text,
	`currency` text,
	`status` text,
	`extra` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `jira_connections` (
	`id` integer PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`site` text NOT NULL,
	`account_email` text NOT NULL,
	`status` text NOT NULL,
	`setup` text,
	`last_success_at` integer,
	`connected_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `jira_item_links` (
	`id` integer PRIMARY KEY NOT NULL,
	`rl_type` text NOT NULL,
	`rl_id` integer NOT NULL,
	`project_id` integer NOT NULL,
	`jira_key` text NOT NULL,
	`jira_type` text NOT NULL,
	`space_key` text NOT NULL,
	`source` text NOT NULL,
	`linked_at` integer NOT NULL,
	`last_synced_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jira_item_links_rl` ON `jira_item_links` (`rl_type`,`rl_id`);--> statement-breakpoint
CREATE INDEX `jira_item_links_key` ON `jira_item_links` (`jira_key`);--> statement-breakpoint
CREATE TABLE `jira_mappings` (
	`id` integer PRIMARY KEY NOT NULL,
	`connection_id` integer NOT NULL,
	`scope` text NOT NULL,
	`project_id` integer,
	`space_key` text,
	`structure` text NOT NULL,
	`direction` text NOT NULL,
	`field_maps` text NOT NULL,
	`value_maps` text NOT NULL,
	`rules` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `jira_project_links` (
	`project_id` integer PRIMARY KEY NOT NULL,
	`mapping_id` integer NOT NULL,
	`space_key` text NOT NULL,
	`epic_key` text,
	`epic_mode` text,
	`existing_tasks` text NOT NULL,
	`status` text NOT NULL,
	`linked_at` integer NOT NULL,
	`last_synced_at` integer
);
--> statement-breakpoint
CREATE TABLE `jira_sync_jobs` (
	`id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`state` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`run_after` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `jira_sync_logs` (
	`id` integer PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`project_id` integer,
	`event` text NOT NULL,
	`result` text NOT NULL,
	`guidance` text,
	`payload` text,
	`retryable` integer DEFAULT false NOT NULL,
	`retried_at` integer,
	`retry_of` integer
);
--> statement-breakpoint
CREATE INDEX `jira_sync_logs_at` ON `jira_sync_logs` (`at`);--> statement-breakpoint
CREATE TABLE `page_tokens` (
	`token` text PRIMARY KEY NOT NULL,
	`operation_id` text NOT NULL,
	`query` text NOT NULL,
	`offset` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `permissions` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `phases` (
	`id` integer PRIMARY KEY NOT NULL,
	`project_id` integer NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`start_date` text NOT NULL,
	`due_date` text NOT NULL,
	`start_date_actual` text,
	`due_date_actual` text,
	`status_value` integer NOT NULL,
	`private` integer DEFAULT false NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE INDEX `phases_project` ON `phases` (`project_id`);--> statement-breakpoint
CREATE TABLE `priorities` (
	`id` integer PRIMARY KEY NOT NULL,
	`value` integer NOT NULL,
	`label` text NOT NULL,
	`color` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `priorities_value_unique` ON `priorities` (`value`);--> statement-breakpoint
CREATE TABLE `project_members` (
	`project_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`project_id`, `user_id`, `role`)
);
--> statement-breakpoint
CREATE TABLE `project_placeholders` (
	`id` integer PRIMARY KEY NOT NULL,
	`project_id` integer NOT NULL,
	`placeholder_id` integer NOT NULL,
	`user_id` integer
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`customer_company_id` integer,
	`owner_id` integer NOT NULL,
	`status_value` integer NOT NULL,
	`start_date` text,
	`due_date` text,
	`start_date_actual` text,
	`due_date_actual` text,
	`visibility` text DEFAULT 'EVERYONE' NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`currency` text DEFAULT 'USD',
	`arr` integer,
	`project_fee` integer,
	`budgeted_hours` real,
	`auto_allocation` integer DEFAULT false NOT NULL,
	`external_reference_id` text,
	`template_ids` text,
	`customer_domains` text,
	`logo_color` text,
	`extra` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `resource_allocations` (
	`id` integer PRIMARY KEY NOT NULL,
	`project_id` integer NOT NULL,
	`user_id` integer,
	`placeholder_id` integer,
	`role_id` integer,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`minutes_per_day` integer NOT NULL,
	`allocation_type` text,
	`extra` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `roles` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`token` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `space_documents` (
	`id` integer PRIMARY KEY NOT NULL,
	`space_id` integer NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`url` text,
	`extra` text,
	`private` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `spaces` (
	`id` integer PRIMARY KEY NOT NULL,
	`project_id` integer NOT NULL,
	`name` text NOT NULL,
	`private` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `statuses` (
	`id` integer PRIMARY KEY NOT NULL,
	`object_type` text NOT NULL,
	`value` integer NOT NULL,
	`label` text NOT NULL,
	`category` text NOT NULL,
	`color` text,
	`position` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `statuses_obj_value` ON `statuses` (`object_type`,`value`);--> statement-breakpoint
CREATE TABLE `task_dependencies` (
	`task_id` integer NOT NULL,
	`depends_on_task_id` integer NOT NULL,
	PRIMARY KEY(`task_id`, `depends_on_task_id`)
);
--> statement-breakpoint
CREATE TABLE `task_people` (
	`id` integer PRIMARY KEY NOT NULL,
	`task_id` integer NOT NULL,
	`relation` text NOT NULL,
	`user_id` integer,
	`placeholder_id` integer
);
--> statement-breakpoint
CREATE INDEX `task_people_task` ON `task_people` (`task_id`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` integer PRIMARY KEY NOT NULL,
	`project_id` integer NOT NULL,
	`phase_id` integer,
	`parent_task_id` integer,
	`name` text NOT NULL,
	`description_html` text,
	`private_note_html` text,
	`type` text DEFAULT 'TASK' NOT NULL,
	`status_value` integer NOT NULL,
	`priority_value` integer,
	`start_date` text,
	`due_date` text,
	`start_date_actual` text,
	`due_date_actual` text,
	`effort_minutes` integer,
	`progress` integer DEFAULT 0 NOT NULL,
	`at_risk` integer DEFAULT false NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`private` integer DEFAULT false NOT NULL,
	`billable` integer DEFAULT true NOT NULL,
	`csat_enabled` integer DEFAULT false NOT NULL,
	`time_entry_category_id` integer,
	`external_reference_id` text,
	`kind` text,
	`cover_image` text,
	`position` integer DEFAULT 0 NOT NULL,
	`extra` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE INDEX `tasks_project` ON `tasks` (`project_id`);--> statement-breakpoint
CREATE INDEX `tasks_phase` ON `tasks` (`phase_id`);--> statement-breakpoint
CREATE INDEX `tasks_parent` ON `tasks` (`parent_task_id`);--> statement-breakpoint
CREATE TABLE `template_phases` (
	`id` integer PRIMARY KEY NOT NULL,
	`template_id` integer NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`start_offset_days` integer DEFAULT 0 NOT NULL,
	`duration_days` integer DEFAULT 1 NOT NULL,
	`private` integer DEFAULT false NOT NULL,
	`position` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `template_placeholders` (
	`id` integer PRIMARY KEY NOT NULL,
	`template_id` integer,
	`name` text NOT NULL,
	`role_id` integer
);
--> statement-breakpoint
CREATE TABLE `template_tasks` (
	`id` integer PRIMARY KEY NOT NULL,
	`template_id` integer NOT NULL,
	`template_phase_id` integer,
	`parent_template_task_id` integer,
	`name` text NOT NULL,
	`description` text,
	`type` text DEFAULT 'TASK' NOT NULL,
	`start_offset_days` integer DEFAULT 0 NOT NULL,
	`duration_days` integer DEFAULT 1 NOT NULL,
	`effort_minutes` integer,
	`placeholder_ids` text,
	`private` integer DEFAULT false NOT NULL,
	`position` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `templates` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`folder` text,
	`description` text,
	`duration_days` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `time_entries` (
	`id` integer PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`date` text NOT NULL,
	`minutes` integer NOT NULL,
	`activity_name` text,
	`project_id` integer,
	`phase_id` integer,
	`task_id` integer,
	`category_id` integer,
	`budget_id` integer,
	`billable` integer DEFAULT true NOT NULL,
	`notes` text,
	`status` text,
	`deleted` integer DEFAULT false NOT NULL,
	`extra` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE TABLE `time_entry_categories` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`billable` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `time_offs` (
	`id` integer PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`type` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`note` text,
	`notify_user_ids` text,
	`created_at` integer NOT NULL,
	`created_by` integer
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`first_name` text NOT NULL,
	`last_name` text DEFAULT '' NOT NULL,
	`type` text NOT NULL,
	`status` text NOT NULL,
	`role_id` integer,
	`permission_id` integer,
	`company_id` integer,
	`capacity_minutes` integer,
	`holiday_calendar_id` integer,
	`avatar_color` text,
	`profile_picture_url` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `webhook_deliveries` (
	`id` integer PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`webhook_id` integer NOT NULL,
	`automation_id` integer,
	`url` text NOT NULL,
	`request_headers` text NOT NULL,
	`request_body` text NOT NULL,
	`response_status` integer,
	`response_body` text,
	`latency_ms` integer,
	`ok` integer DEFAULT false NOT NULL,
	`error` text,
	`attempt` integer DEFAULT 1 NOT NULL,
	`retry_of` integer,
	`sent_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `deliveries_time` ON `webhook_deliveries` (`sent_at`);--> statement-breakpoint
CREATE TABLE `webhooks` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`description` text,
	`basic_auth_user` text,
	`basic_auth_pass` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`created_by` integer,
	`updated_by` integer
);
