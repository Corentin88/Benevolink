-- Lot 6b : moteur de badges. Ajout seul : valeur d'énumération ajoutée en fin de liste,
-- six nouvelles tables (catalogue, attributions, journal, faits, classification figée, file).
-- Aucune donnée existante modifiée.
-- AlterTable
ALTER TABLE `notification` MODIFY `kind` ENUM('application_received', 'late_withdrawal_review', 'attendance_claim_received', 'reconfirmation_answered', 'application_accepted', 'application_denied', 'waitlist_offer', 'reconfirmation_requested', 'engagement_cancelled', 'event_cancelled', 'attendance_claim_resolved', 'mission_reminder', 'waitlist_offer_reminder', 'organization_invitation', 'organization_invitation_answered', 'organization_transfer_requested', 'organization_transfer_answered', 'organization_status_changed', 'organization_verification_changed', 'badge_awarded') NOT NULL;

-- CreateTable
CREATE TABLE `badge_definition` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(160) NOT NULL,
    `beneficiary` ENUM('volunteer', 'organization') NOT NULL,
    `family` ENUM('volunteer_general', 'volunteer_category', 'volunteer_domain', 'organization_general', 'organization_domain', 'organization_mobilization') NOT NULL,
    `criterion` ENUM('events', 'late_replacements', 'distinct_categories', 'distinct_domains', 'distinct_organizations', 'category_events', 'domain_events', 'realized_events', 'domain_realized_events', 'distinct_volunteers') NOT NULL,
    `ref_key` VARCHAR(100) NOT NULL DEFAULT '',
    `threshold` INTEGER NOT NULL,
    `tier` ENUM('bronze', 'silver', 'gold') NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` VARCHAR(255) NOT NULL,
    `icon` VARCHAR(40) NOT NULL,
    `status` ENUM('active', 'archived') NOT NULL DEFAULT 'active',
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,
    `archived_at` DATETIME(0) NULL,

    UNIQUE INDEX `badge_definition_code_key`(`code`),
    INDEX `badge_definition_beneficiary_status_idx`(`beneficiary`, `status`),
    UNIQUE INDEX `badge_definition_family_criterion_ref_key_threshold_key`(`family`, `criterion`, `ref_key`, `threshold`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `badge_award` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `definition_id` INTEGER NOT NULL,
    `owner_type` ENUM('volunteer', 'organization') NOT NULL,
    `owner_id` INTEGER NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `first_awarded_at` DATETIME(0) NOT NULL,
    `awarded_at` DATETIME(0) NOT NULL,
    `revoked_at` DATETIME(0) NULL,

    INDEX `badge_award_owner_type_owner_id_active_idx`(`owner_type`, `owner_id`, `active`),
    UNIQUE INDEX `badge_award_definition_id_owner_type_owner_id_key`(`definition_id`, `owner_type`, `owner_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `badge_award_log` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `award_id` INTEGER NOT NULL,
    `action` ENUM('grant', 'revoke') NOT NULL,
    `count` INTEGER NOT NULL,
    `initial` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),

    INDEX `badge_award_log_award_id_id_idx`(`award_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `achievement_fact` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `owner_type` ENUM('volunteer', 'organization') NOT NULL,
    `owner_id` INTEGER NOT NULL,
    `kind` ENUM('participation', 'late_replacement', 'category', 'domain', 'organization', 'realized_event', 'realized_domain', 'volunteer') NOT NULL,
    `event_id` INTEGER NOT NULL,
    `ref` VARCHAR(100) NOT NULL DEFAULT '',
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `achievement_fact_owner_type_owner_id_kind_active_idx`(`owner_type`, `owner_id`, `kind`, `active`),
    INDEX `achievement_fact_event_id_idx`(`event_id`),
    UNIQUE INDEX `achievement_fact_owner_type_owner_id_kind_event_id_ref_key`(`owner_type`, `owner_id`, `kind`, `event_id`, `ref`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `badge_event_snapshot` (
    `event_id` INTEGER NOT NULL,
    `domains` JSON NOT NULL,
    `task_categories` JSON NOT NULL,
    `frozen_at` DATETIME(0) NOT NULL,

    PRIMARY KEY (`event_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `badge_sync` (
    `event_id` INTEGER NOT NULL,
    `requested_version` INTEGER NOT NULL,
    `processed_version` INTEGER NOT NULL DEFAULT 0,
    `requested_at` DATETIME(0) NOT NULL,
    `processed_at` DATETIME(0) NULL,
    `next_attempt_at` DATETIME(0) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(100) NULL,

    INDEX `badge_sync_next_attempt_at_idx`(`next_attempt_at`),
    PRIMARY KEY (`event_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `badge_award` ADD CONSTRAINT `badge_award_definition_id_fkey` FOREIGN KEY (`definition_id`) REFERENCES `badge_definition`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `badge_award_log` ADD CONSTRAINT `badge_award_log_award_id_fkey` FOREIGN KEY (`award_id`) REFERENCES `badge_award`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

-- Seuil strictement positif (contrôle hors Prisma, comme les bornes du karma 6a)
ALTER TABLE `badge_definition` ADD CONSTRAINT `badge_definition_threshold_check` CHECK (`threshold` > 0);

-- Catégories de mission (lot 6b) : archivage d'une catégorie (plus sélectionnable, historique conservé)
ALTER TABLE `skill_category` ADD COLUMN `archived_at` DATETIME(0) NULL;
