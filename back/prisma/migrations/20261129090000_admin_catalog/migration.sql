-- Lot 6d.4 : administration de la réputation et des récompenses. Migration additive :
-- 7 colonnes (toutes nullables ou avec valeur par défaut), 1 table de journal et 1 table des
-- intitulés réservés des catégories (unicité SQL des identifiants et libellés normalisés).
-- Seule écriture de données : les définitions de badges EXISTANTES sont marquées déjà
-- réconciliées (`reconciled_at = created_at`) : elles l'ont été par l'initialisation 6b et le
-- cycle de vie ; aucune attribution, aucun badge, aucune catégorie ni modèle modifiés.

-- AlterTable
ALTER TABLE `badge_definition` ADD COLUMN `reconciled_at` DATETIME(0) NULL,
    ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `skill_category` ADD COLUMN `label` VARCHAR(100) NULL,
    ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE `task_preset` ADD COLUMN `archived_at` DATETIME(0) NULL,
    ADD COLUMN `description` TEXT NULL,
    ADD COLUMN `version` INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE `admin_action_log` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `actor_id` INTEGER NULL,
    `entity` VARCHAR(40) NOT NULL,
    `entity_key` VARCHAR(160) NOT NULL,
    `action` VARCHAR(40) NOT NULL,
    `details` JSON NULL,
    `created_at` DATETIME(0) NOT NULL,

    INDEX `admin_action_log_entity_entity_key_idx`(`entity`, `entity_key`),
    INDEX `admin_action_log_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;


-- Définitions existantes : déjà réconciliées (aucun rattrapage à rejouer)
UPDATE `badge_definition` SET `reconciled_at` = `created_at` WHERE `reconciled_at` IS NULL;

-- CreateTable
CREATE TABLE `skill_category_key` (
    `key` VARCHAR(100) NOT NULL,
    `category_name` VARCHAR(100) NOT NULL,
    `kind` VARCHAR(10) NOT NULL,

    UNIQUE INDEX `skill_category_key_category_name_kind_key`(`category_name`, `kind`),
    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `skill_category_key` ADD CONSTRAINT `skill_category_key_category_name_fkey` FOREIGN KEY (`category_name`) REFERENCES `skill_category`(`name`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- Intitulés réservés des catégories existantes : identifiant normalisé comme `normalizeCategory`
-- (accents retirés, minuscules, toute autre suite de caractères = une espace). Aucun libellé
-- n'existe encore. Deux catégories équivalentes existantes feraient échouer la migration
-- (aucune sur benevolink : contrôlé par le script 44).
INSERT INTO `skill_category_key` (`key`, `category_name`, `kind`)
SELECT TRIM(REGEXP_REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(CONVERT(`name` USING utf8mb4) COLLATE utf8mb4_bin), 'à', 'a'), 'á', 'a'), 'â', 'a'), 'ä', 'a'), 'ã', 'a'), 'å', 'a'), 'ç', 'c'), 'è', 'e'), 'é', 'e'), 'ê', 'e'), 'ë', 'e'), 'ì', 'i'), 'í', 'i'), 'î', 'i'), 'ï', 'i'), 'ñ', 'n'), 'ò', 'o'), 'ó', 'o'), 'ô', 'o'), 'ö', 'o'), 'õ', 'o'), 'ù', 'u'), 'ú', 'u'), 'û', 'u'), 'ü', 'u'), 'ý', 'y'), 'ÿ', 'y'), '[^a-z0-9]+', ' ')), `name`, 'name' FROM `skill_category`;
