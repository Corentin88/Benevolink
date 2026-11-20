-- Lot 8 (découverte, carte, favoris, suivis, lieux, recherches enregistrées, galerie).
-- Migration ADDITIVE : 9 tables, colonnes nullables ou à valeur par défaut, 6 valeurs d'enum, user_skill.level rendu facultatif.
-- Aucune écriture sur les données existantes.

-- AlterTable
ALTER TABLE `event` ADD COLUMN `practical_info` JSON NULL;

-- AlterTable
ALTER TABLE `notification` MODIFY `kind` ENUM('application_received', 'late_withdrawal_review', 'attendance_claim_received', 'reconfirmation_answered', 'application_accepted', 'application_denied', 'waitlist_offer', 'reconfirmation_requested', 'engagement_cancelled', 'event_cancelled', 'attendance_claim_resolved', 'mission_reminder', 'waitlist_offer_reminder', 'organization_invitation', 'organization_invitation_answered', 'organization_transfer_requested', 'organization_transfer_answered', 'organization_status_changed', 'organization_verification_changed', 'badge_awarded', 'review_available', 'review_published', 'review_response_received', 'review_moderation', 'chat_messages', 'chat_mention', 'chat_reply', 'chat_announcement', 'chat_pinned', 'chat_digest', 'chat_expiry_warning', 'event_co_organizer_designated', 'event_co_organizer_removed', 'principal_transfer_requested', 'principal_transfer_answered', 'chat_content_removed', 'chat_warning', 'chat_exclusion', 'chat_report_decision', 'attachment_rejected', 'chat_report_received', 'account_suspension', 'followed_organization_event', 'favorite_seat_available', 'favorite_event_changed', 'favorite_event_cancelled', 'favorite_reminder', 'saved_search_alert') NOT NULL;

-- AlterTable
ALTER TABLE `notification_preference` ADD COLUMN `discovery_email` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `favorite_change` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `favorite_reminder` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `favorite_seat` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `followed_publication` BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE `task` ADD COLUMN `address_id` INTEGER NULL,
    ADD COLUMN `practical_info` JSON NULL;

-- AlterTable
ALTER TABLE `user_skill` MODIFY `level` INTEGER NULL;

-- CreateTable
CREATE TABLE `favorite_event` (
    `user_id` INTEGER NOT NULL,
    `event_id` INTEGER NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `favorite_event_event_id_idx`(`event_id`),
    INDEX `favorite_event_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`user_id`, `event_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `favorite_slot` (
    `user_id` INTEGER NOT NULL,
    `slot_id` INTEGER NOT NULL,
    `was_full` BOOLEAN NOT NULL DEFAULT false,
    `checked_at` DATETIME(0) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `favorite_slot_slot_id_idx`(`slot_id`),
    INDEX `favorite_slot_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`user_id`, `slot_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `organization_follow` (
    `user_id` INTEGER NOT NULL,
    `organization_id` INTEGER NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `organization_follow_organization_id_idx`(`organization_id`),
    PRIMARY KEY (`user_id`, `organization_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_place` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `label` VARCHAR(120) NOT NULL,
    `latitude` FLOAT NOT NULL,
    `longitude` FLOAT NOT NULL,
    `radius_km` SMALLINT NOT NULL DEFAULT 20,
    `is_primary` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `user_place_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `saved_search` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `criteria` JSON NOT NULL,
    `alert` ENUM('off', 'immediate', 'daily', 'weekly') NOT NULL DEFAULT 'daily',
    `alert_email` BOOLEAN NOT NULL DEFAULT false,
    `seen_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `next_check_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `last_alert_at` DATETIME(0) NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `saved_search_user_id_idx`(`user_id`),
    INDEX `saved_search_alert_next_check_at_idx`(`alert`, `next_check_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `saved_search_hit` (
    `search_id` INTEGER NOT NULL,
    `result_key` VARCHAR(24) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `matched_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `notified_at` DATETIME(0) NULL,

    INDEX `saved_search_hit_search_id_active_notified_at_idx`(`search_id`, `active`, `notified_at`),
    PRIMARY KEY (`search_id`, `result_key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `search_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `query` VARCHAR(120) NOT NULL,
    `query_key` VARCHAR(120) NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `search_history_user_id_created_at_idx`(`user_id`, `created_at`),
    INDEX `search_history_created_at_idx`(`created_at`),
    UNIQUE INDEX `search_history_user_id_query_key_key`(`user_id`, `query_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `discovery_preference` (
    `user_id` INTEGER NOT NULL,
    `personalization` BOOLEAN NOT NULL DEFAULT true,
    `search_history` BOOLEAN NOT NULL DEFAULT true,
    `remember_filters` BOOLEAN NOT NULL DEFAULT true,
    `home_sections` JSON NULL,
    `preferred_categories` JSON NULL,
    `updated_at` DATETIME(0) NOT NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `event_media` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NOT NULL,
    `uploader_id` INTEGER NULL,
    `storage_key` CHAR(32) NOT NULL,
    `status` ENUM('quarantined', 'available', 'rejected', 'infected', 'deleted') NOT NULL DEFAULT 'quarantined',
    `position` SMALLINT NOT NULL DEFAULT 0,
    `alt` VARCHAR(150) NULL,
    `width` INTEGER NOT NULL,
    `height` INTEGER NOT NULL,
    `variants` JSON NOT NULL,
    `size_bytes` INTEGER NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `scan_attempts` TINYINT NOT NULL DEFAULT 0,
    `next_scan_at` DATETIME(0) NULL,
    `scan_claim` VARCHAR(36) NULL,
    `rejected_reason` VARCHAR(40) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    UNIQUE INDEX `event_media_storage_key_key`(`storage_key`),
    INDEX `event_media_event_id_status_position_idx`(`event_id`, `status`, `position`),
    INDEX `event_media_status_next_scan_at_idx`(`status`, `next_scan_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `event_status_start_idx` ON `event`(`status`, `start`);

-- CreateIndex
CREATE INDEX `event_status_published_at_idx` ON `event`(`status`, `published_at`);

-- CreateIndex
CREATE INDEX `task_address_id_idx` ON `task`(`address_id`);

-- CreateIndex
CREATE INDEX `task_slot_status_start_idx` ON `task_slot`(`status`, `start`);

-- AddForeignKey
ALTER TABLE `task` ADD CONSTRAINT `task_address_id_fkey` FOREIGN KEY (`address_id`) REFERENCES `address`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `favorite_event` ADD CONSTRAINT `favorite_event_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `favorite_slot` ADD CONSTRAINT `favorite_slot_slot_id_fkey` FOREIGN KEY (`slot_id`) REFERENCES `task_slot`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `organization_follow` ADD CONSTRAINT `organization_follow_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `saved_search_hit` ADD CONSTRAINT `saved_search_hit_search_id_fkey` FOREIGN KEY (`search_id`) REFERENCES `saved_search`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `event_media` ADD CONSTRAINT `event_media_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;


-- Bornes (6.5) : lieux préférés, rayon individuel
ALTER TABLE `user_place` ADD CONSTRAINT `user_place_bounds_check` CHECK (`latitude` BETWEEN -90 AND 90 AND `longitude` BETWEEN -180 AND 180 AND `radius_km` BETWEEN 1 AND 200);

-- Galerie (6.7) : dimensions positives
ALTER TABLE `event_media` ADD CONSTRAINT `event_media_size_check` CHECK (`width` > 0 AND `height` > 0 AND `size_bytes` > 0);
