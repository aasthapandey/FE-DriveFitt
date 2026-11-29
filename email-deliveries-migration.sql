CREATE TABLE IF NOT EXISTS email_deliveries (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  email_type VARCHAR(40) NOT NULL,
  trigger_path VARCHAR(120) NOT NULL,
  source_record_id VARCHAR(64) NULL,
  environment VARCHAR(20) NOT NULL,
  recipient_email VARCHAR(320) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  status ENUM('pending', 'accepted', 'failed', 'duplicate') NOT NULL,
  attempted_at DATETIME(3) NOT NULL COMMENT 'UTC',
  completed_at DATETIME(3) NULL COMMENT 'UTC',
  provider_message_id VARCHAR(255) NULL,
  provider_http_status SMALLINT UNSIGNED NULL,
  error_code VARCHAR(64) NULL,
  INDEX idx_email_deliveries_time (attempted_at),
  INDEX idx_email_deliveries_source (email_type, source_record_id, attempted_at),
  INDEX idx_email_deliveries_message (provider_message_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
