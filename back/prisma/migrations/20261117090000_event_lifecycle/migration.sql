-- Jalon 3a — cycle de vie explicite des événements (BL-EVT-02, 04, 05, 06, 07).
--
-- L'ancien couple (`is_publish`, `status` end|pending|in_progress) est remplacé par un statut
-- unique : draft | published | in_progress | end | cancelled. Conversion sans perte :
--   is_publish = 0                 → draft (jamais exposé publiquement)
--   is_publish = 1, pending        → published
--   is_publish = 1, in_progress    → in_progress
--   is_publish = 1, end            → end (closed_at = end prévu, sinon updated_at)
-- Les événements publiés dont la fin est passée sont clôturés ensuite par l'application
-- (transition automatique historisée), pas par cette migration.

-- 1. Enum élargi (anciennes et nouvelles valeurs) pour convertir les lignes existantes
ALTER TABLE `event`
    MODIFY `status` ENUM('end', 'pending', 'in_progress', 'draft', 'published', 'cancelled') NOT NULL,
    ADD COLUMN `timezone` VARCHAR(64) NOT NULL DEFAULT 'Europe/Paris',
    ADD COLUMN `published_at` DATETIME(0) NULL,
    ADD COLUMN `cancelled_at` DATETIME(0) NULL,
    ADD COLUMN `cancellation_reason` TEXT NULL,
    ADD COLUMN `closed_at` DATETIME(0) NULL;

-- 2. Conversion (updated_at conservé : ce n'est pas une modification par un utilisateur)
UPDATE `event` SET `status` = 'draft', `updated_at` = `updated_at` WHERE `is_publish` = 0;
UPDATE `event` SET `status` = 'published', `updated_at` = `updated_at` WHERE `is_publish` = 1 AND `status` = 'pending';
UPDATE `event` SET `closed_at` = COALESCE(`end`, `updated_at`), `updated_at` = `updated_at`
    WHERE `is_publish` = 1 AND `status` = 'end';

-- 3. Enum définitif et suppression de l'ancien indicateur de publication
ALTER TABLE `event`
    MODIFY `status` ENUM('draft', 'published', 'in_progress', 'end', 'cancelled') NOT NULL DEFAULT 'draft',
    DROP COLUMN `is_publish`;

-- 4. Candidatures closes par l'annulation d'un événement (historique conservé)
ALTER TABLE `user_apply_task` MODIFY `state` ENUM('accept', 'in_progress', 'denied', 'cancelled') NOT NULL;

-- 5. Historique des transitions de statut
CREATE TABLE `event_status_history` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NOT NULL,
    `from_status` ENUM('draft', 'published', 'in_progress', 'end', 'cancelled') NULL,
    `to_status` ENUM('draft', 'published', 'in_progress', 'end', 'cancelled') NOT NULL,
    `reason` TEXT NULL,
    `user_id` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `event_status_history_event_id_created_at_idx`(`event_id`, `created_at`),
    INDEX `event_status_history_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `event_status_history` ADD CONSTRAINT `event_status_history_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE `event_status_history` ADD CONSTRAINT `event_status_history_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
