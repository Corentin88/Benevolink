-- Lot 4a : candidatures, liste d'attente, désistements, événements de karma.
-- Non destructive : colonnes et tables ajoutées ; nouvelles valeurs d'enum ajoutées en fin.
--  - active_slot_id (task_assign, user_apply_task) : unicité en base d'un engagement / d'une
--    candidature active par (bénévole, créneau). Rempli ci-dessous pour les lignes existantes
--    (affectations non annulées, candidatures accept / in_progress) AVANT les index uniques.
--  - waitlist_offer, assignment_withdrawal, withdrawal_attachment, karma_event : nouvelles tables.

-- AlterTable
ALTER TABLE `task_assign` ADD COLUMN `active_slot_id` INTEGER NULL;

-- AlterTable
ALTER TABLE `user_apply_task` ADD COLUMN `active_slot_id` INTEGER NULL,
    ADD COLUMN `decided_at` DATETIME(0) NULL,
    ADD COLUMN `message` VARCHAR(500) NULL,
    ADD COLUMN `waitlisted_at` DATETIME(0) NULL,
    ADD COLUMN `withdrawn_at` DATETIME(0) NULL,
    MODIFY `state` ENUM('accept', 'in_progress', 'denied', 'cancelled', 'waitlisted', 'withdrawn') NOT NULL;

-- CreateTable
CREATE TABLE `waitlist_offer` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `application_id` INTEGER NOT NULL,
    `slot_id` INTEGER NOT NULL,
    `status` ENUM('pending', 'accepted', 'declined', 'expired', 'cancelled') NOT NULL DEFAULT 'pending',
    `offered_by_id` INTEGER NULL,
    `offered_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `expires_at` DATETIME(0) NOT NULL,
    `responded_at` DATETIME(0) NULL,

    INDEX `waitlist_offer_slot_id_status_idx`(`slot_id`, `status`),
    INDEX `waitlist_offer_application_id_status_idx`(`application_id`, `status`),
    INDEX `waitlist_offer_status_expires_at_idx`(`status`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `assignment_withdrawal` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `assignment_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `slot_id` INTEGER NOT NULL,
    `withdrawn_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `hours_before` INTEGER NOT NULL,
    `late` BOOLEAN NOT NULL,
    `reason` VARCHAR(1000) NULL,
    `status` ENUM('not_required', 'pending_review', 'justified', 'unjustified') NOT NULL,
    `reviewed_by_id` INTEGER NULL,
    `reviewed_at` DATETIME(0) NULL,
    `review_note` VARCHAR(1000) NULL,
    `penalty_applicable` BOOLEAN NULL,

    UNIQUE INDEX `assignment_withdrawal_assignment_id_key`(`assignment_id`),
    INDEX `assignment_withdrawal_user_id_withdrawn_at_idx`(`user_id`, `withdrawn_at`),
    INDEX `assignment_withdrawal_slot_id_idx`(`slot_id`),
    INDEX `assignment_withdrawal_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `withdrawal_attachment` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `withdrawal_id` INTEGER NOT NULL,
    `file_name` VARCHAR(150) NOT NULL,
    `mime_type` VARCHAR(100) NOT NULL,
    `size` INTEGER NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `data` MEDIUMBLOB NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `purge_after` DATETIME(0) NOT NULL,
    `purged_at` DATETIME(0) NULL,

    UNIQUE INDEX `withdrawal_attachment_withdrawal_id_key`(`withdrawal_id`),
    INDEX `withdrawal_attachment_purge_after_purged_at_idx`(`purge_after`, `purged_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `karma_event` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `kind` ENUM('late_withdrawal', 'no_show', 'late_replacement') NOT NULL,
    `status` ENUM('pending', 'confirmed', 'dismissed') NOT NULL DEFAULT 'pending',
    `slot_id` INTEGER NOT NULL,
    `assignment_id` INTEGER NULL,
    `withdrawal_id` INTEGER NULL,
    `offer_id` INTEGER NULL,
    `note` VARCHAR(500) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `decided_by_id` INTEGER NULL,
    `decided_at` DATETIME(0) NULL,

    INDEX `karma_event_user_id_created_at_idx`(`user_id`, `created_at`),
    INDEX `karma_event_kind_status_idx`(`kind`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Remplissage des clés d'unicité (lignes existantes)
UPDATE `task_assign` SET `active_slot_id` = `slot_id` WHERE `status` <> 'cancelled' AND `slot_id` IS NOT NULL;
UPDATE `user_apply_task` SET `active_slot_id` = `slot_id` WHERE `state` IN ('accept', 'in_progress') AND `slot_id` IS NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX `task_assign_user_id_active_slot_id_key` ON `task_assign`(`user_id`, `active_slot_id`);

-- CreateIndex
CREATE UNIQUE INDEX `user_apply_task_user_id_active_slot_id_key` ON `user_apply_task`(`user_id`, `active_slot_id`);

-- AddForeignKey
ALTER TABLE `waitlist_offer` ADD CONSTRAINT `waitlist_offer_application_id_fkey` FOREIGN KEY (`application_id`) REFERENCES `user_apply_task`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `waitlist_offer` ADD CONSTRAINT `waitlist_offer_slot_id_fkey` FOREIGN KEY (`slot_id`) REFERENCES `task_slot`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `waitlist_offer` ADD CONSTRAINT `waitlist_offer_offered_by_id_fkey` FOREIGN KEY (`offered_by_id`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `assignment_withdrawal` ADD CONSTRAINT `assignment_withdrawal_assignment_id_fkey` FOREIGN KEY (`assignment_id`) REFERENCES `task_assign`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `assignment_withdrawal` ADD CONSTRAINT `assignment_withdrawal_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `assignment_withdrawal` ADD CONSTRAINT `assignment_withdrawal_slot_id_fkey` FOREIGN KEY (`slot_id`) REFERENCES `task_slot`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `assignment_withdrawal` ADD CONSTRAINT `assignment_withdrawal_reviewed_by_id_fkey` FOREIGN KEY (`reviewed_by_id`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `withdrawal_attachment` ADD CONSTRAINT `withdrawal_attachment_withdrawal_id_fkey` FOREIGN KEY (`withdrawal_id`) REFERENCES `assignment_withdrawal`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_event` ADD CONSTRAINT `karma_event_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_event` ADD CONSTRAINT `karma_event_slot_id_fkey` FOREIGN KEY (`slot_id`) REFERENCES `task_slot`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_event` ADD CONSTRAINT `karma_event_assignment_id_fkey` FOREIGN KEY (`assignment_id`) REFERENCES `task_assign`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_event` ADD CONSTRAINT `karma_event_withdrawal_id_fkey` FOREIGN KEY (`withdrawal_id`) REFERENCES `assignment_withdrawal`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_event` ADD CONSTRAINT `karma_event_offer_id_fkey` FOREIGN KEY (`offer_id`) REFERENCES `waitlist_offer`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_event` ADD CONSTRAINT `karma_event_decided_by_id_fkey` FOREIGN KEY (`decided_by_id`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
