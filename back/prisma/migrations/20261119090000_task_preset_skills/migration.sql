-- Jalon 3d : compétences suggérées des modèles de tâches = compétences publiées du catalogue.
-- Non destructive : nouvelle table seule ; `taskpreset_skill_category` conservée en archive,
-- sans conversion catégorie → compétence.


-- CreateTable
CREATE TABLE `taskpreset_skill` (
    `taskpreset_id` INTEGER NOT NULL,
    `skill_name` VARCHAR(100) NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `taskpreset_skill_skill_name_idx`(`skill_name`),
    PRIMARY KEY (`taskpreset_id`, `skill_name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `taskpreset_skill` ADD CONSTRAINT `taskpreset_skill_taskpreset_id_fkey` FOREIGN KEY (`taskpreset_id`) REFERENCES `task_preset`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `taskpreset_skill` ADD CONSTRAINT `taskpreset_skill_skill_name_fkey` FOREIGN KEY (`skill_name`) REFERENCES `skill`(`name`) ON DELETE NO ACTION ON UPDATE CASCADE;

