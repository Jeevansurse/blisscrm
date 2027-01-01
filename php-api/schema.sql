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
  avatar_url VARCHAR(255) NULL,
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
  location_source VARCHAR(32) NULL,
  location_updated_by CHAR(36) NULL,
  is_repeat_customer TINYINT(1) NOT NULL DEFAULT 0,
  gstin VARCHAR(32) NULL,
  credit_limit DECIMAL(12,2) NULL,
  credit_days INT NOT NULL DEFAULT 15,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_accounts_zone (zone),
  INDEX idx_accounts_phone (phone),
  INDEX idx_accounts_type_zone (account_type, zone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS account_applications (
  id CHAR(36) PRIMARY KEY,
  business_name VARCHAR(191) NOT NULL,
  contact_person VARCHAR(191) NULL,
  phone VARCHAR(64) NOT NULL,
  requested_tier VARCHAR(32) NOT NULL,
  zone VARCHAR(120) NOT NULL,
  address TEXT NULL,
  gstin VARCHAR(32) NULL,
  potential_tier VARCHAR(32) DEFAULT 'High',
  latitude DOUBLE NULL,
  longitude DOUBLE NULL,
  remarks TEXT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Pending',
  requested_by CHAR(36) NOT NULL,
  reviewed_by CHAR(36) NULL,
  review_notes TEXT NULL,
  created_account_id CHAR(36) NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_acc_app_status (status, created_at),
  CONSTRAINT fk_acc_app_req_user FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_acc_app_rev_user FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_acc_app_created_acc FOREIGN KEY (created_account_id) REFERENCES accounts(id) ON DELETE SET NULL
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
  created_by CHAR(36) NULL,
  updated_by CHAR(36) NULL,
  updated_at DATETIME NULL,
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
  target_revenue DECIMAL(12,2) NOT NULL DEFAULT 18450.00,
  reporting_checkin_at DATETIME NULL,
  reporting_lat DOUBLE NULL,
  reporting_lng DOUBLE NULL,
  first_outlet_checkin_at DATETIME NULL,
  first_outlet_photo_url MEDIUMTEXT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'Approved',
  assigned_by CHAR(36) NULL,
  assigned_at DATETIME NULL,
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
  original_total_amount DECIMAL(12,2) NULL,
  payment_mode VARCHAR(40) NOT NULL DEFAULT 'Cash',
  dispatch_status VARCHAR(32) NOT NULL DEFAULT 'Pending',
  approval_status VARCHAR(24) NOT NULL DEFAULT 'Approved',
  approved_by CHAR(36) NULL,
  approved_at DATETIME NULL,
  checkin_lat DOUBLE NULL,
  checkin_lng DOUBLE NULL,
  photo_url MEDIUMTEXT NULL,
  remarks TEXT NULL,
  rate_change_reason TEXT NULL,
  dispatch_reason TEXT NULL,
  rescheduled_date DATE NULL,
  customer_asked_gst_bill TINYINT(1) NULL DEFAULT NULL,
  bill_given_at_delivery TINYINT(1) NULL DEFAULT NULL,
  delivery_trip_id CHAR(36) NULL,
  returned_qty_outers INT NOT NULL DEFAULT 0,
  delivery_return_reason VARCHAR(255) NULL,
  apply_sankranti_offer TINYINT(1) NULL DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_orders_date (order_date),
  INDEX idx_orders_rep_date (sales_rep_id, order_date),
  INDEX idx_orders_outcome_dispatch (visit_outcome, dispatch_status, order_date),
  INDEX idx_orders_trip (delivery_trip_id),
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

CREATE TABLE IF NOT EXISTS billing_settings (
  id TINYINT PRIMARY KEY,
  company_name VARCHAR(191) NOT NULL DEFAULT 'AI Enterprises — Bliss Premium Agarbatti',
  gstin VARCHAR(32) NULL,
  address TEXT NULL,
  phone VARCHAR(64) NULL,
  state_name VARCHAR(64) NOT NULL DEFAULT 'Maharashtra',
  bank_name VARCHAR(120) NULL,
  account_number VARCHAR(64) NULL,
  ifsc_code VARCHAR(32) NULL,
  upi_id VARCHAR(120) NULL,
  invoice_prefix VARCHAR(24) NOT NULL DEFAULT 'INV-',
  b2c_invoice_prefix VARCHAR(24) NOT NULL DEFAULT 'AIEB2C',
  b2b_invoice_prefix VARCHAR(24) NOT NULL DEFAULT 'AIEB2B',
  estimate_prefix VARCHAR(24) NOT NULL DEFAULT 'EST-',
  challan_prefix VARCHAR(24) NOT NULL DEFAULT 'DC-',
  credit_note_prefix VARCHAR(24) NOT NULL DEFAULT 'CN-',
  default_hsn VARCHAR(32) NOT NULL DEFAULT '33074100',
  default_gst_pct DECIMAL(5,2) NOT NULL DEFAULT 5.00,
  next_invoice_seq INT NOT NULL DEFAULT 1,
  next_b2c_invoice_seq INT NOT NULL DEFAULT 1,
  next_b2b_invoice_seq INT NOT NULL DEFAULT 1,
  b2c_b2b_series_start_date DATE NOT NULL DEFAULT '2027-01-01',
  next_estimate_seq INT NOT NULL DEFAULT 1,
  next_challan_seq INT NOT NULL DEFAULT 1,
  next_credit_note_seq INT NOT NULL DEFAULT 1,
  sankranti_offer_enabled TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoices (
  id CHAR(36) PRIMARY KEY,
  idempotency_key VARCHAR(100) NULL UNIQUE,
  doc_type VARCHAR(24) NOT NULL DEFAULT 'TAX_INVOICE',
  doc_number VARCHAR(64) NOT NULL UNIQUE,
  doc_date DATE NOT NULL,
  due_date DATE NULL,
  order_id CHAR(36) NULL,
  order_ref VARCHAR(64) NULL,
  original_invoice_id CHAR(36) NULL,
  account_id CHAR(36) NOT NULL,
  party_name VARCHAR(191) NOT NULL,
  party_gstin VARCHAR(32) NULL,
  supplier_gstin VARCHAR(32) NULL,
  buyer_state_code VARCHAR(8) NULL,
  party_phone VARCHAR(64) NOT NULL DEFAULT '',
  party_address TEXT NULL,
  party_zone VARCHAR(120) NOT NULL DEFAULT '',
  party_tier VARCHAR(32) NOT NULL DEFAULT 'retailer',
  booked_by_name VARCHAR(120) NULL,
  tax_mode VARCHAR(32) NOT NULL DEFAULT 'NONE',
  subtotal DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  freight_charge DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  taxable_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  cgst_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  sgst_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  igst_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  round_off DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  grand_total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(24) NOT NULL DEFAULT 'Issued',
  reason VARCHAR(255) NULL,
  notes TEXT NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_invoices_date (doc_date),
  INDEX idx_invoices_account (account_id),
  INDEX idx_invoices_order (order_id),
  INDEX idx_invoices_type_status_acc (doc_type, status, account_id),
  INDEX idx_invoices_type_date (doc_type, doc_date),
  INDEX idx_invoices_orig (original_invoice_id),
  CONSTRAINT fk_invoices_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
  CONSTRAINT fk_invoices_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
  CONSTRAINT fk_invoices_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoice_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  invoice_id CHAR(36) NOT NULL,
  product_id INT NULL,
  item_name VARCHAR(191) NOT NULL,
  hsn_code VARCHAR(32) NOT NULL DEFAULT '33074100',
  fragrance VARCHAR(191) NOT NULL DEFAULT 'Standard',
  qty INT NOT NULL DEFAULT 1,
  unit_label VARCHAR(32) NOT NULL DEFAULT 'Outer',
  rate DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  scheme_applied VARCHAR(191) NULL,
  gst_pct DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  taxable_value DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  tax_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  line_total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  INDEX idx_invoice_items_inv (invoice_id),
  CONSTRAINT fk_invoice_items_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS party_payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  payment_date DATE NOT NULL,
  account_id CHAR(36) NOT NULL,
  invoice_id CHAR(36) NULL,
  order_id CHAR(36) NULL,
  entry_type VARCHAR(24) NOT NULL DEFAULT 'PAYMENT',
  payment_mode VARCHAR(32) NOT NULL DEFAULT 'Cash',
  amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  reference_no VARCHAR(128) NULL,
  proof_url VARCHAR(255) NULL,
  notes TEXT NULL,
  verification_status VARCHAR(32) NOT NULL DEFAULT 'Verified',
  collected_by CHAR(36) NULL,
  verified_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_party_payments_date (payment_date),
  INDEX idx_party_payments_acc (account_id),
  INDEX idx_party_payments_verify (entry_type, verification_status, payment_date),
  INDEX idx_party_payments_acc_verify (account_id, verification_status, entry_type),
  CONSTRAINT fk_party_payments_acc FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
  CONSTRAINT fk_party_payments_inv FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL,
  CONSTRAINT fk_party_payments_ord FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
  CONSTRAINT fk_party_payments_col FOREIGN KEY (collected_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_party_payments_ver FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  order_id CHAR(36) NOT NULL,
  action_type VARCHAR(40) NOT NULL,
  before_total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  after_total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  before_summary TEXT NULL,
  after_summary TEXT NULL,
  reason TEXT NULL,
  acted_by CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_order_audit_created (created_at),
  INDEX idx_order_audit_order (order_id),
  CONSTRAINT fk_order_audit_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_order_audit_user FOREIGN KEY (acted_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS delivery_trips (
  id CHAR(36) PRIMARY KEY,
  trip_date DATE NOT NULL,
  trip_code VARCHAR(40) NOT NULL,
  zone_name VARCHAR(120) NOT NULL DEFAULT 'All',
  driver_id CHAR(36) NULL,
  vehicle_no VARCHAR(64) NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Open',
  expected_cash DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  actual_cash_handed DECIMAL(12,2) NULL,
  handover_notes TEXT NULL,
  dispatched_by CHAR(36) NULL,
  verified_by CHAR(36) NULL,
  verified_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_delivery_trips_date (trip_date),
  INDEX idx_delivery_trips_driver (driver_id, trip_date),
  CONSTRAINT fk_delivery_trips_driver FOREIGN KEY (driver_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_delivery_trips_disp FOREIGN KEY (dispatched_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_delivery_trips_ver FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS field_feedbacks (
  id CHAR(36) PRIMARY KEY,
  feedback_date DATE NOT NULL,
  submitted_by CHAR(36) NOT NULL,
  account_id CHAR(36) NULL,
  zone_name VARCHAR(120) NULL,
  category VARCHAR(80) NOT NULL,
  other_specify VARCHAR(191) NULL,
  review_text TEXT NOT NULL,
  photo_urls JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_field_feedbacks_date (feedback_date),
  INDEX idx_field_feedbacks_user (submitted_by),
  CONSTRAINT fk_ff_user FOREIGN KEY (submitted_by) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ff_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rep_beat_shops (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  beat_date DATE NOT NULL,
  sales_rep_id CHAR(36) NOT NULL,
  sort_order INT NOT NULL DEFAULT 1,
  shop_name VARCHAR(191) NOT NULL,
  phone VARCHAR(64) NULL,
  zone_name VARCHAR(120) NULL,
  account_tier VARCHAR(32) NULL,
  notes VARCHAR(255) NULL,
  matched_account_id CHAR(36) NULL,
  assigned_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_rbs_rep_date (sales_rep_id, beat_date),
  CONSTRAINT fk_rbs_rep FOREIGN KEY (sales_rep_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_rbs_account FOREIGN KEY (matched_account_id) REFERENCES accounts(id) ON DELETE SET NULL,
  CONSTRAINT fk_rbs_assigner FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
