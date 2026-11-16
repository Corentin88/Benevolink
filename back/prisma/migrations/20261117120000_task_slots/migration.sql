-- Jalon 3b — créneaux de tâches personnalisables (BL-TASK-01..03).
--
-- Nouveau modèle : `task_slot` (horaires libres en UTC, capacité, statut, verrou optimiste),
-- affectations (`task_assign`) et candidatures (`user_apply_task`) rattachées à un créneau.
--
-- Conversion des données existantes, sans perte :
--   * chaque tâche reçoit UN créneau couvrant sa période réelle (task.start → task.end) avec
--     sa capacité (task.number_of_volunteer) : ce sont les seuls horaires fiables enregistrés ;
--   * l'ancien JSON `slot_task` (dates + matin / après-midi / soir, souvent incohérent avec les
--     horaires de la tâche) n'est pas interprété : il reste intact, en archive lecture seule ;
--   * statut du créneau : `cancelled` si la tâche ou l'événement est annulé, `closed` si la
--     période enregistrée est vide (fin = début), sinon `open` ;
--   * chaque affectation et candidature existante est rattachée au créneau de sa tâche.
-- Aucune ligne existante n'est supprimée ; horodatages `updated_at` conservés.

ALTER TABLE `task` ADD COLUMN `version` INTEGER NOT NULL DEFAULT 0;
ALTER TABLE `task_assign` ADD COLUMN `slot_id` INTEGER NULL;
ALTER TABLE `user_apply_task` ADD COLUMN `slot_id` INTEGER NULL;

CREATE TABLE `task_slot` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `task_id` INTEGER NOT NULL,
    `start` DATETIME(0) NOT NULL,
    `end` DATETIME(0) NOT NULL,
    `capacity` INTEGER NOT NULL,
    `status` ENUM('open', 'closed', 'cancelled') NOT NULL DEFAULT 'open',
    `version` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `task_slot_task_id_start_idx`(`task_id`, `start`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE INDEX `task_assign_slot_id_idx` ON `task_assign`(`slot_id`);
CREATE INDEX `user_apply_task_slot_id_idx` ON `user_apply_task`(`slot_id`);

ALTER TABLE `task_slot` ADD CONSTRAINT `task_slot_task_id_fkey` FOREIGN KEY (`task_id`) REFERENCES `task`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE `task_assign` ADD CONSTRAINT `task_assign_slot_id_fkey` FOREIGN KEY (`slot_id`) REFERENCES `task_slot`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE `user_apply_task` ADD CONSTRAINT `user_apply_task_slot_id_fkey` FOREIGN KEY (`slot_id`) REFERENCES `task_slot`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Conversion : un créneau par tâche existante
INSERT INTO `task_slot` (`task_id`, `start`, `end`, `capacity`, `status`, `created_at`, `updated_at`)
SELECT t.`id`, t.`start`, t.`end`, t.`number_of_volunteer`,
       CASE
         WHEN t.`status` = 'canceled' OR e.`status` = 'cancelled' THEN 'cancelled'
         WHEN t.`end` <= t.`start` THEN 'closed'
         ELSE 'open'
       END,
       t.`created_at`, t.`updated_at`
FROM `task` t
JOIN `event` e ON e.`id` = t.`event_id`;

UPDATE `task_assign` ta
JOIN `task_slot` s ON s.`task_id` = ta.`task_id`
SET ta.`slot_id` = s.`id`, ta.`updated_at` = ta.`updated_at`;

UPDATE `user_apply_task` ua
JOIN `task_slot` s ON s.`task_id` = ua.`task_id`
SET ua.`slot_id` = s.`id`, ua.`updated_at` = ua.`updated_at`;
