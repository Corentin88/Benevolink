-- Lot 6c : évaluations réciproques. Migration additive : 7 tables, 5 enums, 4 valeurs
-- ajoutées à notification.kind. Aucune donnée existante modifiée ; feedback_organization
-- (ancien système) conservée telle quelle en archive.

-- AlterTable
ALTER TABLE `notification` MODIFY `kind` ENUM('application_received', 'late_withdrawal_review', 'attendance_claim_received', 'reconfirmation_answered', 'application_accepted', 'application_denied', 'waitlist_offer', 'reconfirmation_requested', 'engagement_cancelled', 'event_cancelled', 'attendance_claim_resolved', 'mission_reminder', 'waitlist_offer_reminder', 'organization_invitation', 'organization_invitation_answered', 'organization_transfer_requested', 'organization_transfer_answered', 'organization_status_changed', 'organization_verification_changed', 'badge_awarded', 'review_available', 'review_published', 'review_response_received', 'review_moderation') NOT NULL;

-- CreateTable
CREATE TABLE `review_window` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NOT NULL,
    `organization_id` INTEGER NOT NULL,
    `volunteer_id` INTEGER NULL,
    `opened_at` DATETIME(0) NOT NULL,
    `deadline_at` DATETIME(0) NOT NULL,
    `eligible` BOOLEAN NOT NULL DEFAULT true,
    `revealed_at` DATETIME(0) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `review_window_revealed_at_deadline_at_idx`(`revealed_at`, `deadline_at`),
    INDEX `review_window_organization_id_idx`(`organization_id`),
    INDEX `review_window_volunteer_id_idx`(`volunteer_id`),
    UNIQUE INDEX `review_window_event_id_volunteer_id_key`(`event_id`, `volunteer_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `review` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `window_id` INTEGER NOT NULL,
    `direction` ENUM('volunteer_review', 'organization_review') NOT NULL,
    `organization_id` INTEGER NOT NULL,
    `volunteer_id` INTEGER NULL,
    `author_id` INTEGER NULL,
    `criterion_1` TINYINT NOT NULL,
    `criterion_2` TINYINT NOT NULL,
    `criterion_3` TINYINT NOT NULL,
    `comment` TEXT NULL,
    `status` ENUM('pending', 'published', 'hidden', 'invalidated') NOT NULL DEFAULT 'pending',
    `version` INTEGER NOT NULL DEFAULT 1,
    `submitted_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,
    `published_at` DATETIME(0) NULL,
    `hidden_at` DATETIME(0) NULL,

    INDEX `review_direction_organization_id_status_idx`(`direction`, `organization_id`, `status`),
    INDEX `review_direction_volunteer_id_status_idx`(`direction`, `volunteer_id`, `status`),
    UNIQUE INDEX `review_window_id_direction_key`(`window_id`, `direction`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `review_revision` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `review_id` INTEGER NOT NULL,
    `author_id` INTEGER NULL,
    `criterion_1` TINYINT NOT NULL,
    `criterion_2` TINYINT NOT NULL,
    `criterion_3` TINYINT NOT NULL,
    `comment` TEXT NULL,
    `created_at` DATETIME(0) NOT NULL,

    INDEX `review_revision_review_id_idx`(`review_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `review_response` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `review_id` INTEGER NOT NULL,
    `author_id` INTEGER NULL,
    `body` TEXT NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `hidden_at` DATETIME(0) NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,

    UNIQUE INDEX `review_response_review_id_key`(`review_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `review_response_revision` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `response_id` INTEGER NOT NULL,
    `author_id` INTEGER NULL,
    `body` TEXT NOT NULL,
    `created_at` DATETIME(0) NOT NULL,

    INDEX `review_response_revision_response_id_idx`(`response_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `review_report` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `review_id` INTEGER NOT NULL,
    `response_id` INTEGER NULL,
    `reporter_id` INTEGER NULL,
    `reason` ENUM('inaccurate', 'abusive', 'personal_data', 'discriminatory', 'other') NOT NULL,
    `explanation` TEXT NULL,
    `status` ENUM('open', 'rejected', 'upheld') NOT NULL DEFAULT 'open',
    `open_key` VARCHAR(64) NULL,
    `decided_by_id` INTEGER NULL,
    `decision_note` VARCHAR(1000) NULL,
    `decided_at` DATETIME(0) NULL,
    `created_at` DATETIME(0) NOT NULL,

    UNIQUE INDEX `review_report_open_key_key`(`open_key`),
    INDEX `review_report_status_created_at_idx`(`status`, `created_at`),
    INDEX `review_report_review_id_idx`(`review_id`),
    INDEX `review_report_response_id_idx`(`response_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `review_moderation` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `review_id` INTEGER NOT NULL,
    `response_id` INTEGER NULL,
    `report_id` INTEGER NULL,
    `action` ENUM('hide', 'restore', 'report_rejected', 'report_upheld') NOT NULL,
    `reason` VARCHAR(1000) NOT NULL,
    `actor_id` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL,

    INDEX `review_moderation_review_id_idx`(`review_id`),
    INDEX `review_moderation_response_id_idx`(`response_id`),
    INDEX `review_moderation_report_id_idx`(`report_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `review_window` ADD CONSTRAINT `review_window_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `review_window` ADD CONSTRAINT `review_window_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `review` ADD CONSTRAINT `review_window_id_fkey` FOREIGN KEY (`window_id`) REFERENCES `review_window`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `review_revision` ADD CONSTRAINT `review_revision_review_id_fkey` FOREIGN KEY (`review_id`) REFERENCES `review`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `review_response` ADD CONSTRAINT `review_response_review_id_fkey` FOREIGN KEY (`review_id`) REFERENCES `review`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `review_response_revision` ADD CONSTRAINT `review_response_revision_response_id_fkey` FOREIGN KEY (`response_id`) REFERENCES `review_response`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `review_report` ADD CONSTRAINT `review_report_review_id_fkey` FOREIGN KEY (`review_id`) REFERENCES `review`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `review_report` ADD CONSTRAINT `review_report_response_id_fkey` FOREIGN KEY (`response_id`) REFERENCES `review_response`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `review_moderation` ADD CONSTRAINT `review_moderation_review_id_fkey` FOREIGN KEY (`review_id`) REFERENCES `review`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `review_moderation` ADD CONSTRAINT `review_moderation_response_id_fkey` FOREIGN KEY (`response_id`) REFERENCES `review_response`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `review_moderation` ADD CONSTRAINT `review_moderation_report_id_fkey` FOREIGN KEY (`report_id`) REFERENCES `review_report`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- Notes entières de 1 à 5 (défense en profondeur, validées aussi par l API)
ALTER TABLE `review` ADD CONSTRAINT `review_criteria_range` CHECK (`criterion_1` BETWEEN 1 AND 5 AND `criterion_2` BETWEEN 1 AND 5 AND `criterion_3` BETWEEN 1 AND 5);
ALTER TABLE `review_revision` ADD CONSTRAINT `review_revision_criteria_range` CHECK (`criterion_1` BETWEEN 1 AND 5 AND `criterion_2` BETWEEN 1 AND 5 AND `criterion_3` BETWEEN 1 AND 5);
