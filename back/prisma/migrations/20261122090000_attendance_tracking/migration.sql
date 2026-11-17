-- Lot 4c : suivi des participations (pointages en ajout seul, corrections tracées), demandes
-- du bénévole (justification / correction) avec justificatif privé réutilisant withdrawal_attachment,
-- événements de karma « participation » sans doublon par affectation. Aucune donnée existante modifiée.

-- AlterTable
ALTER TABLE `karma_event` ADD COLUMN `attendance_id` INTEGER NULL,
    MODIFY `kind` ENUM('late_withdrawal', 'no_show', 'late_replacement', 'participation') NOT NULL;

-- AlterTable
ALTER TABLE `withdrawal_attachment` ADD COLUMN `claim_id` INTEGER NULL,
    MODIFY `withdrawal_id` INTEGER NULL;

-- CreateTable
CREATE TABLE `attendance_record` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `assignment_id` INTEGER NOT NULL,
    `outcome` ENUM('present', 'partial', 'absent') NOT NULL,
    `absence_status` ENUM('pending', 'justified', 'unjustified') NULL,
    `minutes_worked` INTEGER NULL,
    `note` VARCHAR(1000) NULL,
    `recorded_by_id` INTEGER NULL,
    `recorded_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `correction_of_id` INTEGER NULL,
    `correction_reason` VARCHAR(500) NULL,
    `superseded_at` DATETIME(0) NULL,
    `active_assignment_id` INTEGER NULL,

    UNIQUE INDEX `attendance_record_correction_of_id_key`(`correction_of_id`),
    UNIQUE INDEX `attendance_record_active_assignment_id_key`(`active_assignment_id`),
    INDEX `attendance_record_assignment_id_recorded_at_idx`(`assignment_id`, `recorded_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attendance_claim` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `record_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `kind` ENUM('justification', 'correction') NOT NULL,
    `message` VARCHAR(1000) NULL,
    `status` ENUM('open', 'accepted', 'rejected') NOT NULL DEFAULT 'open',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `resolved_by_id` INTEGER NULL,
    `resolved_at` DATETIME(0) NULL,
    `resolution_note` VARCHAR(1000) NULL,

    INDEX `attendance_claim_record_id_status_idx`(`record_id`, `status`),
    INDEX `attendance_claim_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `karma_event_attendance_id_idx` ON `karma_event`(`attendance_id`);

-- CreateIndex
CREATE UNIQUE INDEX `karma_event_assignment_id_kind_key` ON `karma_event`(`assignment_id`, `kind`);

-- CreateIndex
CREATE UNIQUE INDEX `withdrawal_attachment_claim_id_key` ON `withdrawal_attachment`(`claim_id`);

-- AddForeignKey
ALTER TABLE `withdrawal_attachment` ADD CONSTRAINT `withdrawal_attachment_claim_id_fkey` FOREIGN KEY (`claim_id`) REFERENCES `attendance_claim`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_event` ADD CONSTRAINT `karma_event_attendance_id_fkey` FOREIGN KEY (`attendance_id`) REFERENCES `attendance_record`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_record` ADD CONSTRAINT `attendance_record_assignment_id_fkey` FOREIGN KEY (`assignment_id`) REFERENCES `task_assign`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_record` ADD CONSTRAINT `attendance_record_recorded_by_id_fkey` FOREIGN KEY (`recorded_by_id`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_record` ADD CONSTRAINT `attendance_record_correction_of_id_fkey` FOREIGN KEY (`correction_of_id`) REFERENCES `attendance_record`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_claim` ADD CONSTRAINT `attendance_claim_record_id_fkey` FOREIGN KEY (`record_id`) REFERENCES `attendance_record`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_claim` ADD CONSTRAINT `attendance_claim_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `attendance_claim` ADD CONSTRAINT `attendance_claim_resolved_by_id_fkey` FOREIGN KEY (`resolved_by_id`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;


-- Un justificatif est rattaché à un désistement OU à une demande, jamais aux deux ni à aucun
ALTER TABLE `withdrawal_attachment` ADD CONSTRAINT `withdrawal_attachment_owner_chk` CHECK ((`withdrawal_id` IS NULL) <> (`claim_id` IS NULL));
