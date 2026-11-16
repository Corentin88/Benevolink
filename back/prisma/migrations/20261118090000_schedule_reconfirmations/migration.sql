-- Jalon 3c : reports, reconfirmations, compétences recherchées issues du catalogue.
-- Non destructive : aucune ligne supprimée ; `task_skill_category` conservée en archive.
--  1. task_assign : clé technique `id` (plusieurs créneaux d'une même tâche, BL-TASK-03) et statut
--     d'affectation (BL-CAND-05) ; les 25 affectations existantes deviennent `active`.
--  2. schedule_change : historique des changements de dates / horaires (BL-EVT-03).
--  3. assignment_reconfirmation : reconfirmations individuelles (REC-08).
--  4. task_skill : compétences recherchées = compétences `approved` du catalogue ; conversion
--     explicite des anciennes catégories dont le nom correspond exactement (collation insensible
--     à la casse et aux accents) à une compétence publiée. Les autres restent en archive.

-- 1. task_assign : index de remplacement AVANT le retrait de l'unicité (la FK task_id reste couverte)
CREATE INDEX `task_assign_task_id_user_id_idx` ON `task_assign`(`task_id`, `user_id`);
DROP INDEX `TASK_ASSIGN_index_0` ON `task_assign`;
ALTER TABLE `task_assign` DROP PRIMARY KEY,
    ADD COLUMN `id` INTEGER NOT NULL AUTO_INCREMENT FIRST,
    ADD COLUMN `status` ENUM('active', 'change_pending', 'cancellation_requested', 'cancelled', 'completed', 'no_show') NOT NULL DEFAULT 'active' AFTER `user_id`,
    ADD COLUMN `cancelled_at` DATETIME(0) NULL AFTER `status`,
    ADD COLUMN `cancel_reason` VARCHAR(255) NULL AFTER `cancelled_at`,
    ADD PRIMARY KEY (`id`);
CREATE INDEX `task_assign_user_id_status_idx` ON `task_assign`(`user_id`, `status`);
CREATE INDEX `task_assign_slot_id_user_id_idx` ON `task_assign`(`slot_id`, `user_id`);

-- CreateTable
CREATE TABLE `schedule_change` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NOT NULL,
    `slot_id` INTEGER NULL,
    `scope` ENUM('event', 'slot') NOT NULL,
    `kind` ENUM('dates', 'cancellation', 'closure', 'reopening') NOT NULL DEFAULT 'dates',
    `old_start` DATETIME(0) NULL,
    `old_end` DATETIME(0) NULL,
    `new_start` DATETIME(0) NULL,
    `new_end` DATETIME(0) NULL,
    `reason` TEXT NULL,
    `requires_reconfirmation` BOOLEAN NOT NULL DEFAULT false,
    `user_id` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `schedule_change_event_id_created_at_idx`(`event_id`, `created_at`),
    INDEX `schedule_change_slot_id_idx`(`slot_id`),
    INDEX `schedule_change_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `assignment_reconfirmation` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `change_id` INTEGER NOT NULL,
    `assignment_id` INTEGER NULL,
    `application_id` INTEGER NULL,
    `user_id` INTEGER NOT NULL,
    `slot_id` INTEGER NOT NULL,
    `previous_start` DATETIME(0) NOT NULL,
    `previous_end` DATETIME(0) NOT NULL,
    `proposed_start` DATETIME(0) NOT NULL,
    `proposed_end` DATETIME(0) NOT NULL,
    `status` ENUM('pending', 'accepted', 'refused', 'expired', 'superseded', 'cancelled') NOT NULL DEFAULT 'pending',
    `respond_before` DATETIME(0) NOT NULL,
    `responded_at` DATETIME(0) NULL,
    `response_note` VARCHAR(255) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `assignment_reconfirmation_user_id_status_idx`(`user_id`, `status`),
    INDEX `assignment_reconfirmation_slot_id_status_idx`(`slot_id`, `status`),
    INDEX `assignment_reconfirmation_status_respond_before_idx`(`status`, `respond_before`),
    INDEX `assignment_reconfirmation_assignment_id_idx`(`assignment_id`),
    INDEX `assignment_reconfirmation_application_id_idx`(`application_id`),
    INDEX `assignment_reconfirmation_change_id_idx`(`change_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_skill` (
    `task_id` INTEGER NOT NULL,
    `skill_name` VARCHAR(100) NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `task_skill_skill_name_idx`(`skill_name`),
    PRIMARY KEY (`task_id`, `skill_name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;


ALTER TABLE `schedule_change` ADD CONSTRAINT `schedule_change_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE `schedule_change` ADD CONSTRAINT `schedule_change_slot_id_fkey` FOREIGN KEY (`slot_id`) REFERENCES `task_slot`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE `schedule_change` ADD CONSTRAINT `schedule_change_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE `assignment_reconfirmation` ADD CONSTRAINT `assignment_reconfirmation_change_id_fkey` FOREIGN KEY (`change_id`) REFERENCES `schedule_change`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE `assignment_reconfirmation` ADD CONSTRAINT `assignment_reconfirmation_assignment_id_fkey` FOREIGN KEY (`assignment_id`) REFERENCES `task_assign`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE `assignment_reconfirmation` ADD CONSTRAINT `assignment_reconfirmation_application_id_fkey` FOREIGN KEY (`application_id`) REFERENCES `user_apply_task`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE `assignment_reconfirmation` ADD CONSTRAINT `assignment_reconfirmation_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `assignment_reconfirmation` ADD CONSTRAINT `assignment_reconfirmation_slot_id_fkey` FOREIGN KEY (`slot_id`) REFERENCES `task_slot`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE `task_skill` ADD CONSTRAINT `task_skill_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `task`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE `task_skill` ADD CONSTRAINT `task_skill_skill_name_fkey` FOREIGN KEY (`skill_name`) REFERENCES `skill`(`name`) ON DELETE NO ACTION ON UPDATE CASCADE;

-- 4. Conversion explicite catégories → compétences publiées (correspondance exacte de nom)
INSERT INTO `task_skill` (`task_id`, `skill_name`, `created_at`)
SELECT DISTINCT tsc.`task_id`, s.`name`, CURRENT_TIMESTAMP(0)
FROM `task_skill_category` tsc
JOIN `skill` s ON s.`name` = tsc.`skill_CATEGORY_NAME` AND s.`status` = 'approved';
