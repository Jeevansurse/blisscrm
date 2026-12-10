import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(REPO_ROOT, 'docs', 'screenshots');
const USER_DATA_DIR = path.join(os.tmpdir(), 'bliss-crm-screenshots-profile');
const BASE_URL = process.env.CRM_BASE_URL || 'https://crm.blisspremiumagarbatti.com';
const LOGIN_ID = process.env.CRM_LOGIN_ID || '';
const LOGIN_PASS = process.env.CRM_LOGIN_PASS || '';

if (!LOGIN_ID || !LOGIN_PASS) {
  console.error('Set CRM_LOGIN_ID and CRM_LOGIN_PASS environment variables before running.');
  process.exit(1);
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Google Chrome executable not found. Set CHROME_PATH env variable.');
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.rmSync(USER_DATA_DIR, { recursive: true, force: true });
fs.mkdirSync(USER_DATA_DIR, { recursive: true });

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJS(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || 'JS eval error');
    }
    return res.result?.value;
  }

  async screenshot(filename) {
    const outPath = path.join(OUT_DIR, filename);
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
    console.log(`Saved ${filename} (${Math.round(fs.statSync(outPath).size / 1024)} KB)`);
  }

  close() {
    this.ws.close();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForSelector(cdp, selector, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = await cdp.evalJS(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (found) return;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for selector: ${selector}`);
}

async function clickButtonByText(cdp, text) {
  const clicked = await cdp.evalJS(`(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    const match = btns.find(b => b.textContent && b.textContent.trim().includes(${JSON.stringify(text)}) && b.offsetParent !== null);
    if (!match) return false;
    match.click();
    return true;
  })()`);
  if (!clicked) throw new Error(`Button not found: ${text}`);
}

async function setInput(cdp, selector, value) {
  const ok = await cdp.evalJS(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error(`Input not found: ${selector}`);
}

async function main() {
  const chrome = spawn(
    findChrome(),
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=9235',
      `--user-data-dir=${USER_DATA_DIR}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  try {
    let wsUrl = null;
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch('http://127.0.0.1:9235/json/list');
        const list = await res.json();
        const page = list.find((t) => t.type === 'page');
        if (page?.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {}
      await sleep(250);
    }
    if (!wsUrl) throw new Error('Chrome CDP endpoint did not start');

    const cdp = new CDPClient(wsUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: BASE_URL });
    await waitForSelector(cdp, 'input[type="password"]');
    await sleep(600);
    await cdp.screenshot('01-sign-in-screen.png');

    await setInput(cdp, 'input[autocomplete="username"]', LOGIN_ID);
    await setInput(cdp, 'input[type="password"]', LOGIN_PASS);
    await clickButtonByText(cdp, 'Sign In to Workspace');
    await waitForSelector(cdp, 'aside nav button');
    await sleep(1000);

    await cdp.screenshot('02-field-sales-orders.png');
    await cdp.evalJS(`window.scrollTo(0, 480)`);
    await sleep(300);
    await cdp.screenshot('02b-field-order-cart.png');
    await cdp.evalJS(`window.scrollTo(0, 0)`);
    await sleep(200);

    await clickButtonByText(cdp, 'New Shop');
    await sleep(300);
    await cdp.screenshot('03-field-new-shop-modal.png');
    await clickButtonByText(cdp, 'Cancel');
    await sleep(200);

    await clickButtonByText(cdp, 'Executive Vitals');
    await sleep(700);
    await cdp.screenshot('04-executive-vitals.png');

    await clickButtonByText(cdp, 'B2B Leads & Surveys');
    await sleep(500);
    await cdp.screenshot('05-b2b-leads-pipeline.png');

    await clickButtonByText(cdp, 'Competitor Survey Log');
    await sleep(400);
    await cdp.screenshot('06-competitor-surveys.png');

    await clickButtonByText(cdp, 'Inventory & Dispatch');
    await sleep(500);
    await cdp.screenshot('07-inventory-dispatch.png');

    await clickButtonByText(cdp, 'Factory, Pricing & Team');
    await sleep(500);
    await cdp.screenshot('08-factory-batches.png');

    await clickButtonByText(cdp, 'Raw Materials');
    await sleep(400);
    await cdp.screenshot('09-raw-materials.png');

    await clickButtonByText(cdp, '3-Tier Master Pricing');
    await sleep(400);
    await cdp.screenshot('10-master-pricing.png');

    await clickButtonByText(cdp, 'Team & Roles');
    await sleep(400);
    await cdp.screenshot('11-team-and-roles.png');

    await cdp.evalJS(`document.querySelector('button[aria-label="Change Password"]').click()`);
    await sleep(300);
    await cdp.screenshot('12-change-password-modal.png');
    await clickButtonByText(cdp, 'Close');
    await sleep(200);

    await clickButtonByText(cdp, 'Field Sales & Orders');
    await sleep(300);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await sleep(500);
    await cdp.screenshot('13-mobile-field-view.png');

    cdp.close();
  } finally {
    chrome.kill('SIGKILL');
    fs.rmSync(USER_DATA_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
