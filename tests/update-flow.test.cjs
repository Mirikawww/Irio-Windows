const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const ts = require('../node_modules/typescript');

// Execute the production hook with controlled React hooks and IPC boundaries.
// No desktop window, network request, installer or real timers are involved.
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/AboutSettings.tsx'), 'utf8');
const labels = source.slice(source.indexOf('const labels ='), source.indexOf('type WindowsUpdateCheck'));
const hook = source.slice(source.indexOf('function useWindowsUpdateCheck'), source.indexOf('export function CreditsSettings'));
const compiled = ts.transpileModule(labels + hook, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const available = (version = '1.2.0', downloaded = false) => ({
  currentVersion: '1.0.0', latestVersion: version, updateAvailable: true, buildingVersion: null, downloaded,
});
function mount(invoke) {
  const slots = [], effects = [], listeners = new Map();
  let cursor = 0, changed = false, output;
  let props = { channel: 'release', version: '1.0.0' };
  function useState(initial) {
    const index = cursor++;
    if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
    return [slots[index].value, next => {
      const old = slots[index].value;
      const value = typeof next === 'function' ? next(old) : next;
      if (!Object.is(old, value)) { slots[index].value = value; changed = true; }
    }];
  }
  function useRef(initial) {
    const index = cursor++;
    if (!slots[index]) slots[index] = { current: initial };
    return slots[index];
  }
  function useEffect(effect, deps) {
    const index = cursor++;
    const old = slots[index];
    if (!old || deps.some((value, i) => !Object.is(value, old.deps[i]))) {
      effects.push(() => { old?.cleanup?.(); slots[index] = { deps, cleanup: effect() }; });
    }
  }
  const useUpdate = new Function('useState', 'useRef', 'useEffect', 'isTauri', 'invoke', 'listen', compiled + '\nreturn useWindowsUpdateCheck;')(
    useState, useRef, useEffect, () => true, invoke,
    async (name, handler) => { listeners.set(name, handler); return () => listeners.delete(name); },
  );
  function render(next = {}) {
    props = { ...props, ...next };
    let count = 0;
    do {
      if (++count > 20) throw Error('Render loop');
      cursor = 0; changed = false;
      output = useUpdate('zh', props.version, props.channel);
      while (effects.length) effects.shift()();
    } while (changed);
    return output;
  }
  return { render, emit: payload => listeners.get('windows-update-download')?.({ payload }),
    unmount: () => { for (const slot of slots) slot?.cleanup?.(); } };
}

test('ignores update results from the channel selected before a switch', async () => {
  const old = deferred();
  const h = mount(() => old.promise);
  const pending = h.render().checkForUpdates();
  h.render({ channel: 'nightly' });
  old.resolve(available());
  await pending;
  assert.deepEqual(h.render().alertNotices, []);
  assert.equal(h.render().checking, false);
  h.unmount();
});

test('a new channel check completes independently of an older pending request', async () => {
  const old = deferred(), next = deferred();
  const calls = [];
  const h = mount((command, args) => { calls.push(args.channel); return args.channel === 'release' ? old.promise : next.promise; });
  const first = h.render().checkForUpdates();
  const second = h.render({ channel: 'nightly' }).checkForUpdates();
  assert.deepEqual(calls, ['release', 'nightly']);
  old.reject(Error('late old failure'));
  await first;
  assert.equal(h.render().checking, true);
  next.resolve(available('2.0.0'));
  await second;
  assert.equal(h.render().alertNotices[0].message, '2.0.0');
  h.unmount();
});

test('a rapid double check starts only one request', async () => {
  const result = deferred(); let calls = 0;
  const h = mount(() => { calls++; return result.promise; });
  const view = h.render();
  const first = view.checkForUpdates(), second = view.checkForUpdates();
  assert.equal(calls, 1);
  result.resolve(available()); await Promise.all([first, second]); h.unmount();
});

test('installation failure retries installation of the downloaded package', async () => {
  const calls = [];
  const h = mount(async command => {
    calls.push(command);
    if (command === 'check_windows_update') return available('1.2.0', true);
    if (command === 'install_windows_build') throw Error('installer unavailable');
    throw Error('Unexpected command ' + command);
  });
  await h.render().checkForUpdates();
  h.render().alertNotices[0].action.onClick();
  await settle();
  const notice = h.render().alertNotices[0];
  assert.match(notice.detail, /installer unavailable/);
  assert.equal(notice.action.label, '重试安装');
  notice.action.onClick(); await settle();
  assert.deepEqual(calls, ['check_windows_update', 'install_windows_build', 'install_windows_build']);
  h.unmount();
});


test('download progress, cancellation and retry remain available', async () => {
  const firstDownload = deferred(), secondDownload = deferred(); let attempt = 0;
  const h = mount(async command => {
    if (command === 'check_windows_update') return available();
    if (command === 'download_windows_update') return (++attempt === 1 ? firstDownload : secondDownload).promise;
    if (command === 'cancel_windows_build_download') return;
    throw Error('Unexpected command ' + command);
  });
  await h.render().checkForUpdates(); h.render().alertNotices[0].action.onClick(); h.render();
  h.emit({ kind: 'progress', version: 'other', received: 90, total: 100 });
  assert.equal(h.render().alertNotices[0].progress, 0);
  h.emit({ kind: 'progress', version: '1.2.0', received: 30, total: 100 });
  assert.equal(h.render().alertNotices[0].progress, 30);
  h.render().alertNotices[0].action.onClick();
  h.emit({ kind: 'cancelled', version: '1.2.0', received: 0, total: null });
  firstDownload.reject('已取消下载'); await settle();
  assert.equal(h.render().alertNotices[0].action.label, '下载');
  h.render().alertNotices[0].action.onClick(); h.render();
  secondDownload.reject('connection lost'); await settle();
  assert.equal(h.render().alertNotices[0].action.label, '重试下载');
  h.unmount();
});

test('download completion offers installation and unmount ignores pending checks', async () => {
  const h = mount(async command => command === 'check_windows_update' ? available() : '/cache/update.msi');
  await h.render().checkForUpdates(); h.render().alertNotices[0].action.onClick(); await settle();
  assert.equal(h.render().alertNotices[0].action.label, '安装'); h.unmount();
  const result = deferred(); const h2 = mount(() => result.promise);
  const pending = h2.render().checkForUpdates(); h2.unmount();
  result.resolve(available()); await pending;
  assert.deepEqual(h2.render().alertNotices, []);
});

test('checking again during a download keeps the progress and cancel action', async () => {
  const download = deferred(); let checks = 0;
  const h = mount(async command => {
    if (command === 'check_windows_update') { checks++; return available(); }
    if (command === 'download_windows_update') return download.promise;
    throw Error('Unexpected command ' + command);
  });
  await h.render().checkForUpdates(); h.render().alertNotices[0].action.onClick(); h.render();
  h.emit({ kind: 'progress', version: '1.2.0', received: 50, total: 100 });
  await h.render().checkForUpdates();
  assert.equal(checks, 1);
  assert.equal(h.render().alertNotices[0].progress, 50);
  assert.equal(h.render().alertNotices[0].action.label, '取消');
  download.resolve('/cache/update.msi'); await settle(); h.unmount();
});


test('rapid download clicks start only one transfer', async () => {
  const download = deferred(); let transfers = 0;
  const h = mount(async command => {
    if (command === 'check_windows_update') return available();
    if (command === 'download_windows_update') { transfers++; return download.promise; }
    throw Error('Unexpected command ' + command);
  });
  await h.render().checkForUpdates(); const notice = h.render().alertNotices[0];
  notice.action.onClick(); notice.action.onClick();
  assert.equal(transfers, 1);
  assert.equal(h.render().busy, true);
  download.resolve('/cache/update.msi'); await settle();
  assert.equal(h.render().busy, false); h.unmount();
});
