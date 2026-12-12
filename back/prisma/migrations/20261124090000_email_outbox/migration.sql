-- Lot 5b : outbox des e-mails transactionnels (création seule, aucune donnée existante modifiée,
-- aucune ligne créée pour les notifications déjà présentes : pas d'envoi historique).

-- CreateTable
CREATE TABLE `email_outbox` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `notification_id` INTEGER NOT NULL,
    `status` ENUM('pending', 'sending', 'sent', 'failed', 'skipped', 'expired') NOT NULL DEFAULT 'pending',
    `attempts` TINYINT NOT NULL DEFAULT 0,
    `next_attempt_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `locked_until` DATETIME(0) NULL,
    `claim_token` VARCHAR(36) NULL,
    `last_error` VARCHAR(60) NULL,
    `details` JSON NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `sent_at` DATETIME(0) NULL,

    UNIQUE INDEX `email_outbox_notification_id_key`(`notification_id`),
    INDEX `email_outbox_status_next_attempt_at_idx`(`status`, `next_attempt_at`),
    INDEX `email_outbox_claim_token_idx`(`claim_token`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `email_outbox` ADD CONSTRAINT `email_outbox_notification_id_fkey` FOREIGN KEY (`notification_id`) REFERENCES `notification`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
