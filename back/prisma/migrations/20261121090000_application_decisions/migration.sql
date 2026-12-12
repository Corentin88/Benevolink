-- Lot 4b : décisions de l'organisateur sur les candidatures (auteur et motif de refus).
-- Ajout de colonnes facultatives uniquement : aucune donnée existante modifiée.

-- AlterTable
ALTER TABLE `user_apply_task` ADD COLUMN `decided_by_id` INTEGER NULL,
    ADD COLUMN `decision_note` VARCHAR(500) NULL;

-- CreateIndex
CREATE INDEX `user_apply_task_decided_by_id_idx` ON `user_apply_task`(`decided_by_id`);

-- AddForeignKey
ALTER TABLE `user_apply_task` ADD CONSTRAINT `user_apply_task_decided_by_id_fkey` FOREIGN KEY (`decided_by_id`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
