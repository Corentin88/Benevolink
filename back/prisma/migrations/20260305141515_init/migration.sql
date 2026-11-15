/*
  Warnings:

  - A unique constraint covering the columns `[user_id]` on the table `profil` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX `profil_user_id_key` ON `profil`(`user_id`);
