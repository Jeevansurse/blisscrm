import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

const USER_DATA_DIR = path.join(os.tmpdir(), 'bliss-crm-sw-verify');
fs.rmSync(USER_DATA_DIR, { recursive: true, force: true });
fs.mkdirSync(USER_DATA_DIR, { recursive: true });

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res);
      this.ws.addEventListener('error', rej);
    });
    this.ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message));
        else res(m.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJS(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    return r.result?.value;
  }
  close() { this.ws.close(); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const chrome = spawn(findChrome(), [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=9236', `--user-data-dir=${USER_DATA_DIR}`, 'about:blank'
  ], { stdio: 'ignore' });

  try {
    let wsUrl = null;
    for (let i = 0; i < 40; i++) {
      try {
        const list = await (await fetch('http://127.0.0.1:9236/json/list')).json();
        wsUrl = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
        if (wsUrl) break;
      } catch {}
      await sleep(250);
    }
    const cdp = new CDPClient(wsUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    await cdp.send('Page.navigate', { url: 'https://blisscrm.voxorbit.in/' });
    for (let i = 0; i < 20; i++) {
      const title = await cdp.evalJS(`document.title`);
      const swState = await cdp.evalJS(`navigator.serviceWorker?.controller?.state || null`);
      if (title === 'Bliss Premium Agarbatti CRM' && swState === 'activated') {
        console.log('CRM + active SW ready:', { title, swState });
        break;
      }
      await sleep(500);
    }

    const swText = await cdp.evalJS(`fetch('/sw-v2.js').then(r => r.text())`);
    console.log('Active sw-v2.js NavigationRoute:', swText.slice(swText.indexOf('NavigationRoute')));

    await cdp.send('Page.navigate', { url: 'https://blisscrm.voxorbit.in/how-to-use.html' });
    await sleep(3000);
    console.log('Guide check:', await cdp.evalJS(`({
      href: location.href,
      title: document.title,
      h1: document.querySelector('h1')?.textContent,
      imgsTotal: document.querySelectorAll('img').length
    })`));

    cdp.close();
  } finally {
    chrome.kill('SIGKILL');
    fs.rmSync(USER_DATA_DIR, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
