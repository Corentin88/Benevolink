-- Recette UX (2026-11-25) : logo / couverture d'association et avatar téléversés.
-- Migration additive : une table, deux clés étrangères explicites, contraintes CHECK.
-- Aucune donnée existante modifiée (les anciennes URL restent dans `media_association` et
-- `profil.profil_picture`, affichées en lecture seule).

-- CreateTable
CREATE TABLE `image_asset` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `purpose` ENUM('organization_logo', 'organization_cover', 'avatar') NOT NULL,
    `organization_id` INTEGER NULL,
    `user_id` INTEGER NULL,
    `uploader_id` INTEGER NULL,
    `storage_key` CHAR(32) NOT NULL,
    `status` ENUM('quarantined', 'available', 'rejected', 'infected', 'deleted') NOT NULL DEFAULT 'quarantined',
    `active_slot` VARCHAR(48) NULL,
    `width` INTEGER NOT NULL,
    `height` INTEGER NOT NULL,
    `variants` JSON NOT NULL,
    `size_bytes` INTEGER NOT NULL,
    `sha256` CHAR(64) NOT NULL,
    `scan_attempts` TINYINT NOT NULL DEFAULT 0,
    `next_scan_at` DATETIME(0) NULL,
    `scan_claim` VARCHAR(36) NULL,
    `rejected_reason` VARCHAR(40) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    UNIQUE INDEX `image_asset_storage_key_key`(`storage_key`),
    UNIQUE INDEX `image_asset_active_slot_key`(`active_slot`),
    INDEX `image_asset_organization_id_purpose_status_idx`(`organization_id`, `purpose`, `status`),
    INDEX `image_asset_user_id_purpose_status_idx`(`user_id`, `purpose`, `status`),
    INDEX `image_asset_status_next_scan_at_idx`(`status`, `next_scan_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `image_asset` ADD CONSTRAINT `image_asset_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `image_asset` ADD CONSTRAINT `image_asset_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- Propriétaire unique et cohérent avec l'usage ; dimensions et taille positives
ALTER TABLE `image_asset` ADD CONSTRAINT `image_asset_owner_check` CHECK (
    (`purpose` = 'avatar' AND `user_id` IS NOT NULL AND `organization_id` IS NULL)
    OR (`purpose` IN ('organization_logo', 'organization_cover') AND `organization_id` IS NOT NULL AND `user_id` IS NULL)
);
ALTER TABLE `image_asset` ADD CONSTRAINT `image_asset_size_check` CHECK (`width` > 0 AND `height` > 0 AND `size_bytes` > 0);
