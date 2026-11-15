-- CreateTable
CREATE TABLE `address` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `num` VARCHAR(20) NULL,
    `street` VARCHAR(255) NULL,
    `city` VARCHAR(100) NOT NULL,
    `postal_code` VARCHAR(20) NOT NULL,
    `country` VARCHAR(50) NOT NULL,
    `latitude` FLOAT NOT NULL,
    `longitude` FLOAT NOT NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,

    UNIQUE INDEX `id`(`id`),
    INDEX `ADDRESS_index_0`(`latitude`, `longitude`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `domain` (
    `name` VARCHAR(100) NOT NULL,

    UNIQUE INDEX `name`(`name`),
    INDEX `DOMAIN_index_0`(`name`),
    PRIMARY KEY (`name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `domain_organization` (
    `domain_name` VARCHAR(100) NOT NULL,
    `organization_id` INTEGER NOT NULL,

    INDEX `DOMAIN_CLUB_index_0`(`domain_name`, `organization_id`),
    INDEX `organization_id`(`organization_id`),
    PRIMARY KEY (`domain_name`, `organization_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `event` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `description` MEDIUMTEXT NOT NULL,
    `start` DATETIME(0) NOT NULL,
    `end` DATETIME(0) NOT NULL,
    `address_id` INTEGER NOT NULL,
    `is_publish` BOOLEAN NOT NULL,
    `status` ENUM('end', 'pending', 'in_progress') NOT NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,
    `organization_id` INTEGER NOT NULL,

    INDEX `EVENT_index_0`(`status`, `address_id`, `organization_id`),
    INDEX `address_id`(`address_id`),
    INDEX `organization_id`(`organization_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `event_domain` (
    `event_id` INTEGER NOT NULL,
    `domain_name` VARCHAR(100) NOT NULL,

    INDEX `EVENT_DOMAIN_index_0`(`event_id`, `domain_name`),
    INDEX `domain_name`(`domain_name`),
    PRIMARY KEY (`event_id`, `domain_name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `feedback_organization` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `description` MEDIUMTEXT NULL,
    `recommendation` BOOLEAN NOT NULL,
    `user_id` INTEGER NOT NULL,
    `task_id` INTEGER NOT NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `FEEDBACK_CLUB_index_0`(`user_id`, `task_id`),
    INDEX `task_id`(`task_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `media_association` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(100) NOT NULL,
    `url` VARCHAR(255) NOT NULL,
    `organization_id` INTEGER NULL,
    `event_id` INTEGER NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `MEDIA_ASSOCIATION_index_0`(`event_id`, `id`, `organization_id`),
    INDEX `organization_id`(`organization_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `organization` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(255) NOT NULL,
    `address_id` INTEGER NOT NULL,
    `description` MEDIUMTEXT NOT NULL,
    `user_id` INTEGER NOT NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,
    `is_public` BOOLEAN NOT NULL,

    INDEX `CLUB_index_0`(`name`, `user_id`),
    INDEX `address_id`(`address_id`),
    INDEX `user_id`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `profil` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `first_name` VARCHAR(50) NOT NULL,
    `last_name` VARCHAR(50) NOT NULL,
    `description` MEDIUMTEXT NULL,
    `profil_picture` VARCHAR(255) NULL,
    `phone_number` VARCHAR(20) NULL,
    `address_id` INTEGER NULL,

    UNIQUE INDEX `id`(`id`),
    INDEX `address_id`(`address_id`),
    INDEX `user_id`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skill` (
    `name` VARCHAR(100) NOT NULL,

    UNIQUE INDEX `name`(`name`),
    INDEX `SKILL_index_0`(`name`),
    PRIMARY KEY (`name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skill_category` (
    `name` VARCHAR(100) NOT NULL,

    UNIQUE INDEX `name`(`name`),
    INDEX `SKILL_CATEGORY_index_0`(`name`),
    PRIMARY KEY (`name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `skill_has_category` (
    `skill_name` VARCHAR(100) NOT NULL,
    `skill_Category_name` VARCHAR(100) NOT NULL,

    INDEX `SKILL_HAS_CATEGORY_index_0`(`skill_name`, `skill_Category_name`),
    INDEX `skill_Category_name`(`skill_Category_name`),
    PRIMARY KEY (`skill_name`, `skill_Category_name`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(75) NOT NULL,
    `description` MEDIUMTEXT NOT NULL,
    `status` ENUM('in_progress', 'done', 'canceled') NOT NULL,
    `type` ENUM('before', 'during', 'after') NOT NULL,
    `number_of_volunteer` INTEGER NOT NULL,
    `start` DATETIME(0) NOT NULL,
    `end` DATETIME(0) NOT NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,
    `event_id` INTEGER NOT NULL,
    `slot_task` JSON NOT NULL,

    INDEX `TASK_index_0`(`event_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_assign` (
    `task_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,
    `slot_task` JSON NOT NULL,

    INDEX `user_id`(`user_id`),
    UNIQUE INDEX `TASK_ASSIGN_index_0`(`task_id`, `user_id`),
    PRIMARY KEY (`task_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_preset` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(75) NOT NULL,
    `status` ENUM('done', 'in_progress', 'canceled') NOT NULL,
    `duration` INTEGER NOT NULL,
    `type` ENUM('before', 'after', 'during') NOT NULL,
    `number_of_volunteer` INTEGER NOT NULL,

    INDEX `TASK_PRESET_index_0`(`name`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_skill_category` (
    `task_id` INTEGER NOT NULL,
    `skill_CATEGORY_NAME` VARCHAR(100) NOT NULL,

    INDEX `TASK_SKILL_CATEGORY_index_0`(`task_id`, `skill_CATEGORY_NAME`),
    INDEX `skill_CATEGORY_NAME`(`skill_CATEGORY_NAME`),
    PRIMARY KEY (`task_id`, `skill_CATEGORY_NAME`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `task_tracking` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `description` MEDIUMTEXT NULL,
    `type` ENUM('finish', 'canceled') NOT NULL,
    `file` VARCHAR(255) NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,
    `task_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,

    INDEX `TASK_TRACKING_index_0`(`task_id`, `user_id`),
    INDEX `user_id`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `taskpreset_skill_category` (
    `taskpreset_id` INTEGER NOT NULL AUTO_INCREMENT,
    `skill_CATEGORY` VARCHAR(100) NOT NULL,

    UNIQUE INDEX `taskpreset_id`(`taskpreset_id`),
    INDEX `skill_CATEGORY`(`skill_CATEGORY`),
    PRIMARY KEY (`taskpreset_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `mail` VARCHAR(100) NOT NULL,
    `password` VARCHAR(255) NOT NULL,
    `role` ENUM('organisator', 'volunteer', 'admin') NOT NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,

    UNIQUE INDEX `mail`(`mail`),
    INDEX `USER_index_0`(`mail`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_apply_task` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `task_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `state` ENUM('accept', 'in_progress', 'denied') NOT NULL,
    `slot_task` JSON NOT NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,

    INDEX `USER_APPLY_TASK_index_0`(`user_id`, `task_id`),
    INDEX `task_id`(`task_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_skill` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `skill_name` VARCHAR(100) NOT NULL,
    `level` INTEGER NOT NULL,
    `created_at` DATETIME(0) NOT NULL,
    `updated_at` DATETIME(0) NOT NULL,

    UNIQUE INDEX `id`(`id`),
    INDEX `skill_name`(`skill_name`),
    UNIQUE INDEX `USER_SKILL_index_0`(`user_id`, `skill_name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `domain_organization` ADD CONSTRAINT `domain_organization_ibfk_1` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `domain_organization` ADD CONSTRAINT `domain_organization_ibfk_2` FOREIGN KEY (`domain_name`) REFERENCES `domain`(`name`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `event` ADD CONSTRAINT `event_ibfk_1` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `event` ADD CONSTRAINT `event_ibfk_2` FOREIGN KEY (`address_id`) REFERENCES `address`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `event_domain` ADD CONSTRAINT `event_domain_ibfk_1` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `event_domain` ADD CONSTRAINT `event_domain_ibfk_2` FOREIGN KEY (`domain_name`) REFERENCES `domain`(`name`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `feedback_organization` ADD CONSTRAINT `feedback_organization_ibfk_1` FOREIGN KEY (`task_id`) REFERENCES `task`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `feedback_organization` ADD CONSTRAINT `feedback_organization_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `media_association` ADD CONSTRAINT `media_association_ibfk_1` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `media_association` ADD CONSTRAINT `media_association_ibfk_2` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `organization` ADD CONSTRAINT `organization_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `organization` ADD CONSTRAINT `organization_ibfk_2` FOREIGN KEY (`address_id`) REFERENCES `address`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `profil` ADD CONSTRAINT `profil_ibfk_1` FOREIGN KEY (`address_id`) REFERENCES `address`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `profil` ADD CONSTRAINT `profil_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `skill_has_category` ADD CONSTRAINT `skill_has_category_ibfk_1` FOREIGN KEY (`skill_name`) REFERENCES `skill`(`name`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `skill_has_category` ADD CONSTRAINT `skill_has_category_ibfk_2` FOREIGN KEY (`skill_Category_name`) REFERENCES `skill_category`(`name`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `task` ADD CONSTRAINT `task_ibfk_1` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `task_assign` ADD CONSTRAINT `task_assign_ibfk_1` FOREIGN KEY (`task_id`) REFERENCES `task`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `task_assign` ADD CONSTRAINT `task_assign_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `task_skill_category` ADD CONSTRAINT `task_skill_category_ibfk_1` FOREIGN KEY (`task_id`) REFERENCES `task`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `task_skill_category` ADD CONSTRAINT `task_skill_category_ibfk_2` FOREIGN KEY (`skill_CATEGORY_NAME`) REFERENCES `skill_category`(`name`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `task_tracking` ADD CONSTRAINT `task_tracking_ibfk_1` FOREIGN KEY (`task_id`) REFERENCES `task`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `task_tracking` ADD CONSTRAINT `task_tracking_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `taskpreset_skill_category` ADD CONSTRAINT `taskpreset_skill_category_ibfk_1` FOREIGN KEY (`taskpreset_id`) REFERENCES `task_preset`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `taskpreset_skill_category` ADD CONSTRAINT `taskpreset_skill_category_ibfk_2` FOREIGN KEY (`skill_CATEGORY`) REFERENCES `skill_category`(`name`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_apply_task` ADD CONSTRAINT `user_apply_task_ibfk_1` FOREIGN KEY (`task_id`) REFERENCES `task`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_apply_task` ADD CONSTRAINT `user_apply_task_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_skill` ADD CONSTRAINT `user_skill_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE `user_skill` ADD CONSTRAINT `user_skill_ibfk_2` FOREIGN KEY (`skill_name`) REFERENCES `skill`(`name`) ON DELETE NO ACTION ON UPDATE NO ACTION;
