-- Deep Research + LLM Wiki MySQL 8.0 初始化脚本
CREATE DATABASE IF NOT EXISTS `deep_research_wiki`
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;

USE `deep_research_wiki`;

CREATE TABLE IF NOT EXISTS `research_runs` (
  `id` VARCHAR(36) NOT NULL,
  `topic` VARCHAR(500) NOT NULL,
  `mode` VARCHAR(16) NOT NULL DEFAULT 'fast',
  `include_arxiv` TINYINT(1) NOT NULL DEFAULT 0,
  `extra_requirements` TEXT NULL,
  `status` VARCHAR(24) NOT NULL DEFAULT 'pending',
  `dify_run_id` VARCHAR(64) NULL,
  `wiki_context_slugs` JSON NULL,
  `wiki_context_preview` TEXT NULL,
  `research_plan` MEDIUMTEXT NULL,
  `report_markdown` LONGTEXT NULL,
  `report_file_path` VARCHAR(500) NULL,
  `audit_summary` TEXT NULL,
  `audit_source_count` INT NOT NULL DEFAULT 0,
  `audit_cited_count` INT NOT NULL DEFAULT 0,
  `audit_verified_count` INT NOT NULL DEFAULT 0,
  `audit_unverified_count` INT NOT NULL DEFAULT 0,
  `audit_rate` FLOAT NULL,
  `total_tokens` INT NOT NULL DEFAULT 0,
  `latency_ms` INT NOT NULL DEFAULT 0,
  `error_message` TEXT NULL,
  `compiled_to_wiki` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `finished_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_research_created` (`created_at` DESC),
  INDEX `idx_research_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `research_events` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `run_id` VARCHAR(36) NOT NULL,
  `event_type` VARCHAR(40) NOT NULL,
  `node_id` VARCHAR(64) NULL,
  `node_title` VARCHAR(160) NULL,
  `node_type` VARCHAR(40) NULL,
  `status` VARCHAR(24) NULL,
  `elapsed_ms` INT NOT NULL DEFAULT 0,
  `detail` TEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_events_run_id` (`run_id`, `id`),
  CONSTRAINT `fk_events_run` FOREIGN KEY (`run_id`) REFERENCES `research_runs`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `wiki_pages` (
  `slug` VARCHAR(160) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `category` VARCHAR(64) NOT NULL DEFAULT 'concept',
  `tags_json` JSON NULL,
  `summary` TEXT NULL,
  `file_path` VARCHAR(500) NOT NULL,
  `content_preview` MEDIUMTEXT NULL,
  `content_hash` VARCHAR(64) NOT NULL,
  `word_count` INT NOT NULL DEFAULT 0,
  `git_commit` VARCHAR(64) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`slug`),
  INDEX `idx_wiki_category` (`category`),
  INDEX `idx_wiki_updated` (`updated_at` DESC),
  FULLTEXT INDEX `ft_wiki_search` (`title`, `summary`, `content_preview`) WITH PARSER ngram
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `wiki_links` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `source_slug` VARCHAR(160) NOT NULL,
  `target_slug` VARCHAR(160) NOT NULL,
  `target_label` VARCHAR(255) NOT NULL,
  `is_broken` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_wiki_edge` (`source_slug`, `target_slug`),
  INDEX `idx_wiki_target` (`target_slug`),
  INDEX `idx_wiki_broken` (`is_broken`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `wiki_lint_reports` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `run_mode` VARCHAR(24) NOT NULL DEFAULT 'hybrid',
  `page_count` INT NOT NULL DEFAULT 0,
  `conflict_count` INT NOT NULL DEFAULT 0,
  `stale_count` INT NOT NULL DEFAULT 0,
  `broken_link_count` INT NOT NULL DEFAULT 0,
  `gap_count` INT NOT NULL DEFAULT 0,
  `findings_json` LONGTEXT NOT NULL,
  `summary` TEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_lint_created` (`created_at` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `uploaded_files` (
  `file_hash` VARCHAR(64) NOT NULL,
  `filename` VARCHAR(255) NOT NULL,
  `ext` VARCHAR(24) NOT NULL,
  `size_bytes` INT NOT NULL DEFAULT 0,
  `char_count` INT NOT NULL DEFAULT 0,
  `saved_path` VARCHAR(500) NOT NULL,
  `chunk_count` INT NOT NULL DEFAULT 0,
  `milvus_indexed` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`file_hash`),
  INDEX `idx_uploaded_created` (`created_at` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
