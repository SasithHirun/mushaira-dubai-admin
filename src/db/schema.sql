-- Indian Republic Day Kavi Sammelan & Mushaira Dubai
-- Unified Admin Portal MySQL Schema (Gallery Albums, Poets, Blogs)

CREATE DATABASE IF NOT EXISTS `mushaira_gallery`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `mushaira_gallery`;

CREATE TABLE IF NOT EXISTS `admins` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(180) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` VARCHAR(40) NOT NULL DEFAULT 'admin',
  `last_login_at` DATETIME NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_admins_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `gallery_years` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(140) NOT NULL,
  `menu_name` VARCHAR(120) NOT NULL,
  `year` SMALLINT UNSIGNED NULL DEFAULT NULL,
  `title` VARCHAR(180) NOT NULL,
  `description` TEXT NULL,
  `archive_gid` INT UNSIGNED NULL DEFAULT NULL,
  `is_published` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_gallery_years_slug` (`slug`),
  KEY `idx_gallery_years_published` (`is_published`, `year`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `gallery_images` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `year_id` INT UNSIGNED NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `image_url` VARCHAR(600) NOT NULL,
  `thumb_url` VARCHAR(600) NULL DEFAULT NULL,
  `storage_type` ENUM('local', 'external') NOT NULL DEFAULT 'local',
  `file_path` VARCHAR(400) NULL DEFAULT NULL,
  `file_size` INT UNSIGNED NULL DEFAULT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_gallery_images_year_sort` (`year_id`, `sort_order`, `id`),
  CONSTRAINT `fk_gallery_images_year`
    FOREIGN KEY (`year_id`) REFERENCES `gallery_years` (`id`)
    ON DELETE CASCADE
    ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `poet_editions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(140) NOT NULL,
  `menu_name` VARCHAR(120) NOT NULL,
  `year` SMALLINT UNSIGNED NULL DEFAULT NULL,
  `title` VARCHAR(180) NOT NULL,
  `description` TEXT NULL,
  `is_published` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_poet_editions_slug` (`slug`),
  KEY `idx_poet_editions_pub` (`is_published`, `year`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `poets` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `edition_id` INT UNSIGNED NOT NULL,
  `name` VARCHAR(180) NOT NULL,
  `role` VARCHAR(140) NULL DEFAULT NULL,
  `bio` TEXT NULL,
  `photo_url` VARCHAR(600) NULL DEFAULT NULL,
  `storage_type` ENUM('local', 'external') NOT NULL DEFAULT 'external',
  `file_path` VARCHAR(400) NULL DEFAULT NULL,
  `featured_home` TINYINT(1) NOT NULL DEFAULT 0,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_poets_edition_sort` (`edition_id`, `sort_order`, `id`),
  CONSTRAINT `fk_poets_edition`
    FOREIGN KEY (`edition_id`) REFERENCES `poet_editions` (`id`)
    ON DELETE CASCADE
    ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `blogs` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(180) NOT NULL,
  `title` VARCHAR(240) NOT NULL,
  `category` VARCHAR(80) NOT NULL DEFAULT 'Event Highlights',
  `author` VARCHAR(120) NOT NULL DEFAULT 'Editorial Desk',
  `published_date` VARCHAR(60) NOT NULL,
  `short_date` VARCHAR(30) NOT NULL,
  `read_time` VARCHAR(30) NOT NULL DEFAULT '5 min read',
  `cover_url` VARCHAR(600) NULL DEFAULT NULL,
  `storage_type` ENUM('local', 'external') NOT NULL DEFAULT 'local',
  `file_path` VARCHAR(400) NULL DEFAULT NULL,
  `caption` VARCHAR(320) NULL DEFAULT NULL,
  `excerpt` TEXT NOT NULL,
  `lead` TEXT NULL,
  `content_json` LONGTEXT NULL,
  `is_published` TINYINT(1) NOT NULL DEFAULT 1,
  `featured_home` TINYINT(1) NOT NULL DEFAULT 0,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_blogs_slug` (`slug`),
  KEY `idx_blogs_pub_order` (`is_published`, `featured_home`, `sort_order`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
