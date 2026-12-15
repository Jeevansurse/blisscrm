const BASE_URL = process.env.CRM_BASE_URL || 'https://crm.blisspremiumagarbatti.com';

async function checkEndpoint(path, expectedStatuses, checkFn, method = 'GET') {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    redirect: 'manual',
    ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}),
  });
  if (!expectedStatuses.includes(res.status)) {
    throw new Error(`${method} ${path} returned ${res.status}, expected ${expectedStatuses.join('/')}`);
  }
  if (checkFn) {
    await checkFn(res);
  }
  console.log(`PASS ${method} ${path} -> ${res.status}`);
}

async function main() {
  await checkEndpoint('/api/health', [200], async (res) => {
    const json = await res.json();
    if (!json?.ok || json?.database !== 'connected') {
      throw new Error(`Unexpected health payload: ${JSON.stringify(json)}`);
    }
  });

  await checkEndpoint('/sw-v2.js', [200], async (res) => {
    const cc = res.headers.get('cache-control') || '';
    if (!cc.includes('no-cache')) {
      throw new Error(`Expected no-cache on /sw-v2.js, got "${cc}"`);
    }
  });

  await checkEndpoint('/', [200], async (res) => {
    const html = await res.text();
    if (!html.includes('<div id="root">')) {
      throw new Error('Root HTML missing mount node');
    }
  });

  // Unauthenticated GET guards
  for (const guarded of ['/api/bootstrap', '/api/accounts', '/api/delivery/orders', '/api/tracking/live', '/api/shop-samples', '/api/accounting/overview']) {
    await checkEndpoint(guarded, [401], null, 'GET');
  }

  // Unauthenticated POST guards
  for (const guarded of ['/api/orders', '/api/accounts', '/api/leads/bulk', '/api/products', '/api/sample-products', '/api/users', '/api/shop-samples', '/api/accounting/invoices', '/api/accounting/payments']) {
    await checkEndpoint(guarded, [401], null, 'POST');
  }

  // Ensure config.php remains inaccessible
  await checkEndpoint('/api/config.php', [404]);

  console.log('ALL_LIVE_SMOKE_CHECKS_PASSED');
}

main().catch((err) => {
  console.error('SMOKE_TEST_FAILED:', err.message);
  process.exit(1);
});
