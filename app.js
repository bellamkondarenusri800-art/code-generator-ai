const $ = s => document.querySelector(s);
const LANGS = ['Python','Java','C','C++','JavaScript','HTML','CSS','PHP','SQL'];
const HL = {Python:'python',Java:'java',C:'c','C++':'cpp',JavaScript:'javascript',HTML:'xml',CSS:'css',PHP:'php',SQL:'sql'};
const EXT = {Python:'py',Java:'java',C:'c','C++':'cpp',JavaScript:'js',HTML:'html',CSS:'css',PHP:'php',SQL:'sql'};
const MODES = {
  generate:['⚡','Text-to-Code','Convert natural language prompts into code.','Describe what you want to build…'],
  explain:['📖','Code Explanation','Understand any code, line by line.','Paste code to explain…'],
  fix:['🐞','Bug Fixer','Find errors and get corrected code.','Paste the buggy code…'],
  optimize:['🚀','Code Optimization','Improve efficiency and readability.','Paste code to optimize…'],
  convert:['🔁','Code Converter','Translate code between languages.','Paste the code to convert…'],
  document:['📝','Code Documentation','Auto-generate comments and docs.','Paste code to document…']};
const S = { token: localStorage.t, user: JSON.parse(localStorage.u || 'null'), mode: 'generate', out: '', outLang: 'Python', authMode: 'login' };

function toast(m, t = 'ok') { const e = document.createElement('div'); e.className = 'toast ' + t; e.textContent = m; $('#toasts').append(e); setTimeout(() => e.remove(), 3800); }
async function api(p, o = {}) {
  const r = await fetch('/api' + p, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', ...(S.token && { Authorization: 'Bearer ' + S.token }) }, body: o.body && JSON.stringify(o.body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && S.token) logout(true); throw new Error(d.error || 'Request failed.'); }
  return d;
}
const esc = s => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

/* views & nav */
function view(v) { $('#v-home').hidden = v !== 'home'; $('#v-dash').hidden = v !== 'dash'; window.scrollTo(0, 0); if (v === 'dash') loadDash(); }
function go(id) { view('home'); $('#links').classList.remove('open'); setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 30); }
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); } });
$('#burger').onclick = () => $('#links').classList.toggle('open');
$('#theme').onclick = () => { const d = document.documentElement, n = d.dataset.theme === 'dark' ? 'light' : 'dark'; d.dataset.theme = n; localStorage.th = n; $('#theme').textContent = n === 'dark' ? '🌙' : '☀️'; };
if (localStorage.th === 'light') $('#theme').click();

/* auth */
function paintAuth() { $('#authBtn').textContent = S.token ? 'Logout' : 'Login'; $('#dashBtn').hidden = !S.token; }
function openAuth(m) { S.authMode = m; const su = m === 'signup'; $('#mTitle').textContent = su ? 'Create Account' : 'Login'; $('#aName').hidden = !su; $('#aSubmit').textContent = su ? 'Sign Up' : 'Login'; $('#aSwap').textContent = su ? 'log in instead' : 'create an account'; $('#modal').hidden = false; }
function logout(silent) { S.token = null; S.user = null; localStorage.removeItem('t'); localStorage.removeItem('u'); paintAuth(); view('home'); if (!silent) toast('Logged out.'); else toast('Session expired. Please log in again.', 'err'); }
$('#authBtn').onclick = () => S.token ? logout() : openAuth('login');
$('#logoutBtn').onclick = () => logout();
$('#xBtn').onclick = () => $('#modal').hidden = true;
$('#aSwap').onclick = e => { e.preventDefault(); openAuth(S.authMode === 'login' ? 'signup' : 'login'); };
$('#aSubmit').onclick = async () => {
  const body = { email: $('#aMail').value.trim(), password: $('#aPass').value, name: $('#aName').value.trim() };
  if (!body.email || !body.password) return toast('Email and password are required.', 'err');
  try {
    const d = await api('/auth/' + S.authMode, { method: 'POST', body });
    S.token = d.token; S.user = d.user; localStorage.t = d.token; localStorage.u = JSON.stringify(d.user);
    $('#modal').hidden = true; paintAuth(); toast('Welcome, ' + d.user.name + '!');
  } catch (e) { toast(e.message, 'err'); }
};

/* features + generator UI */
const fillLangs = () => ['#lang', '#target'].forEach((s, i) => $(s).innerHTML = LANGS.map(l => `<option>${l}</option>`).join('')); fillLangs(); $('#target').value = 'Java';
$('#featGrid').innerHTML = Object.entries(MODES).map(([k, m]) => `<div class="card" data-mode="${k}"><div class="e">${m[0]}</div><h3>${m[1]}</h3><p>${m[2]}</p></div>`).join('');
$('#tabs').innerHTML = Object.entries(MODES).map(([k, m]) => `<button data-mode="${k}">${m[1]}</button>`).join('');
function setMode(k) {
  S.mode = k; document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.mode === k));
  $('#prompt').placeholder = MODES[k][3]; $('#plabel').textContent = k === 'generate' ? 'Your requirements' : 'Your code';
  $('#llabel').textContent = k === 'generate' ? 'Programming language' : 'Language of this code'; $('#tgtWrap').hidden = k !== 'convert';
}
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { setMode(b.dataset.mode); if (b.classList.contains('card')) go('generate'); }));
setMode('generate');

