/*
  Warnings:

  - The primary key for the `taskpreset_skill_category` table will be changed. If it partially fails, the table could be left without primary key constraint.

*/
-- DropForeignKey
ALTER TABLE `taskpreset_skill_category` DROP FOREIGN KEY `taskpreset_skill_category_ibfk_1`;

-- DropIndex
DROP INDEX `taskpreset_id` ON `taskpreset_skill_category`;

-- AlterTable
ALTER TABLE `event` MODIFY `name` VARCHAR(100) NULL,
    MODIFY `description` MEDIUMTEXT NULL,
    MODIFY `start` DATETIME(0) NULL,
    MODIFY `end` DATETIME(0) NULL,
    MODIFY `organization_id` INTEGER NULL;

-- AlterTable
ALTER TABLE `media_association` MODIFY `url` VARCHAR(2048) NOT NULL;

-- AlterTable
ALTER TABLE `taskpreset_skill_category` DROP PRIMARY KEY,
    MODIFY `taskpreset_id` INTEGER NOT NULL,
    ADD PRIMARY KEY (`taskpreset_id`, `skill_CATEGORY`);

-- AddForeignKey
ALTER TABLE `taskpreset_skill_category` ADD CONSTRAINT `taskpreset_skill_category_ibfk_1` FOREIGN KEY (`taskpreset_id`) REFERENCES `task_preset`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;
