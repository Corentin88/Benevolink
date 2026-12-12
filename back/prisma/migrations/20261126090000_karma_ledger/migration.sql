-- Lot 6a : moteur de karma (registre en ajout seul). Migration purement additive :
-- trois tables nouvelles (registre, comptes, file de réévaluation associative), aucune table
-- existante modifiée, aucune donnée écrite.
-- CreateTable
CREATE TABLE `karma_account` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NULL,
    `organization_id` INTEGER NULL,
    `balance` INTEGER NOT NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `karma_account_user_id_key`(`user_id`),
    UNIQUE INDEX `karma_account_organization_id_key`(`organization_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `karma_entry` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `account_id` INTEGER NOT NULL,
    `origin` ENUM('participation', 'late_replacement', 'missed_commitment', 'event_completed') NOT NULL,
    `subject_id` INTEGER NOT NULL,
    `seq` INTEGER NOT NULL,
    `operation` ENUM('grant', 'revoke') NOT NULL,
    `amount` INTEGER NOT NULL,
    `applied` INTEGER NOT NULL,
    `balance_after` INTEGER NOT NULL,
    `scale_version` INTEGER NOT NULL,
    `reverses_id` INTEGER NULL,
    `event_id` INTEGER NULL,
    `organization_id` INTEGER NULL,
    `assignment_id` INTEGER NULL,
    `source_id` INTEGER NULL,
    `source_kind` ENUM('late_withdrawal', 'no_show', 'late_replacement', 'participation') NULL,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    UNIQUE INDEX `karma_entry_reverses_id_key`(`reverses_id`),
    INDEX `karma_entry_account_id_id_idx`(`account_id`, `id`),
    INDEX `karma_entry_account_id_event_id_idx`(`account_id`, `event_id`),
    INDEX `karma_entry_event_id_origin_idx`(`event_id`, `origin`),
    INDEX `karma_entry_organization_id_idx`(`organization_id`),
    INDEX `karma_entry_assignment_id_idx`(`assignment_id`),
    INDEX `karma_entry_source_id_idx`(`source_id`),
    UNIQUE INDEX `karma_entry_account_id_origin_subject_id_seq_key`(`account_id`, `origin`, `subject_id`, `seq`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable (file persistante karma associatif, sans clé étrangère)
CREATE TABLE `karma_sync` (
    `event_id` INTEGER NOT NULL,
    `requested_version` INTEGER NOT NULL,
    `processed_version` INTEGER NOT NULL DEFAULT 0,
    `requested_at` DATETIME(0) NOT NULL,
    `processed_at` DATETIME(0) NULL,
    `next_attempt_at` DATETIME(0) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(100) NULL,

    INDEX `karma_sync_next_attempt_at_idx`(`next_attempt_at`),
    PRIMARY KEY (`event_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `karma_account` ADD CONSTRAINT `karma_account_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_account` ADD CONSTRAINT `karma_account_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_entry` ADD CONSTRAINT `karma_entry_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `karma_account`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_entry` ADD CONSTRAINT `karma_entry_reverses_id_fkey` FOREIGN KEY (`reverses_id`) REFERENCES `karma_entry`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_entry` ADD CONSTRAINT `karma_entry_event_id_fkey` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_entry` ADD CONSTRAINT `karma_entry_organization_id_fkey` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_entry` ADD CONSTRAINT `karma_entry_assignment_id_fkey` FOREIGN KEY (`assignment_id`) REFERENCES `task_assign`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `karma_entry` ADD CONSTRAINT `karma_entry_source_id_fkey` FOREIGN KEY (`source_id`) REFERENCES `karma_event`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;


-- Un compte appartient soit à un bénévole, soit à une association ; solde borné (barème v1)
ALTER TABLE `karma_account` ADD CONSTRAINT `karma_account_owner_chk` CHECK ((`user_id` IS NULL) <> (`organization_id` IS NULL));
ALTER TABLE `karma_account` ADD CONSTRAINT `karma_account_balance_chk` CHECK (`balance` BETWEEN 0 AND 200);
ALTER TABLE `karma_entry` ADD CONSTRAINT `karma_entry_balance_chk` CHECK (`balance_after` BETWEEN 0 AND 200);
