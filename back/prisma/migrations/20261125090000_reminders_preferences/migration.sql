-- Lot 5c : rappels automatiques, notifications d'association, préférences de notification.
-- Ajout seul : valeurs d'énumération ajoutées en fin de liste, nouvelle table, nouvel index.
-- AlterTable
ALTER TABLE `notification` MODIFY `kind` ENUM('application_received', 'late_withdrawal_review', 'attendance_claim_received', 'reconfirmation_answered', 'application_accepted', 'application_denied', 'waitlist_offer', 'reconfirmation_requested', 'engagement_cancelled', 'event_cancelled', 'attendance_claim_resolved', 'mission_reminder', 'waitlist_offer_reminder', 'organization_invitation', 'organization_invitation_answered', 'organization_transfer_requested', 'organization_transfer_answered', 'organization_status_changed', 'organization_verification_changed') NOT NULL;

-- CreateTable
CREATE TABLE `notification_preference` (
    `user_id` INTEGER NOT NULL,
    `mission_reminder_email` BOOLEAN NOT NULL DEFAULT true,
    `offer_reminder_email` BOOLEAN NOT NULL DEFAULT true,
    `info_email` BOOLEAN NOT NULL DEFAULT true,
    `info_in_app` BOOLEAN NOT NULL DEFAULT true,
    `updated_at` DATETIME(0) NOT NULL,

    PRIMARY KEY (`user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `notification_created_at_idx` ON `notification`(`created_at`);

-- AddForeignKey
ALTER TABLE `notification_preference` ADD CONSTRAINT `notification_preference_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;

