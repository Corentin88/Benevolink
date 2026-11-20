-- Lots 7h-7i (modération événementielle, exclusions, signalements, purge, suspension de compte).
-- Migration ADDITIVE : 4 tables, colonnes nullables, 2 valeurs d'enum. Aucune écriture sur les données existantes.

-- AlterTable
ALTER TABLE `chat_evidence` ADD COLUMN `author_id` INTEGER NULL,
    ADD COLUMN `author_role` ENUM('principal', 'co_organizer', 'manager', 'volunteer') NULL,
    ADD COLUMN `context` JSON NULL,
    ADD COLUMN `message_created_at` DATETIME(3) NULL,
    ADD COLUMN `moderation_id` INTEGER NULL,
    ADD COLUMN `original_name` VARCHAR(180) NULL,
    ADD COLUMN `report_id` INTEGER NULL,
    ADD COLUMN `title` VARCHAR(160) NULL;

-- AlterTable
ALTER TABLE `chat_room` ADD COLUMN `purged_at` DATETIME(0) NULL;

-- AlterTable
ALTER TABLE `notification` MODIFY `kind` ENUM('application_received', 'late_withdrawal_review', 'attendance_claim_received', 'reconfirmation_answered', 'application_accepted', 'application_denied', 'waitlist_offer', 'reconfirmation_requested', 'engagement_cancelled', 'event_cancelled', 'attendance_claim_resolved', 'mission_reminder', 'waitlist_offer_reminder', 'organization_invitation', 'organization_invitation_answered', 'organization_transfer_requested', 'organization_transfer_answered', 'organization_status_changed', 'organization_verification_changed', 'badge_awarded', 'review_available', 'review_published', 'review_response_received', 'review_moderation', 'chat_messages', 'chat_mention', 'chat_reply', 'chat_announcement', 'chat_pinned', 'chat_digest', 'chat_expiry_warning', 'event_co_organizer_designated', 'event_co_organizer_removed', 'principal_transfer_requested', 'principal_transfer_answered', 'chat_content_removed', 'chat_warning', 'chat_exclusion', 'chat_report_decision', 'attachment_rejected', 'chat_report_received', 'account_suspension') NOT NULL;

-- AlterTable
ALTER TABLE `user` ADD COLUMN `suspended_at` DATETIME(0) NULL;

-- CreateTable
CREATE TABLE `chat_moderation` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NOT NULL,
    `room_id` INTEGER NULL,
    `kind` ENUM('message_removed', 'attachment_removed', 'warning', 'exclusion', 'message_restored', 'attachment_restored', 'exclusion_lifted') NOT NULL,
    `actor_id` INTEGER NULL,
    `actor_role` VARCHAR(20) NOT NULL,
    `target_user_id` INTEGER NULL,
    `message_id` INTEGER NULL,
    `attachment_id` INTEGER NULL,
    `exclusion_id` INTEGER NULL,
    `report_id` INTEGER NULL,
    `reason` VARCHAR(1000) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `chat_moderation_event_id_id_idx`(`event_id`, `id`),
    INDEX `chat_moderation_target_user_id_id_idx`(`target_user_id`, `id`),
    INDEX `chat_moderation_report_id_idx`(`report_id`),
    INDEX `chat_moderation_message_id_idx`(`message_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `event_exclusion` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `active_user_id` INTEGER NULL,
    `excluded_by_id` INTEGER NULL,
    `reason` VARCHAR(500) NOT NULL,
    `cancelled_assignments` SMALLINT NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lifted_at` DATETIME(3) NULL,
    `lifted_by_id` INTEGER NULL,
    `lift_reason` VARCHAR(1000) NULL,
    `lift_report_id` INTEGER NULL,

    INDEX `event_exclusion_user_id_idx`(`user_id`),
    UNIQUE INDEX `event_exclusion_event_id_active_user_id_key`(`event_id`, `active_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_report` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NOT NULL,
    `room_id` INTEGER NULL,
    `reporter_id` INTEGER NULL,
    `target_type` ENUM('message', 'attachment', 'announcement', 'behavior', 'moderation') NOT NULL,
    `message_id` INTEGER NULL,
    `attachment_id` INTEGER NULL,
    `target_user_id` INTEGER NULL,
    `target_role` ENUM('principal', 'co_organizer', 'manager', 'volunteer') NULL,
    `moderation_id` INTEGER NULL,
    `reason` ENUM('harassment', 'discrimination', 'threat', 'spam', 'personal_data', 'inappropriate', 'abuse_of_power', 'other') NOT NULL,
    `details` VARCHAR(1000) NULL,
    `route` ENUM('team', 'admin') NOT NULL,
    `route_reason` VARCHAR(20) NULL,
    `escalated_at` DATETIME(3) NULL,
    `status` ENUM('open', 'upheld', 'rejected') NOT NULL DEFAULT 'open',
    `decided_by_id` INTEGER NULL,
    `decided_role` VARCHAR(20) NULL,
    `decision_note` VARCHAR(1000) NULL,
    `decided_at` DATETIME(3) NULL,
    `purge_after` DATETIME(0) NULL,
    `open_key` VARCHAR(80) NULL,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `chat_report_open_key_key`(`open_key`),
    INDEX `chat_report_event_id_route_status_id_idx`(`event_id`, `route`, `status`, `id`),
    INDEX `chat_report_route_status_id_idx`(`route`, `status`, `id`),
    INDEX `chat_report_reporter_id_id_idx`(`reporter_id`, `id`),
    INDEX `chat_report_moderation_id_idx`(`moderation_id`),
    INDEX `chat_report_purge_after_idx`(`purge_after`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `account_suspension` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `active_user_id` INTEGER NULL,
    `reason` VARCHAR(1000) NOT NULL,
    `report_id` INTEGER NULL,
    `suspended_by` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `lifted_at` DATETIME(0) NULL,
    `lifted_by` INTEGER NULL,
    `lift_reason` VARCHAR(500) NULL,

    UNIQUE INDEX `account_suspension_active_user_id_key`(`active_user_id`),
    INDEX `account_suspension_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `chat_evidence_report_id_idx` ON `chat_evidence`(`report_id`);

-- CreateIndex
CREATE INDEX `chat_evidence_moderation_id_idx` ON `chat_evidence`(`moderation_id`);

-- AddForeignKey
ALTER TABLE `event_exclusion` ADD CONSTRAINT `event_exclusion_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `chat_report` ADD CONSTRAINT `chat_report_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

