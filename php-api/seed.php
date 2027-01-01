<?php
/**
 * Idempotent MySQL schema & seed runner for Bliss Premium Agarbatti CRM.
 * Run via CLI: php seed.php
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

date_default_timezone_set('Asia/Kolkata');

$configPath = __DIR__ . '/config.php';
if (!file_exists($configPath)) {
    fwrite(STDERR, "Missing config.php in " . __DIR__ . "\n");
    exit(1);
}
$config = require $configPath;

$dsn = sprintf(
    'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
    $config['db_host'],
    $config['db_port'],
    $config['db_name']
);

$pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
$pdo->exec("SET time_zone = '+05:30'");
$pdo->exec("SET NAMES utf8mb4");

function seed_uuid_v4(): string
{
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

// 1. Apply schema.sql statements cleanly
$schemaRaw = str_replace("\r\n", "\n", (string)file_get_contents(__DIR__ . '/schema.sql'));
$schemaNoComments = preg_replace('/^--.*$/m', '', $schemaRaw) ?? $schemaRaw;
$statements = array_filter(array_map('trim', explode(";\n", $schemaNoComments)));
foreach ($statements as $stmt) {
    $clean = trim($stmt, "; \t\n\r");
    if ($clean === '') {
        continue;
    }
    $pdo->exec($clean);
}
echo "Schema applied.\n";

// 2. Seed users if empty
$userCount = (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
if ($userCount === 0) {
    $defaultPasswordHash = password_hash('Bliss@2026', PASSWORD_DEFAULT);
    $seedUsers = [
        ['Chairman (Owner)', 'owner@blisscrm.in', '9999999991', 'owner', 'All'],
        ['Super Admin', 'admin@blisscrm.in', '7769033290', 'superadmin', 'All'],
        ['Sales Manager', 'manager@blisscrm.in', '9999999992', 'sales_manager', 'All'],
        ['Mr. Nagori Saiffuddin', 'nagori@blisscrm.in', '9999999993', 'sales_rep', 'Badnapur & Karmad'],
        ['Sales Rep 2', 'rep2@blisscrm.in', '9999999994', 'sales_rep', 'Zone 2'],
        ['Sales Rep 3', 'rep3@blisscrm.in', '9999999995', 'sales_rep', 'Zone 3'],
        ['Production Supervisor', 'factory@blisscrm.in', '9999999996', 'production', 'Factory'],
    ];
    $stmt = $pdo->prepare(
        'INSERT INTO users (id, email, full_name, phone, password_hash, role, assigned_zone, is_active)
         VALUES (:id, :email, :full_name, :phone, :password_hash, :role, :assigned_zone, 1)'
    );
    foreach ($seedUsers as [$name, $email, $phone, $role, $zone]) {
        $stmt->execute([
            ':id' => seed_uuid_v4(),
            ':email' => $email,
            ':full_name' => $name,
            ':phone' => $phone,
            ':password_hash' => $defaultPasswordHash,
            ':role' => $role,
            ':assigned_zone' => $zone,
        ]);
    }
    echo "Seeded 7 team users (default password: Bliss@2026).\n";
}

// 3. Seed 12 Master Products if empty
$prodCount = (int)$pdo->query('SELECT COUNT(*) FROM products')->fetchColumn();
if ($prodCount === 0) {
    $seedProducts = [
        [1, 'Regular Agarbatti', 'Zipper 100g', '100 Gm', '55+15', ['Lavender + Lavender Gold', 'Lal Pari + Desi Gulab', 'Kasturi + White Mask', 'Kesar Chandan + SF', 'Denim + Melon Magic', 'Kaccha Bela + Rajnigandha'], '75.00', '1 Outer = 24+4', 24, 4, 20],
        [2, 'Premium Agarbatti', 'Zipper 120g', '120 Gm', '90', ['Pineapple-Z', 'Ratrani'], '90.00', '1 Outer = 24+2', 24, 2, 20],
        [3, 'Regular Agarbatti', 'Latkan 20g (Regular)', '20 Gm', '15', ['Lavender', 'Lal Pari', 'Kasturi', 'Kesar Chandan', 'Denim', 'Kaccha Bela'], '15.00', '1 Outer = 24+6', 24, 6, 20],
        [4, 'Premium Agarbatti', 'Latkan 20g (Premium)', '20 Gm', '15', ['Pineapple-Z', 'Ratrani'], '15.00', '1 Outer = 24+6', 24, 6, 20],
        [5, 'Premium Agarbatti', 'Maharaja Loban 250g', '250 Gm', '87', ['Natural Loban'], '120.00', 'Slab Based', 1, 0, 20],
        [6, 'Premium Agarbatti', 'Maharaja Loban 500g', '500 Gm', '173', ['Natural Loban'], '220.00', 'Slab Based', 1, 0, 20],
        [7, 'Premium Agarbatti', 'Maharaja Loban 1Kg', '1 Kg', '350', ['Natural Loban'], '400.00', 'Slab Based', 1, 0, 20],
        [8, 'Nath Special', 'Davna Agarbatti', '100 Gm', '55', ['Davana'], '106.00', 'Standard', 1, 0, 20],
        [9, 'Combo Packs', 'Prabhu Milan Jumbo 4-in-1', '400 Gm', '260', ['Champa Neo', 'Sukhad Chandan', 'Sai Flora', 'Prabhu Milan'], '200.00', 'C.D 1% to 2% as per qty', 1, 0, 20],
        [10, 'Dhoop Stick', 'Dhoop Stick 6-in-1 Box', 'Box', '10+1', ['Lavender', 'Lal Pari', 'Kasturi', 'Kesar Chandan', 'Denim', 'Kaccha Bela', 'Chandan', 'Satin Fantasy', 'Mogra'], '90.00', 'Standard Box', 1, 0, 20],
        [11, 'Ultra Premium', 'Flora Masala 50g', '50 Gm', '11', ['Flora Masala'], '150.00', 'Slab Based', 1, 0, 20],
        [12, 'Ultra Premium', 'Flora Masala 100g', '100 Gm', '22', ['Flora Masala'], '360.00', 'Slab Based', 1, 0, 20],
        [13, 'Combo Packs', 'Mixed 20gm Latkan', '20 Gm', null, ['Mixed Assorted'], '180.00', 'Standard Outer', 1, 0, 20],
        [14, 'Combo Packs', 'Mixed 100 gm Zipper', '100 Gm', null, ['Mixed Assorted'], '840.00', 'Standard Outer', 1, 0, 20],
        [24, 'Premium Agarbatti', 'Loban Agarbatti (Maharaja) 30g', '30 Gm', null, ['Natural Loban'], '18.00', '1 Outer = 12+1', 12, 1, 20],
        [25, 'Samrani', 'Samrani Cup (Cow Dung)', '15 Pcs Box', '15 Pcs', ['Multi Fragrance'], '180.00', 'Standard Box', 1, 0, 20],
    ];
    $stmt = $pdo->prepare(
        'INSERT INTO products (id, category, product_name, weight_label, stick_count, fragrances, mrp, scheme_label, outer_paid_qty, outer_free_qty, min_stock_outers, is_active)
         VALUES (:id, :category, :name, :weight, :sticks, :fragrances, :mrp, :scheme, :paid, :free, :min_stock, 1)'
    );
    foreach ($seedProducts as [$id, $cat, $name, $weight, $sticks, $fragrances, $mrp, $scheme, $paid, $free, $minStock]) {
        $stmt->execute([
            ':id' => $id,
            ':category' => $cat,
            ':name' => $name,
            ':weight' => $weight,
            ':sticks' => $sticks,
            ':fragrances' => json_encode($fragrances, JSON_UNESCAPED_UNICODE),
            ':mrp' => $mrp,
            ':scheme' => $scheme,
            ':paid' => $paid,
            ':free' => $free,
            ':min_stock' => $minStock,
        ]);
    }
    echo "Seeded 12 products.\n";
}

// 4. Seed 3-tier product prices if empty
$priceCount = (int)$pdo->query('SELECT COUNT(*) FROM product_prices')->fetchColumn();
if ($priceCount === 0) {
    $seedPrices = [
        [1, 'retailer', 840, 35, '840/outer | 35/pc w/o scheme'],
        [1, 'wholesaler', 743.40, null, '743.4/outer (11.5% off Retailer)'],
        [1, 'distributor', 705.60, null, '705.6/outer (16% off Retailer)'],
        [2, 'retailer', 1080, 45, '1080/outer | 1 Outer = 24+2'],
        [2, 'wholesaler', 955.80, null, '955.8/outer (11.5% off Retailer)'],
        [2, 'distributor', 907.20, null, '907.2/outer (16% off Retailer)'],
        [3, 'retailer', 180, 7.50, '180 (24+6) | 7.5/pc'],
        [3, 'wholesaler', 159.30, null, '159.3/outer (11.5% off Retailer)'],
        [3, 'distributor', 151.20, null, '151.2/outer (16% off Retailer)'],
        [4, 'retailer', 180, 7.50, '180 (24+6) | 7.5/pc'],
        [4, 'wholesaler', 159.30, null, '159.3/outer (11.5% off Retailer)'],
        [4, 'distributor', 151.20, null, '151.2/outer (16% off Retailer)'],
        [5, 'retailer', 120, 120, 'MRP Listed'],
        [5, 'wholesaler', 106.20, null, '106.2 (11.5% off Retailer)'],
        [5, 'distributor', 100.80, null, '100.8 (16% off Retailer)'],
        [6, 'retailer', 220, 220, 'MRP Listed'],
        [6, 'wholesaler', 194.70, null, '194.7 (11.5% off Retailer)'],
        [6, 'distributor', 184.80, null, '184.8 (16% off Retailer)'],
        [7, 'retailer', 400, 400, 'MRP Listed'],
        [7, 'wholesaler', 354.00, null, '354.0 (11.5% off Retailer)'],
        [7, 'distributor', 336.00, null, '336.0 (16% off Retailer)'],
        [8, 'retailer', 55, 55, 'Per pc'],
        [8, 'wholesaler', 48.70, 48.70, '48.7/pc (11.5% off Retailer)'],
        [8, 'distributor', 46.20, 46.20, '46.2/pc (16% off Retailer)'],
        [9, 'retailer', 135, 135, '1-2% CD'],
        [9, 'wholesaler', 119.50, 119.50, '119.5 (11.5% off Retailer)'],
        [9, 'distributor', 113.40, 113.40, '113.4 (16% off Retailer)'],
        [10, 'retailer', 42, 42, 'Per box'],
        [10, 'wholesaler', 37.20, 37.20, '37.2/box (11.5% off Retailer)'],
        [10, 'distributor', 35.30, 35.30, '35.3/box (16% off Retailer)'],
        [11, 'retailer', 120, 120, 'Per pc'],
        [11, 'wholesaler', 106.20, null, '106.2 (11.5% off Retailer)'],
        [11, 'distributor', 100.80, null, '100.8 (16% off Retailer)'],
        [12, 'retailer', 200, 200, '200/pc'],
        [12, 'wholesaler', 177.00, null, '177.0 (11.5% off Retailer)'],
        [12, 'distributor', 168.00, null, '168.0 (16% off Retailer)'],
        [13, 'retailer', 180, 180, '180/outer'],
        [13, 'wholesaler', 159.30, 159.30, '159.3/outer (11.5% off Retailer)'],
        [13, 'distributor', 151.20, 151.20, '151.2/outer (16% off Retailer)'],
        [14, 'retailer', 840, 840, '840/outer'],
        [14, 'wholesaler', 743.40, 743.40, '743.4/outer (11.5% off Retailer)'],
        [14, 'distributor', 705.60, 705.60, '705.6/outer (16% off Retailer)'],
        [24, 'retailer', 100, 100, '100/outer (12+1)'],
        [24, 'wholesaler', 88.50, 88.50, '88.5/outer (11.5% off Retailer)'],
        [24, 'distributor', 84.00, 84.00, '84.0/outer (16% off Retailer)'],
        [25, 'retailer', 120, 120, '120/box (15 pcs)'],
        [25, 'wholesaler', 106.20, 106.20, '106.2/box (11.5% off Retailer)'],
        [25, 'distributor', 100.80, 100.80, '100.8/box (16% off Retailer)'],
    ];
    $stmt = $pdo->prepare(
        'INSERT INTO product_prices (product_id, tier, price_with_scheme, price_without_scheme, notes)
         VALUES (:pid, :tier, :with_scheme, :without_scheme, :notes)'
    );
    foreach ($seedPrices as [$pid, $tier, $withScheme, $withoutScheme, $notes]) {
        $stmt->execute([
            ':pid' => $pid,
            ':tier' => $tier,
            ':with_scheme' => number_format((float)$withScheme, 2, '.', ''),
            ':without_scheme' => $withoutScheme !== null ? number_format((float)$withoutScheme, 2, '.', '') : null,
            ':notes' => $notes,
        ]);
    }
    echo "Seeded 36 product_prices rows.\n";
}

// 5. Seed Accounts if empty
$accCount = (int)$pdo->query('SELECT COUNT(*) FROM accounts')->fetchColumn();
if ($accCount === 0) {
    $seedAccounts = [
        ['Shree Balaji General Stores', '08087022143', 'retailer', 'Badnapur', 'Balaji Complex, Badnapur', 'Very High'],
        ['Rathi General Stores', '0000000000', 'retailer', 'Badnapur', 'Pachod Road, Near Bharat Gas Agency, Badnapur', 'Very High'],
        ['JP Kirana & General Store', '09766644300', 'retailer', 'Badnapur', 'Makkah Masjid, Badnapur', 'Very High'],
        ['Salim Kirana & General Stores', '09765698888', 'retailer', 'Badnapur', 'Bajar Road, Near Tipu Sultan Chowk, Inamdar Colony', 'Very High'],
        ['Shifa Bangles And General Store', '0000000000', 'retailer', 'Badnapur', 'Shivaji Chowk, Near Bajar Galli', 'Very High'],
        ['Raj General Store', '8055195170', 'retailer', 'Karmad', 'Near Railway Station, Karmad', 'High'],
        ['Purnanand Provision', '8007444477', 'retailer', 'Dadhadi', 'Opp. Shivaji Statue, Dadhadi', 'High'],
        ['Shaha General Store', '8806948386', 'retailer', 'Karmad', 'Sevga Road, Karmad', 'High'],
        ['Samyak Agency', '9421312575', 'wholesaler', 'Dadhadi', 'Ladsawangi Road, Dadhadi', 'High'],
        ['Laxman Shinde General Store', '8378855484', 'retailer', 'Dadhadi', 'Jalna-Aurangabad Road, Dadhadi', 'High'],
        ['Jyotirling Provision & General Store', '9763308361', 'retailer', 'Dadhadi', 'Dudhad, Ladsawangi Road', 'High'],
    ];
    $stmt = $pdo->prepare(
        'INSERT INTO accounts (id, business_name, phone, account_type, zone, address, potential_tier, is_repeat_customer)
         VALUES (:id, :name, :phone, :type, :zone, :address, :potential, 0)'
    );
    foreach ($seedAccounts as [$name, $phone, $type, $zone, $address, $potential]) {
        $stmt->execute([
            ':id' => seed_uuid_v4(),
            ':name' => $name,
            ':phone' => $phone,
            ':type' => $type,
            ':zone' => $zone,
            ':address' => $address,
            ':potential' => $potential,
        ]);
    }
    echo "Seeded 11 initial accounts.\n";
}

// 6. Seed Raw Materials if empty
$rmCount = (int)$pdo->query('SELECT COUNT(*) FROM raw_materials')->fetchColumn();
if ($rmCount === 0) {
    $seedMaterials = [
        ['Unscented Bamboo Sticks', 'kg', '500.00', '100.00'],
        ['Perfume Oil', 'liters', '80.00', '20.00'],
        ['Zipper Pouches', 'pcs', '5000.00', '1000.00'],
        ['Latkan Strips', 'pcs', '4000.00', '1000.00'],
        ['Master Cartons', 'cartons', '250.00', '50.00'],
    ];
    $stmt = $pdo->prepare(
        'INSERT INTO raw_materials (material_name, unit, current_stock, min_reorder_level)
         VALUES (:name, :unit, :stock, :min)'
    );
    foreach ($seedMaterials as [$name, $unit, $stock, $min]) {
        $stmt->execute([
            ':name' => $name,
            ':unit' => $unit,
            ':stock' => $stock,
            ':min' => $min,
        ]);
    }
    echo "Seeded 5 raw materials.\n";
}

// 7. Seed initial opening stock in inventory_ledger if empty
$invCount = (int)$pdo->query('SELECT COUNT(*) FROM inventory_ledger')->fetchColumn();
if ($invCount === 0) {
    $products = $pdo->query('SELECT id, fragrances FROM products ORDER BY id')->fetchAll();
    $stmt = $pdo->prepare(
        'INSERT INTO inventory_ledger (product_id, fragrance, movement_type, qty_outers, reference_note)
         VALUES (:pid, :fragrance, "IN_PRODUCTION", :qty, "Initial opening warehouse stock")'
    );
    foreach ($products as $p) {
        $frags = json_decode((string)$p['fragrances'], true) ?: ['Standard'];
        $stmt->execute([
            ':pid' => (int)$p['id'],
            ':fragrance' => $frags[0],
            ':qty' => 30,
        ]);
    }
    echo "Seeded initial opening stock for 12 SKUs.\n";
}

echo "Seed complete.\n";
