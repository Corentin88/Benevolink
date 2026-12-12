-- CreateTable
CREATE TABLE `notification` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `kind` ENUM('application_received', 'late_withdrawal_review', 'attendance_claim_received', 'reconfirmation_answered', 'application_accepted', 'application_denied', 'waitlist_offer', 'reconfirmation_requested', 'engagement_cancelled', 'event_cancelled', 'attendance_claim_resolved') NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `body` VARCHAR(500) NOT NULL,
    `link` VARCHAR(255) NOT NULL,
    `resource_type` VARCHAR(40) NOT NULL,
    `resource_id` INTEGER NOT NULL,
    `event_id` INTEGER NULL,
    `dedupe_key` VARCHAR(120) NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `read_at` DATETIME(0) NULL,

    INDEX `notification_user_id_read_at_idx`(`user_id`, `read_at`),
    INDEX `notification_user_id_id_idx`(`user_id`, `id`),
    INDEX `notification_event_id_idx`(`event_id`),
    UNIQUE INDEX `notification_user_id_dedupe_key_key`(`user_id`, `dedupe_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `notification` ADD CONSTRAINT `notification_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `notification` ADD CONSTRAINT `notification_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

