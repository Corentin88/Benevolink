-- Jalon 2b — Sécurité des comptes : vérification de l'adresse e-mail et jetons à usage unique.
--
-- Impact sur l'existant :
--   * user.email_verified_at (nullable) est ajouté ; les comptes existants sont considérés
--     vérifiés (email_verified_at = created_at) pour ne pas restreindre leur accès.
--   * nouvelle table user_token (empreintes SHA-256 des jetons envoyés par e-mail),
--     supprimée en cascade avec le compte.
--   * aucune donnée supprimée ni modifiée hormis le backfill ci-dessus.

-- AlterTable
ALTER TABLE `user` ADD COLUMN `email_verified_at` DATETIME(0) NULL;

-- Backfill : comptes existants considérés vérifiés
UPDATE `user` SET `email_verified_at` = `created_at` WHERE `email_verified_at` IS NULL;

-- CreateTable
CREATE TABLE `user_token` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `type` ENUM('email_verification', 'password_reset') NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(0) NOT NULL,
    `used_at` DATETIME(0) NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `user_token_token_hash_key`(`token_hash`),
    INDEX `user_token_user_id_type_idx`(`user_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_token` ADD CONSTRAINT `user_token_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