function showOutput(text, lang, mode) {
  S.out = text; S.outLang = lang; S.outMode = mode;
  $('#fname').textContent = mode === 'explain' ? 'explanation.txt' : 'code.' + EXT[lang];
  if (mode === 'explain') $('#out').innerHTML = `<div class="txt">${esc(text)}</div>`;
  else { $('#out').innerHTML = `<pre><code class="language-${HL[lang]}">${esc(text)}</code></pre>`; hljs.highlightElement($('#out code')); }
}
$('#genBtn').onclick = async () => {
  if (!S.token) { toast('Please log in to generate code.', 'err'); return openAuth('login'); }
  const prompt = $('#prompt').value.trim();
  if (!prompt) return toast('Please enter your ' + (S.mode === 'generate' ? 'requirements' : 'code') + ' first.', 'err');
  $('#loader').hidden = false; $('#genBtn').disabled = true;
  try {
    const d = await api('/generate', { method: 'POST', body: { prompt, language: $('#lang').value, target: $('#target').value, mode: S.mode } });
    showOutput(d.output, d.language, S.mode); toast('Done! Saved to your history.');
  } catch (e) { toast(e.message, 'err'); }
  finally { $('#loader').hidden = true; $('#genBtn').disabled = false; }
};
$('#clearBtn').onclick = () => { $('#prompt').value = ''; S.out = ''; $('#out').innerHTML = '<p class="empty">Your generated code will appear here.</p>'; $('#fname').textContent = 'output'; };
$('#copyBtn').onclick = async () => { if (!S.out) return toast('Nothing to copy yet.', 'err'); try { await navigator.clipboard.writeText(S.out); toast('Copied to clipboard!'); } catch { toast('Copy failed. Select the text manually.', 'err'); } };
$('#dlBtn').onclick = () => {
  if (!S.out) return toast('Nothing to download yet.', 'err');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([S.out], { type: 'text/plain' }));
  a.download = S.outMode === 'explain' ? 'explanation.txt' : 'code.' + EXT[S.outLang]; a.click(); URL.revokeObjectURL(a.href); toast('Download started.');
};
$('#cSend').onclick = () => {
  if (!$('#cName').value.trim() || !/\S+@\S+/.test($('#cMail').value) || !$('#cMsg').value.trim()) return toast('Please fill in all fields with a valid email.', 'err');
  ['#cName', '#cMail', '#cMsg'].forEach(s => $(s).value = ''); toast('Thanks! We will get back to you soon.');
};

/* dashboard */
$('#dashBtn').onclick = () => view('dash');
const row = h => `<div class="item"><div><p>${esc(h.prompt.slice(0, 80))}</p><small>${h.mode} · ${h.language} · ${new Date(h.createdAt).toLocaleString()}</small></div>
<div><button title="Open" data-open="${h._id}">↗</button><button title="Favorite" data-fav="${h._id}">${h.favorite ? '★' : '☆'}</button><button title="Delete" data-del="${h._id}">🗑</button></div></div>`;
let CACHE = [];
async function loadDash(q = '') {
  try {
    const [st, hist, favs] = await Promise.all([api('/stats'), api('/history?q=' + encodeURIComponent(q)), api('/history?fav=1')]);
    CACHE = [...hist, ...favs];
    $('#stats').innerHTML = [['Total generated codes', st.total], ['Favorites', st.favorites], ['Generated today', st.today]].map(([l, v]) => `<div class="panel stat"><b>${v}</b>${l}</div>`).join('');
    const none = '<p class="empty">Nothing here yet.</p>';
    $('#hist').innerHTML = hist.map(row).join('') || none; $('#favs').innerHTML = favs.map(row).join('') || none;
    $('#recent').innerHTML = hist.slice(0, 4).map(row).join('') || none;
    $('#profile').innerHTML = `<p><b>${esc(S.user.name)}</b></p><p>${esc(S.user.email)}</p><p><small>Member since ${new Date(S.user.joined).toLocaleDateString()}</small></p><br>`;
  } catch (e) { toast(e.message, 'err'); }
}
$('#search').oninput = (() => { let t; return e => { clearTimeout(t); t = setTimeout(() => loadDash(e.target.value), 300); }; })();
$('#v-dash').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.dataset.fav) { await api(`/history/${b.dataset.fav}/favorite`, { method: 'POST' }); loadDash($('#search').value); }
    if (b.dataset.del) { await api('/history/' + b.dataset.del, { method: 'DELETE' }); toast('Deleted.'); loadDash($('#search').value); }
    if (b.dataset.open) { const h = CACHE.find(x => x._id === b.dataset.open); go('generate'); setMode(h.mode); $('#lang').value = h.language; $('#prompt').value = h.prompt; showOutput(h.output, h.language, h.mode); }
  } catch (err) { toast(err.message, 'err'); }
});
paintAuth();
