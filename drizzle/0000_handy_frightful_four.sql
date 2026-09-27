CREATE TABLE `note_versions` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`note_id` text NOT NULL,
	`version` integer NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`deleted` integer NOT NULL,
	`created_at` text NOT NULL,
	`device_id` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_note_versions_owner_note_version` ON `note_versions` (`owner_id`,`note_id`,`version`);--> statement-breakpoint
CREATE INDEX `idx_note_versions_owner_note_seq` ON `note_versions` (`owner_id`,`note_id`,`seq`);--> statement-breakpoint
CREATE TABLE `notes` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`version` integer NOT NULL,
	`deleted_at` text,
	`updated_at` text NOT NULL,
	`updated_by_device` text NOT NULL,
	PRIMARY KEY(`owner_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `idx_notes_owner_deleted` ON `notes` (`owner_id`,`deleted_at`);--> statement-breakpoint
CREATE TABLE `sync_operations` (
	`owner_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`note_id` text NOT NULL,
	`result_json` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `operation_id`)
);
--> statement-breakpoint
CREATE INDEX `idx_sync_operations_owner_created` ON `sync_operations` (`owner_id`,`created_at`);
--> statement-breakpoint
PRAGMA optimize;
