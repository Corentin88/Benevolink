-- Jalon 2c — Compte unique multi-activités et profils.
--
-- Impact sur l'existant :
--   * user.role : la valeur `organisator` disparaît. Les droits d'organisateur découlent désormais
--     de l'appartenance à une association (organization.user_id / organization_manager), qui est
--     conservée telle quelle. Les comptes `organisator` deviennent `volunteer` ; `admin` inchangé.
--     Les sessions émises avec l'ancien rôle sont refusées par l'AuthGuard et se renouvellent
--     d'elles-mêmes via /auth/refresh-token (nouveau rôle).
--   * user_token : type `email_change` et colonne `new_mail` (changement d'adresse confirmé avant bascule).
--   * nouvelle table user_domain (domaines d'intérêt, facultatifs), vide.
--   * aucune autre donnée modifiée ni supprimée.

-- Transformation des rôles (avant la réduction de l'énumération)
UPDATE `user` SET `role` = 'volunteer' WHERE `role` = 'organisator';

-- AlterTable
ALTER TABLE `user` MODIFY `role` ENUM('volunteer', 'admin') NOT NULL DEFAULT 'volunteer';

-- AlterTable
ALTER TABLE `user_token` ADD COLUMN `new_mail` VARCHAR(100) NULL,
    MODIFY `type` ENUM('email_verification', 'password_reset', 'email_change') NOT NULL;

-- CreateTable
CREATE TABLE `user_domain` (
    `user_id` INTEGER NOT NULL,
    `domain_name` VARCHAR(100) NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `user_domain_domain_name_idx`(`domain_name`),
    PRIMARY KEY (`user_id`, `domain_name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_domain` ADD CONSTRAINT `user_domain_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_domain` ADD CONSTRAINT `user_domain_domain_name_fkey` FOREIGN KEY (`domain_name`) REFERENCES `domain`(`name`) ON DELETE CASCADE ON UPDATE CASCADE;