const builtIn = [
  { id: 'preview', name: 'Social preview · 15 s', size: '480x854', aspect: '9:16', duration: '15', 'require-audio': true },
  { id: 'master', name: 'Vertical master · 1080p', size: '1080x1920', aspect: '9:16', 'require-audio': true },
  { id: 'silent', name: 'Silent animation · 1080p', size: '1080x1920', aspect: '9:16', fps: '30' },
];
const defaults = { codec: 'h264', tolerance: '0.10' };
const key = 'kenny-export-presets-v1';
const selection = document.querySelector('#preset');
const summary = document.querySelector('#preset-summary');
const form = document.querySelector('#preset-form');
const message = document.querySelector('#preset-message');
const chooser = document.querySelector('#choose');
const dropZone = document.querySelector('#drop-zone');
const fileInput = document.querySelector('#files');
const results = document.querySelector('#results');
const status = document.querySelector('#check-status');
const clear = document.querySelector('#clear');
let saved = [];
let selected = 'preview';
let busy = false;

try {
  const state = JSON.parse(localStorage.getItem(key));
  if (Array.isArray(state?.presets)) saved = state.presets;
  selected = state?.selected ?? selected;
} catch {
  // The built-in presets also work with browser storage disabled.
}

function persist() {
  try {
    localStorage.setItem(key, JSON.stringify({ presets: saved, selected }));
    return true;
  } catch {
    return false;
  }
}

function activePreset() {
  const preset = [...builtIn, ...saved].find(({ id }) => id === selected) ?? builtIn[0];
  return { ...defaults, ...preset };
}

function loadPreset() {
  const preset = activePreset();
  selected = preset.id;
  selection.replaceChildren(...[...builtIn, ...saved].map(({ id, name }) => new Option(name, id)));
  selection.value = selected;
  summary.textContent = [
    preset.size?.replace('x', ' × '), preset.aspect, preset.duration && `${preset.duration} s`,
    preset.fps && `${preset.fps} fps`, preset.codec.toUpperCase(),
    preset['require-audio'] ? 'Audio required' : 'Audio optional',
  ].filter(Boolean).join(' · ');
  const standard = builtIn.some(({ id }) => id === selected);
  for (const field of form.querySelectorAll('input')) {
    if (field.type === 'checkbox') field.checked = Boolean(preset[field.name]);
    else if (field.name === 'name') field.value = standard ? `${preset.name} copy` : preset.name;
    else field.value = preset[field.name] ?? '';
  }
}

selection.addEventListener('change', () => {
  selected = selection.value;
  message.textContent = '';
  persist();
  loadPreset();
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (busy) return;
  const fields = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, value.trim()]));
  if (!fields.name || !fields.codec) {
    message.textContent = 'Enter a name and codec.';
    return;
  }
  if (fields.fps) {
    const [numerator, denominator = '1'] = fields.fps.split('/');
    const rate = Number(numerator) / Number(denominator);
    if (!Number.isFinite(rate) || rate <= 0) {
      message.textContent = 'Enter a positive frame rate, such as 24 or 30000/1001.';
      return;
    }
  }
  const normalized = fields.name.toLowerCase();
  if (builtIn.some((preset) => preset.name.toLowerCase() === normalized)) {
    message.textContent = 'Choose a different name for your custom preset.';
    return;
  }
  const existing = saved.find((preset) => preset.name.toLowerCase() === normalized);
  selected = existing?.id ?? crypto.randomUUID();
  saved = saved.filter(({ id }) => id !== selected);
  saved.push({ ...fields, id: selected, 'require-audio': fields['require-audio'] === 'on' });
  const persisted = persist();
  loadPreset();
  message.textContent = persisted ? 'Preset saved.' : 'Preset available for this session. Browser storage is unavailable.';
});

function element(tag, text, className) {
  const item = document.createElement(tag);
  item.textContent = text;
  if (className) item.className = className;
  return item;
}

function renderResult(result, presetName) {
  const row = element('li', '', `result ${result.status.toLowerCase()}`);
  const title = element('h3', '');
  title.append(element('span', result.status, 'status'), result.file);
  row.append(title, element('p', presetName, 'meta'));
  if (result.error) {
    row.append(element('p', result.error, 'meta'));
  } else {
    row.append(element('p', [
      `${result.width} × ${result.height}`, result.codec.toUpperCase(),
      `${result.duration?.toFixed(3) ?? '?'} s`, `${result.fps?.toFixed(3) ?? '?'} fps`,
      result.audio.length ? `Audio ${result.audio.join(', ')}` : 'No audio track',
    ].join(' · '), 'meta'));
    if (result.failures.length) {
      const failures = element('ul', '');
      failures.append(...result.failures.map((failure) => element('li', failure)));
      row.append(failures);
    }
  }
  results.append(row);
}

async function checkFiles(files) {
  if (busy || files.length === 0) return;
  const { id, name, ...spec } = activePreset();
  busy = true;
  chooser.disabled = selection.disabled = clear.disabled = true;
  const counts = { PASS: 0, FAIL: 0, ERROR: 0 };
  try {
    for (const [index, file] of files.entries()) {
      status.textContent = `Checking ${index + 1} of ${files.length} · ${file.name}`;
      let result;
      try {
        if (file.size === 0 || file.size > 256 * 1024 * 1024) {
          throw new Error('Select a nonempty video of 256 MiB or less.');
        }
        const params = new URLSearchParams({ name: file.name });
        for (const [key, value] of Object.entries(spec)) {
          if (value !== '') params.set(key, String(value));
        }
        const response = await fetch(`/check?${params}`, {
          method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        result = data;
      } catch (error) {
        result = { file: file.name, status: 'ERROR', error: error.message };
      }
      counts[result.status]++;
      renderResult(result, name);
    }
  } finally {
    busy = false;
    chooser.disabled = selection.disabled = clear.disabled = false;
    clear.hidden = results.children.length === 0;
    status.textContent = `${files.length} checked · ${counts.PASS} passed · ${counts.FAIL} failed · ${counts.ERROR} errors`;
  }
}

chooser.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  checkFiles([...fileInput.files]);
  fileInput.value = '';
});
dropZone.addEventListener('dragover', (event) => {
  event.preventDefault();
  dropZone.classList.add('active');
});
dropZone.addEventListener('dragleave', (event) => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove('active');
});
dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('active');
  checkFiles([...event.dataTransfer.files]);
});
for (const event of ['dragover', 'drop']) {
  document.addEventListener(event, (drag) => drag.preventDefault());
}
clear.addEventListener('click', () => {
  results.replaceChildren();
  clear.hidden = true;
  status.textContent = 'Select a preset and add your exports.';
  chooser.focus();
});

loadPreset();
