-- Jalon 2a — Associations : statut, vérification, gestionnaires, invitations, transferts de propriété.
--
-- Impact sur l'existant :
--   * organization.is_public est remplacé par organization.status :
--       is_public = true  -> status = 'active'
--       is_public = false -> status = 'archived', archived_at = updated_at
--   * toutes les associations existantes sont 'unverified'.
--   * aucune donnée supprimée hormis la colonne is_public (après backfill).

-- 1. Nouvelles colonnes (avec valeurs par défaut)
ALTER TABLE `organization`
    ADD COLUMN `status` ENUM('active', 'archived', 'suspended') NOT NULL DEFAULT 'active',
    ADD COLUMN `verification` ENUM('unverified', 'verified') NOT NULL DEFAULT 'unverified',
    ADD COLUMN `verified_at` DATETIME(0) NULL,
    ADD COLUMN `archived_at` DATETIME(0) NULL,
    ADD COLUMN `suspended_at` DATETIME(0) NULL,
    ADD COLUMN `suspension_reason` TEXT NULL;

-- 2. Backfill : les associations non publiques deviennent archivées
UPDATE `organization`
SET `status` = 'archived', `archived_at` = `updated_at`
WHERE `is_public` = false;

-- 3. Suppression de l'ancienne colonne
ALTER TABLE `organization` DROP COLUMN `is_public`;

-- CreateIndex
CREATE INDEX `organization_status_idx` ON `organization`(`status`);

-- CreateTable
CREATE TABLE `organization_manager` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `organization_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `organization_manager_user_id_idx`(`user_id`),
    UNIQUE INDEX `organization_manager_organization_id_user_id_key`(`organization_id`, `user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `organization_invitation` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `organization_id` INTEGER NOT NULL,
    `mail` VARCHAR(100) NOT NULL,
    `invited_by_id` INTEGER NOT NULL,
    `expires_at` DATETIME(0) NOT NULL,
    `accepted_at` DATETIME(0) NULL,
    `declined_at` DATETIME(0) NULL,
    `revoked_at` DATETIME(0) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `organization_invitation_organization_id_idx`(`organization_id`),
    INDEX `organization_invitation_mail_idx`(`mail`),
    INDEX `organization_invitation_invited_by_id_idx`(`invited_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `organization_ownership_transfer` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `organization_id` INTEGER NOT NULL,
    `from_user_id` INTEGER NOT NULL,
    `to_user_id` INTEGER NOT NULL,
    `status` ENUM('pending', 'accepted', 'declined', 'cancelled') NOT NULL DEFAULT 'pending',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `decided_at` DATETIME(0) NULL,

    INDEX `organization_ownership_transfer_organization_id_status_idx`(`organization_id`, `status`),
    INDEX `organization_ownership_transfer_from_user_id_idx`(`from_user_id`),
    INDEX `organization_ownership_transfer_to_user_id_status_idx`(`to_user_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `organization_manager` ADD CONSTRAINT `organization_manager_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `organization_manager` ADD CONSTRAINT `organization_manager_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `organization_invitation` ADD CONSTRAINT `organization_invitation_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `organization_invitation` ADD CONSTRAINT `organization_invitation_invited_by_id_fkey` FOREIGN KEY (`invited_by_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `organization_ownership_transfer` ADD CONSTRAINT `organization_ownership_transfer_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `organization_ownership_transfer` ADD CONSTRAINT `organization_ownership_transfer_from_user_id_fkey` FOREIGN KEY (`from_user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `organization_ownership_transfer` ADD CONSTRAINT `organization_ownership_transfer_to_user_id_fkey` FOREIGN KEY (`to_user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
