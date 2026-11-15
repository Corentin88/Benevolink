/*
  Warnings:

  - You are about to alter the column `updated_at` on the `user` table. The data in that column could be lost. The data in that column will be cast from `DateTime(3)` to `DateTime(0)`.

*/
-- AlterTable
ALTER TABLE `user` MODIFY `updated_at` DATETIME(0) NOT NULL;
