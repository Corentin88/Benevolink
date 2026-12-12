-- Jalon 2d — Suppression de compte (BL-IDENT-04) et validation du catalogue de compétences.
--
-- Impact sur l'existant :
--   * user.deleted_at (nullable) : aucun compte existant n'est marqué supprimé.
--   * skill.status : une compétence rattachée à une catégorie (catalogue administré) reste
--     `approved` ; une compétence sans catégorie, saisie par un utilisateur depuis le jalon 2c et
--     jamais validée, passe `pending` (plus suggérée à tous). Les profils qui l'utilisent la gardent.
--   * skill.normalized_name (unique, nullable) : renseigné par l'application (normalisation sans
--     accents ni ponctuation impossible à reproduire fidèlement en SQL).
--   * aucune donnée supprimée.

-- AlterTable
ALTER TABLE `skill` ADD COLUMN `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    ADD COLUMN `normalized_name` VARCHAR(100) NULL,
    ADD COLUMN `status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'approved';

-- Compétences proposées par les utilisateurs (sans catégorie) : à valider
UPDATE `skill` SET `status` = 'pending'
WHERE NOT EXISTS (SELECT 1 FROM `skill_has_category` c WHERE c.`skill_name` = `skill`.`name`);

-- AlterTable
ALTER TABLE `user` ADD COLUMN `deleted_at` DATETIME(0) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `skill_normalized_name_key` ON `skill`(`normalized_name`);