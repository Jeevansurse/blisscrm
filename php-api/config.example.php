<?php
// Copy to config.php on the server with actual database credentials.
return [
    'db_host' => getenv('DB_HOST') ?: '127.0.0.1',
    'db_port' => getenv('DB_PORT') ?: '3306',
    'db_name' => getenv('DB_NAME') ?: 'YOUR_DB_NAME',
    'db_user' => getenv('DB_USER') ?: 'YOUR_DB_USER',
    'db_pass' => getenv('DB_PASS') ?: 'YOUR_DB_PASSWORD',
    'session_ttl_days' => 14,
];
