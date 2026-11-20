-- Lot 7g (pièces jointes du chat et antivirus). Migration ADDITIVE : 2 tables (chat_attachment,
-- chat_evidence), 4 colonnes withdrawal_attachment, 1 valeur notification.kind.
-- Seule écriture sur des lignes existantes : justificatifs déjà déposés marqués « legacy » (jamais
-- analysés rétroactivement, accès inchangé) ; les nouveaux dépôts passent en quarantaine.
-- AlterTable
ALTER TABLE `notification` MODIFY `kind` ENUM('application_received', 'late_withdrawal_review', 'attendance_claim_received', 'reconfirmation_answered', 'application_accepted', 'application_denied', 'waitlist_offer', 'reconfirmation_requested', 'engagement_cancelled', 'event_cancelled', 'attendance_claim_resolved', 'mission_reminder', 'waitlist_offer_reminder', 'organization_invitation', 'organization_invitation_answered', 'organization_transfer_requested', 'organization_transfer_answered', 'organization_status_changed', 'organization_verification_changed', 'badge_awarded', 'review_available', 'review_published', 'review_response_received', 'review_moderation', 'chat_messages', 'chat_mention', 'chat_reply', 'chat_announcement', 'chat_pinned', 'chat_digest', 'chat_expiry_warning', 'event_co_organizer_designated', 'event_co_organizer_removed', 'principal_transfer_requested', 'principal_transfer_answered', 'chat_content_removed', 'chat_warning', 'chat_exclusion', 'chat_report_decision', 'attachment_rejected') NOT NULL;

-- AlterTable
ALTER TABLE `withdrawal_attachment` ADD COLUMN `next_scan_at` DATETIME(0) NULL,
    ADD COLUMN `scan_attempts` TINYINT NOT NULL DEFAULT 0,
    ADD COLUMN `scan_status` ENUM('legacy', 'pending', 'clean', 'infected', 'failed') NOT NULL DEFAULT 'pending',
    ADD COLUMN `scanned_at` DATETIME(0) NULL;

-- CreateTable
CREATE TABLE `chat_attachment` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `room_id` INTEGER NOT NULL,
    `message_id` INTEGER NULL,
    `uploader_id` INTEGER NULL,
    `uploader_team` BOOLEAN NOT NULL,
    `storage_key` CHAR(32) NOT NULL,
    `original_name` VARCHAR(180) NOT NULL,
    `extension` VARCHAR(8) NOT NULL,
    `mime` VARCHAR(100) NOT NULL,
    `kind` ENUM('image', 'pdf', 'document', 'spreadsheet', 'presentation', 'text') NOT NULL,
    `size_bytes` INTEGER NOT NULL,
    `sha256` CHAR(64) NULL,
    `width` SMALLINT NULL,
    `height` SMALLINT NULL,
    `status` ENUM('reserved', 'quarantined', 'available', 'rejected', 'infected', 'deleted', 'expired') NOT NULL DEFAULT 'reserved',
    `reject_reason` VARCHAR(40) NULL,
    `scan_attempts` TINYINT NOT NULL DEFAULT 0,
    `next_scan_at` DATETIME(0) NULL,
    `scan_claim` VARCHAR(36) NULL,
    `scan_locked_until` DATETIME(0) NULL,
    `scanned_at` DATETIME(0) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `available_at` DATETIME(0) NULL,
    `deleted_at` DATETIME(0) NULL,
    `evidence_hold` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `chat_attachment_storage_key_key`(`storage_key`),
    INDEX `chat_attachment_room_id_status_id_idx`(`room_id`, `status`, `id`),
    INDEX `chat_attachment_message_id_idx`(`message_id`),
    INDEX `chat_attachment_uploader_id_created_at_idx`(`uploader_id`, `created_at`),
    INDEX `chat_attachment_status_next_scan_at_idx`(`status`, `next_scan_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_evidence` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NULL,
    `message_id` INTEGER NULL,
    `attachment_id` INTEGER NULL,
    `storage_key` CHAR(32) NULL,
    `sha256` CHAR(64) NULL,
    `mime` VARCHAR(100) NULL,
    `size_bytes` INTEGER NULL,
    `body` TEXT NULL,
    `reason` VARCHAR(60) NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `release_after` DATETIME(0) NULL,
    `released_at` DATETIME(0) NULL,

    UNIQUE INDEX `chat_evidence_storage_key_key`(`storage_key`),
    INDEX `chat_evidence_release_after_released_at_idx`(`release_after`, `released_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `withdrawal_attachment_scan_status_next_scan_at_idx` ON `withdrawal_attachment`(`scan_status`, `next_scan_at`);

-- AddForeignKey
ALTER TABLE `chat_attachment` ADD CONSTRAINT `chat_attachment_room_id_fkey` FOREIGN KEY (`room_id`) REFERENCES `chat_room`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `chat_attachment` ADD CONSTRAINT `chat_attachment_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `chat_message`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;


-- Justificatifs antérieurs au 7g : hors file d'analyse
UPDATE `withdrawal_attachment` SET `scan_status` = 'legacy';

-- Bornes
ALTER TABLE `chat_attachment` ADD CONSTRAINT `chat_attachment_size` CHECK (`size_bytes` >= 0);
