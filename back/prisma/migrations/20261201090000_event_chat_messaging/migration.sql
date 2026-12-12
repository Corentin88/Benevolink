-- Lot 7b-7f (chat événementiel : messages, réactions, mentions, annonces, épinglage, lecture,
-- préférences, notifications). Migration ADDITIVE : 8 tables, 3 colonnes chat_room, 15 valeurs
-- notification.kind. Aucune donnée existante modifiée.
-- AlterTable
ALTER TABLE `chat_room` ADD COLUMN `expiry_notice_for` DATETIME(0) NULL,
    ADD COLUMN `last_message_at` DATETIME(3) NULL,
    ADD COLUMN `last_message_id` INTEGER NULL;

-- AlterTable
ALTER TABLE `notification` MODIFY `kind` ENUM('application_received', 'late_withdrawal_review', 'attendance_claim_received', 'reconfirmation_answered', 'application_accepted', 'application_denied', 'waitlist_offer', 'reconfirmation_requested', 'engagement_cancelled', 'event_cancelled', 'attendance_claim_resolved', 'mission_reminder', 'waitlist_offer_reminder', 'organization_invitation', 'organization_invitation_answered', 'organization_transfer_requested', 'organization_transfer_answered', 'organization_status_changed', 'organization_verification_changed', 'badge_awarded', 'review_available', 'review_published', 'review_response_received', 'review_moderation', 'chat_messages', 'chat_mention', 'chat_reply', 'chat_announcement', 'chat_pinned', 'chat_digest', 'chat_expiry_warning', 'event_co_organizer_designated', 'event_co_organizer_removed', 'principal_transfer_requested', 'principal_transfer_answered', 'chat_content_removed', 'chat_warning', 'chat_exclusion', 'chat_report_decision') NOT NULL;

-- CreateTable
CREATE TABLE `chat_message` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `room_id` INTEGER NOT NULL,
    `author_id` INTEGER NULL,
    `author_role` ENUM('principal', 'co_organizer', 'manager', 'volunteer') NOT NULL,
    `kind` ENUM('message', 'announcement') NOT NULL DEFAULT 'message',
    `title` VARCHAR(160) NULL,
    `body` TEXT NULL,
    `client_id` VARCHAR(36) NULL,
    `reply_to_id` INTEGER NULL,
    `mentions` JSON NULL,
    `requires_ack` BOOLEAN NOT NULL DEFAULT false,
    `attachment_count` SMALLINT NOT NULL DEFAULT 0,
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `edited_at` DATETIME(3) NULL,
    `deleted_at` DATETIME(3) NULL,
    `removed_at` DATETIME(3) NULL,
    `removed_by_id` INTEGER NULL,
    `removal_reason` VARCHAR(255) NULL,
    `first_pinned_at` DATETIME(3) NULL,

    INDEX `chat_message_room_id_id_idx`(`room_id`, `id`),
    INDEX `chat_message_room_id_kind_id_idx`(`room_id`, `kind`, `id`),
    INDEX `chat_message_author_id_idx`(`author_id`),
    UNIQUE INDEX `chat_message_room_id_author_id_client_id_key`(`room_id`, `author_id`, `client_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_message_revision` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `message_id` INTEGER NOT NULL,
    `title` VARCHAR(160) NULL,
    `body` TEXT NOT NULL,
    `replaced_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `chat_message_revision_message_id_idx`(`message_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_reaction` (
    `message_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `emoji` VARCHAR(16) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `chat_reaction_user_id_idx`(`user_id`),
    PRIMARY KEY (`message_id`, `user_id`, `emoji`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_mention` (
    `message_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `source` ENUM('user', 'task', 'all', 'reply') NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `chat_mention_user_id_idx`(`user_id`),
    PRIMARY KEY (`message_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_pin` (
    `message_id` INTEGER NOT NULL,
    `room_id` INTEGER NOT NULL,
    `pinned_by_id` INTEGER NULL,
    `pinned_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `chat_pin_room_id_pinned_at_idx`(`room_id`, `pinned_at`),
    PRIMARY KEY (`message_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_announcement_ack` (
    `message_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `acked_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `chat_announcement_ack_user_id_idx`(`user_id`),
    PRIMARY KEY (`message_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_member_state` (
    `room_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `last_read_message_id` INTEGER NOT NULL DEFAULT 0,
    `muted` BOOLEAN NOT NULL DEFAULT false,
    `digest_message_id` INTEGER NOT NULL DEFAULT 0,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `chat_member_state_user_id_idx`(`user_id`),
    PRIMARY KEY (`room_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `chat_preference` (
    `user_id` INTEGER NOT NULL,
    `hide_presence` BOOLEAN NOT NULL DEFAULT false,
    `mention_email` BOOLEAN NOT NULL DEFAULT true,
    `reply_email` BOOLEAN NOT NULL DEFAULT false,
    `digest` ENUM('never', 'hourly', 'daily', 'weekly') NOT NULL DEFAULT 'daily',
    `digest_sent_at` DATETIME(0) NULL,
    `featured_badges` JSON NULL,
    `updated_at` DATETIME(0) NOT NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `chat_room_last_message_at_idx` ON `chat_room`(`last_message_at`);

-- AddForeignKey
ALTER TABLE `chat_message` ADD CONSTRAINT `chat_message_room_id_fkey` FOREIGN KEY (`room_id`) REFERENCES `chat_room`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `chat_message` ADD CONSTRAINT `chat_message_reply_to_id_fkey` FOREIGN KEY (`reply_to_id`) REFERENCES `chat_message`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `chat_message_revision` ADD CONSTRAINT `chat_message_revision_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `chat_message`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `chat_reaction` ADD CONSTRAINT `chat_reaction_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `chat_message`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `chat_mention` ADD CONSTRAINT `chat_mention_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `chat_message`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `chat_pin` ADD CONSTRAINT `chat_pin_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `chat_message`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `chat_pin` ADD CONSTRAINT `chat_pin_room_id_fkey` FOREIGN KEY (`room_id`) REFERENCES `chat_room`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `chat_announcement_ack` ADD CONSTRAINT `chat_announcement_ack_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `chat_message`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;


-- Bornes (contrôle SQL en plus de l'API)
ALTER TABLE `chat_message` ADD CONSTRAINT `chat_message_body_length` CHECK (`body` IS NULL OR CHAR_LENGTH(`body`) <= 4000);
ALTER TABLE `chat_message` ADD CONSTRAINT `chat_message_attachment_count` CHECK (`attachment_count` >= 0);
