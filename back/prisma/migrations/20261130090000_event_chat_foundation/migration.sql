-- Lot 7a : socle du chat événementiel et rôles événementiels. Migration additive : 2 colonnes
-- (principal nullable, indicateur de délégation à false), 3 tables (salons, co-organisateurs,
-- transferts de la responsabilité principale).
-- Écritures de données : un salon par événement existant, organisateur principal renseigné
-- (créateur historisé du brouillon, sinon propriétaire de l'association, non délégué). Aucune autre table
-- modifiée ; aucune affectation, candidature ni statut d'événement touché.

-- AlterTable
ALTER TABLE `event` ADD COLUMN `principal_organizer_id` INTEGER NULL;

-- CreateTable
CREATE TABLE `chat_room` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `chat_room_event_id_key`(`event_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `event_co_organizer` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `active_user_id` INTEGER NULL,
    `designated_by_id` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `removed_at` DATETIME(0) NULL,
    `removed_by_id` INTEGER NULL,
    `removal_reason` VARCHAR(255) NULL,

    INDEX `event_co_organizer_user_id_removed_at_idx`(`user_id`, `removed_at`),
    INDEX `event_co_organizer_event_id_created_at_idx`(`event_id`, `created_at`),
    UNIQUE INDEX `event_co_organizer_event_id_active_user_id_key`(`event_id`, `active_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `event_principal_organizer_id_idx` ON `event`(`principal_organizer_id`);

-- AddForeignKey
ALTER TABLE `chat_room` ADD CONSTRAINT `chat_room_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `event_co_organizer` ADD CONSTRAINT `event_co_organizer_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;


-- AlterTable
ALTER TABLE `event` ADD COLUMN `principal_delegated` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `event_principal_transfer` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `event_id` INTEGER NOT NULL,
    `from_user_id` INTEGER NULL,
    `to_user_id` INTEGER NULL,
    `status` ENUM('pending', 'accepted', 'declined', 'cancelled', 'superseded') NOT NULL DEFAULT 'pending',
    `open_event_id` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `responded_at` DATETIME(0) NULL,

    UNIQUE INDEX `event_principal_transfer_open_event_id_key`(`open_event_id`),
    INDEX `event_principal_transfer_event_id_created_at_idx`(`event_id`, `created_at`),
    INDEX `event_principal_transfer_to_user_id_status_idx`(`to_user_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `event_principal_transfer` ADD CONSTRAINT `event_principal_transfer_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- Organisateur principal des événements existants : créateur du brouillon (première ligne
-- d'historique sans statut d'origine), à défaut propriétaire de l'association.
UPDATE `event` e
SET e.`principal_organizer_id` = COALESCE(
    (SELECT h.`user_id` FROM `event_status_history` h
     WHERE h.`event_id` = e.`id` AND h.`from_status` IS NULL AND h.`user_id` IS NOT NULL
     ORDER BY h.`created_at`, h.`id` LIMIT 1),
    (SELECT o.`user_id` FROM `organization` o WHERE o.`id` = e.`organization_id`)
)
WHERE e.`principal_organizer_id` IS NULL;

-- Un salon par événement existant
INSERT INTO `chat_room` (`event_id`, `created_at`)
SELECT e.`id`, e.`created_at` FROM `event` e
WHERE NOT EXISTS (SELECT 1 FROM `chat_room` r WHERE r.`event_id` = e.`id`);
