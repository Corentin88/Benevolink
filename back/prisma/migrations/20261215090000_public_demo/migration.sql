ALTER TABLE `user` ADD COLUMN `demo_key` VARCHAR(100) NULL, ADD UNIQUE INDEX `user_demo_key_key` (`demo_key`);
ALTER TABLE `organization` ADD COLUMN `demo_key` VARCHAR(100) NULL, ADD UNIQUE INDEX `organization_demo_key_key` (`demo_key`);
ALTER TABLE `event` ADD COLUMN `demo_key` VARCHAR(100) NULL, ADD UNIQUE INDEX `event_demo_key_key` (`demo_key`);

CREATE TABLE `public_demo_lock` (`id` INTEGER NOT NULL PRIMARY KEY);
INSERT INTO `public_demo_lock` (`id`) VALUES (1);
