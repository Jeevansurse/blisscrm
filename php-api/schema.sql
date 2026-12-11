-- Bliss Premium Agarbatti CRM - MariaDB / MySQL Schema
SET NAMES utf8mb4;
SET time_zone = '+05:30';

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(191) UNIQUE NULL,
  full_name VARCHAR(191) NOT NULL,
  phone VARCHAR(64) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(40) NOT NULL DEFAULT 'sales_rep',
  assigned_zone VARCHAR(191) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_auth_sessions_user (user_id),
  INDEX idx_auth_sessions_expires (expires_at),
  CONSTRAINT fk_auth_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  ip_address VARCHAR(64) NOT NULL,
  identifier VARCHAR(191) NOT NULL,
  failed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_login_attempts_ip (ip_address, failed_at),
  INDEX idx_login_attempts_ident (identifier, failed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  category VARCHAR(120) NOT NULL,
  product_name VARCHAR(191) NOT NULL,
  weight_label VARCHAR(64) NOT NULL,
  stick_count VARCHAR(64) NULL,
  fragrances JSON NOT NULL,
  mrp DECIMAL(10,2) NOT NULL,
  scheme_label VARCHAR(191) NULL,
  outer_paid_qty INT NOT NULL DEFAULT 1,
  outer_free_qty INT NOT NULL DEFAULT 0,
  min_stock_outers INT NOT NULL DEFAULT 20,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_prices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  product_id INT NOT NULL,
  tier VARCHAR(32) NOT NULL,
  price_with_scheme DECIMAL(10,2) NOT NULL,
  price_without_scheme DECIMAL(10,2) NULL,
  notes TEXT NULL,
  INDEX idx_product_prices_product (product_id),
  CONSTRAINT fk_product_prices_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS raw_materials (
  id INT AUTO_INCREMENT PRIMARY KEY,
  material_name VARCHAR(191) NOT NULL,
  unit VARCHAR(32) NOT NULL,
  current_stock DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  min_reorder_level DECIMAL(12,2) NOT NULL DEFAULT 10.00
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS production_batches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_date DATE NOT NULL,
  product_id INT NOT NULL,
  fragrance VARCHAR(191) NOT NULL,
  outers_produced INT NOT NULL,
  wastage_qty DECIMAL(10,2) DEFAULT 0.00,
  wastage_notes TEXT NULL,
  raw_material_consumed TEXT NULL,
  logged_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_production_batches_date (batch_date),
  CONSTRAINT fk_production_batches_product FOREIGN KEY (product_id) REFERENCES products(id),
  CONSTRAINT fk_production_batches_user FOREIGN KEY (logged_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_ledger (
  id INT AUTO_INCREMENT PRIMARY KEY,
  product_id INT NOT NULL,
  fragrance VARCHAR(191) NOT NULL,
  movement_type VARCHAR(32) NOT NULL,
  qty_outers INT NOT NULL,
  reference_note TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_inventory_ledger_product (product_id),
  INDEX idx_inventory_ledger_created (created_at),
  CONSTRAINT fk_inventory_ledger_product FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS accounts (
  id CHAR(36) PRIMARY KEY,
  business_name VARCHAR(191) NOT NULL,
  contact_person VARCHAR(191) NULL,
  phone VARCHAR(64) NOT NULL,
  account_type VARCHAR(32) NOT NULL,
  zone VARCHAR(120) NOT NULL,
  address TEXT NULL,
  potential_tier VARCHAR(32) DEFAULT 'High',
  latitude DOUBLE NULL,
  longitude DOUBLE NULL,
  is_repeat_customer TINYINT(1) NOT NULL DEFAULT 0,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leads (
  id CHAR(36) PRIMARY KEY,
  business_name VARCHAR(191) NOT NULL,
  contact_person VARCHAR(191) NULL,
  phone VARCHAR(64) NOT NULL,
  city_zone VARCHAR(120) NOT NULL,
  lead_type VARCHAR(32) NOT NULL DEFAULT 'wholesaler',
  opt_in_source VARCHAR(40) NOT NULL DEFAULT 'Cold_Scrape',
  source VARCHAR(64) NOT NULL DEFAULT 'Field Survey',
  stage VARCHAR(32) NOT NULL DEFAULT 'New Lead',
  next_followup_date DATE NULL,
  competitor_notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lead_samples (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sample_date DATE NOT NULL,
  lead_id CHAR(36) NOT NULL,
  product_id INT NOT NULL,
  fragrance VARCHAR(191) NOT NULL DEFAULT 'Standard',
  sample_qty INT NOT NULL DEFAULT 1,
  unit_label VARCHAR(40) NOT NULL DEFAULT 'Sample Pack',
  notes TEXT NULL,
  logged_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_lead_samples_date (sample_date),
  INDEX idx_lead_samples_lead (lead_id),
  CONSTRAINT fk_lead_samples_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_lead_samples_product FOREIGN KEY (product_id) REFERENCES products(id),
  CONSTRAINT fk_lead_samples_user FOREIGN KEY (logged_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sample_products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  product_name VARCHAR(191) NOT NULL,
  weight_label VARCHAR(64) NOT NULL DEFAULT 'Single Piece',
  fragrances JSON NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shop_samples (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sample_date DATE NOT NULL,
  sales_rep_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  sample_product_id INT NULL,
  product_name VARCHAR(191) NOT NULL,
  fragrance VARCHAR(191) NOT NULL DEFAULT 'Standard',
  qty_pieces INT NOT NULL DEFAULT 1,
  checkin_lat DOUBLE NULL,
  checkin_lng DOUBLE NULL,
  notes TEXT NULL,
  logged_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_shop_samples_date (sample_date),
  INDEX idx_shop_samples_rep_date (sales_rep_id, sample_date),
  INDEX idx_shop_samples_account (account_id),
  CONSTRAINT fk_shop_samples_rep FOREIGN KEY (sales_rep_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_shop_samples_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
  CONSTRAINT fk_shop_samples_sample_product FOREIGN KEY (sample_product_id) REFERENCES sample_products(id) ON DELETE SET NULL,
  CONSTRAINT fk_shop_samples_user FOREIGN KEY (logged_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS competitor_surveys (
  id INT AUTO_INCREMENT PRIMARY KEY,
  zone VARCHAR(120) NOT NULL,
  competitor_brand VARCHAR(191) NOT NULL,
  pack_size VARCHAR(120) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  scheme VARCHAR(191) NULL,
  notes TEXT NULL,
  logged_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_competitor_surveys_user FOREIGN KEY (logged_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS daily_beats (
  id INT AUTO_INCREMENT PRIMARY KEY,
  beat_date DATE NOT NULL,
  sales_rep_id CHAR(36) NOT NULL,
  zone_name VARCHAR(120) NOT NULL,
  target_visits INT NOT NULL DEFAULT 45,
  target_conversions INT NOT NULL DEFAULT 25,
  target_new_shops INT NOT NULL DEFAULT 10,
  reporting_checkin_at DATETIME NULL,
  reporting_lat DOUBLE NULL,
  reporting_lng DOUBLE NULL,
  first_outlet_checkin_at DATETIME NULL,
  first_outlet_photo_url MEDIUMTEXT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'Approved',
  UNIQUE KEY uq_daily_beats_date_rep (beat_date, sales_rep_id),
  CONSTRAINT fk_daily_beats_rep FOREIGN KEY (sales_rep_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id CHAR(36) PRIMARY KEY,
  idempotency_key VARCHAR(128) UNIQUE NULL,
  order_date DATE NOT NULL,
  sales_rep_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  visit_outcome VARCHAR(40) NOT NULL,
  is_repeat_order TINYINT(1) NOT NULL DEFAULT 0,
  total_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  payment_mode VARCHAR(40) NOT NULL DEFAULT 'Cash',
  dispatch_status VARCHAR(32) NOT NULL DEFAULT 'Pending',
  checkin_lat DOUBLE NULL,
  checkin_lng DOUBLE NULL,
  photo_url MEDIUMTEXT NULL,
  remarks TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_orders_date (order_date),
  CONSTRAINT fk_orders_rep FOREIGN KEY (sales_rep_id) REFERENCES users(id),
  CONSTRAINT fk_orders_account FOREIGN KEY (account_id) REFERENCES accounts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  product_id INT NOT NULL,
  fragrance VARCHAR(191) NOT NULL,
  qty_outers INT NOT NULL,
  applied_rate DECIMAL(10,2) NOT NULL,
  scheme_applied VARCHAR(191) NULL,
  line_total DECIMAL(12,2) NOT NULL,
  INDEX idx_order_items_order (order_id),
  CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_product FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rep_location_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  ping_date DATE NOT NULL,
  lat DOUBLE NOT NULL,
  lng DOUBLE NOT NULL,
  accuracy_m INT NULL,
  source VARCHAR(24) NOT NULL DEFAULT 'heartbeat',
  note VARCHAR(191) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_rep_loc_date_user (ping_date, user_id, created_at),
  CONSTRAINT fk_rep_loc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
