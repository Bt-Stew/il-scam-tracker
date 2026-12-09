/*!
 * BBB Scam Stop tier shield, v2 (TEST BUILD)
 * Built by X1 Marketing for BBB of Central Illinois.
 *
 * Shows a live membership shield for one sponsor. The state comes from a
 * read-only status record, never from the visitor's clock alone.
 *
 * Embed (one div plus one script tag):
 *   <div id="bbb-scam-stop-shield" data-sponsor-id="SS-xxxxxx"></div>
 *   <script src="https://bt-stew.github.io/il-scam-tracker/shield-v2/shield.js" async></script>
 *
 * Several shields on one page: use data-bbb-scam-stop-shield instead of the id.
 *
 * Optional attributes on the div:
 *   data-theme="light"        "light" (default) or "dark"
 *   data-worker-base="..."    testing only: replace the primary (Worker) endpoint base URL, "" turns it off
 *   data-status-base="..."    testing only: replace the fallback (GitHub Pages) endpoint base URL
 *
 * Display rules:
 *   active, accredited          tier shield, live dot, "Verified active"
 *   past_due inside grace       same as active (grace is 7 days after paid-through)
 *   past_due beyond grace,
 *   inactive, canceled, expired gray "Membership inactive"
 *   pending, unknown id,
 *   unknown status, endpoint
 *   down or bad data            renders nothing
 *   page host not the
 *   registered domain           warning
 * Data source: the Worker endpoint first. If it errors, times out or returns bad
 * data, the same record is read from the GitHub Pages copy. A 404 from either
 * source means unknown id. Results are cached in the browser for 5 minutes.
 */
(function () {
  'use strict';

  var SCRIPT = document.currentScript;
  var BASE = (SCRIPT && SCRIPT.src ? SCRIPT.src : 'https://bt-stew.github.io/il-scam-tracker/shield-v2/shield.js')
    .replace(/[^\/?#]*([?#].*)?$/, '');
  var DEFAULT_STATUS_BASE = BASE + 'status/';   // GitHub Pages records (fallback source)
  var DEFAULT_WORKER_BASE = 'https://bbb-scamstop-shield.x1marketing.workers.dev/status/';   // primary source
  var WORKER_TIMEOUT_MS = 3500;
  var IMG_BASE = BASE + 'img/';
  var VERIFY_URL = 'https://bbbscamstop.com/verify?id=';
  var CACHE_MS = 5 * 60 * 1000;
  var FETCH_TIMEOUT_MS = 6000;
  var GRACE_DAYS = 7;
  var STYLE_ID = 'bbbss2-styles';
  var SELECTOR = '#bbb-scam-stop-shield[data-sponsor-id], [data-bbb-scam-stop-shield][data-sponsor-id]';
  var ID_RE = /^SS-[A-Z0-9]{6}$/;

  var TIERS = {
    'local-scout': { label: 'Local Scout', accent: '#0047BB' },
    'local-guardian': { label: 'Local Guardian', accent: '#183C50' },
    'local-sentinel': { label: 'Local Sentinel', accent: '#B88900' }
  };
  var ACTIVE_STATUSES = { active: 1, accredited: 1, past_due: 1 };
  var INACTIVE_STATUSES = { inactive: 1, canceled: 1, expired: 1 };

  var inflight = {};
  var memoryCache = {};

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = ''
      + '.bbbss2{box-sizing:border-box;display:inline-flex;flex-direction:column;align-items:center;gap:6px;width:220px;'
      + 'padding:14px 12px 12px;border-radius:14px;background:#fff;color:#1a1a1a;border:1px solid #e2e6ec;'
      + 'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;text-align:center;'
      + 'text-decoration:none;line-height:1.3;box-shadow:0 1px 3px rgba(0,0,0,.08);max-width:100%}'
      + 'a.bbbss2:hover,a.bbbss2:focus-visible{box-shadow:0 3px 10px rgba(0,0,0,.16);outline:none}'
      + 'a.bbbss2:focus-visible{outline:2px solid #0047BB;outline-offset:2px}'
      + '.bbbss2 *{box-sizing:border-box}'
      + '.bbbss2-img{display:block;width:150px;height:auto;max-width:100%;border:0}'
      + '.bbbss2-row{display:flex;align-items:center;justify-content:center;gap:7px;font-size:14px;font-weight:700}'
      + '.bbbss2-dot{width:10px;height:10px;border-radius:50%;background:#1a9a45;flex:none;box-shadow:0 0 0 0 rgba(26,154,69,.55);animation:bbbss2-pulse 2s infinite}'
      + '@keyframes bbbss2-pulse{0%{box-shadow:0 0 0 0 rgba(26,154,69,.55)}70%{box-shadow:0 0 0 8px rgba(26,154,69,0)}100%{box-shadow:0 0 0 0 rgba(26,154,69,0)}}'
      + '@media (prefers-reduced-motion:reduce){.bbbss2-dot{animation:none}}'
      + '.bbbss2-name{font-size:12px;color:#5b6472;word-break:break-word}'
      + '.bbbss2-sub{font-size:11px;color:#5b6472}'
      + '.bbbss2-inactive{background:#f3f4f6;border-color:#d4d8de}'
      + '.bbbss2-inactive .bbbss2-row{color:#5b6472}'
      + '.bbbss2-inactive .bbbss2-dot{background:#9aa1ac;animation:none;box-shadow:none}'
      + '.bbbss2-warning{background:#fff8e1;border-color:#e0a800}'
      + '.bbbss2-warning .bbbss2-row{color:#8a5a00}'
      + '.bbbss2-warn-icon{display:inline-block;width:18px;height:18px;border-radius:50%;background:#e0a800;color:#fff;font-weight:800;font-size:13px;line-height:18px;text-align:center;flex:none}'
      + '.bbbss2-dark{background:#0b1b33;border-color:#27406b;color:#fff}'
      + '.bbbss2-dark .bbbss2-name,.bbbss2-dark .bbbss2-sub{color:#c3cde0}'
      + '.bbbss2-dark.bbbss2-inactive{background:#1d232c;border-color:#3a424d}'
      + '.bbbss2-dark.bbbss2-inactive .bbbss2-row{color:#aab2be}'
      + '.bbbss2-dark.bbbss2-warning{background:#3b2f08;border-color:#e0a800}'
      + '.bbbss2-dark.bbbss2-warning .bbbss2-row{color:#ffd45e}';
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.appendChild(document.createTextNode(css));
    (document.head || document.documentElement).appendChild(st);
  }

  function normId(raw) {
    var id = String(raw == null ? '' : raw).replace(/^\s+|\s+$/g, '').toUpperCase();
    return ID_RE.test(id) ? id : null;
  }

  // ---- cache (5 minutes) -------------------------------------------------
  function cacheKey(base, id) { return 'bbbss2:' + base + id; }
  function readCache(key) {
    var now = Date.now(), raw = null, obj = null, stores = ['localStorage', 'sessionStorage'], i;
    for (i = 0; i < stores.length && !raw; i++) {
      try { raw = window[stores[i]].getItem(key); } catch (e) { raw = null; }
    }
    if (raw) { try { obj = JSON.parse(raw); } catch (e2) { obj = null; } }
    if (!obj && memoryCache[key]) obj = memoryCache[key];
    if (obj && typeof obj.t === 'number' && now - obj.t < CACHE_MS && now >= obj.t && obj.r) return obj.r;
    return null;
  }
  function writeCache(key, result) {
    var obj = { t: Date.now(), r: result }, stores = ['localStorage', 'sessionStorage'], i, ok = false;
    memoryCache[key] = obj;
    for (i = 0; i < stores.length && !ok; i++) {
      try { window[stores[i]].setItem(key, JSON.stringify(obj)); ok = true; } catch (e) { /* ignore */ }
    }
  }

  // ---- status fetch ------------------------------------------------------
  function validRecord(d) {
    if (!d || typeof d !== 'object') return false;
    var keys = ['status', 'tier', 'display_name', 'domain', 'paid_through'], i;
    for (i = 0; i < keys.length; i++) {
      if (typeof d[keys[i]] !== 'string') return false;
    }
    return true;
  }

  function fetchRecord(url, timeoutMs) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('no fetch'));
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, timeoutMs) : null;
    var opts = { cache: 'no-cache', credentials: 'omit', mode: 'cors' };
    if (ctl) opts.signal = ctl.signal;
    return fetch(url, opts).then(function (res) {
      if (res.status === 404) return { found: false };
      if (!res.ok) throw new Error('http ' + res.status);
      return res.json().then(function (d) {
        if (!validRecord(d)) throw new Error('bad data');
        return { found: true, data: d };
      });
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      return r;
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  // Resolves {found:false} for an unknown id, {found:true,data} for a record.
  // Tries the Worker first, then the Pages copy. Rejects only when both fail
  // (never cached, never a stale claim).
  function getStatus(workerBase, pagesBase, id) {
    var key = cacheKey(workerBase + '|' + pagesBase, id), hit = readCache(key);
    if (hit) return Promise.resolve(hit);
    if (inflight[key]) return inflight[key];
    var pagesUrl = pagesBase + encodeURIComponent(id) + '.json';
    var first = workerBase
      ? fetchRecord(workerBase + encodeURIComponent(id), WORKER_TIMEOUT_MS).catch(function () {
          return fetchRecord(pagesUrl, FETCH_TIMEOUT_MS);
        })
      : fetchRecord(pagesUrl, FETCH_TIMEOUT_MS);
    var p = first.then(function (r) {
      writeCache(key, r);
      delete inflight[key];
      return r;
    }, function (err) {
      delete inflight[key];
      throw err;
    });
    inflight[key] = p;
    return p;
  }

  // ---- decision ----------------------------------------------------------
  function graceEndMs(paidThrough) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(paidThrough || '');
    if (!m) return null;
    // end of the paid-through day (UTC) plus the grace period
    return Date.UTC(+m[1], +m[2] - 1, +m[3] + 1 + GRACE_DAYS);
  }

  function hostMatches(host, domain) {
    host = String(host || '').toLowerCase().replace(/\.$/, '');
    domain = String(domain || '').toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
    if (!domain) return false;
    return host === domain || host === 'www.' + domain || host.slice(-(domain.length + 1)) === '.' + domain;
  }

  function decide(rec, host, nowMs) {
    var st = rec.status, tierKey = rec.tier, name = rec.display_name || '';
    if (INACTIVE_STATUSES[st]) return { kind: 'inactive', name: name };
    if (!ACTIVE_STATUSES[st]) return { kind: 'none' };   // pending or unknown status
    if (!TIERS[tierKey]) {
      if (st === 'accredited') tierKey = 'local-scout';   // accredited members get the Scout shield
      else return { kind: 'none' };
    }
    var end = graceEndMs(rec.paid_through);
    if (end !== null && nowMs > end) return { kind: 'inactive', name: name };  // lapsed beyond grace, or stale record
    if (!hostMatches(host, rec.domain)) return { kind: 'warning', domain: rec.domain, host: host, name: name };
    return { kind: 'active', tier: tierKey, name: name };
  }

  // ---- render ------------------------------------------------------------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.appendChild(document.createTextNode(text));
    return n;
  }

  function build(view, id, theme) {
    var dark = theme === 'dark' ? ' bbbss2-dark' : '';
    var a = el('a', 'bbbss2' + dark);
    a.href = VERIFY_URL + encodeURIComponent(id);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    var img, row, label;
    if (view.kind === 'active') {
      var t = TIERS[view.tier];
      a.className += ' bbbss2-active';
      a.setAttribute('aria-label', 'BBB Scam Stop ' + t.label + '. Verified active. Opens the verification page.');
      img = el('img', 'bbbss2-img');
      img.src = IMG_BASE + 'shield-' + view.tier + '.svg';
      img.alt = 'BBB Scam Stop ' + t.label + ' shield';
      img.width = 150; img.height = 177;
      row = el('div', 'bbbss2-row');
      row.appendChild(el('span', 'bbbss2-dot'));
      row.appendChild(el('span', '', 'Verified active'));
      a.appendChild(img); a.appendChild(row);
      if (view.name) a.appendChild(el('div', 'bbbss2-name', view.name));
      a.appendChild(el('div', 'bbbss2-sub', 'Click to verify'));
    } else if (view.kind === 'inactive') {
      a.className += ' bbbss2-inactive';
      a.setAttribute('aria-label', 'BBB Scam Stop. Membership inactive. Opens the verification page.');
      img = el('img', 'bbbss2-img');
      img.src = IMG_BASE + 'shield-inactive.svg';
      img.alt = 'BBB Scam Stop shield, membership inactive';
      img.width = 150; img.height = 177;
      row = el('div', 'bbbss2-row');
      row.appendChild(el('span', 'bbbss2-dot'));
      row.appendChild(el('span', '', 'Membership inactive'));
      a.appendChild(img); a.appendChild(row);
      if (view.name) a.appendChild(el('div', 'bbbss2-name', view.name));
    } else if (view.kind === 'warning') {
      a.className += ' bbbss2-warning';
      a.setAttribute('aria-label', 'Warning. This BBB Scam Stop shield is registered to a different website. Opens the verification page.');
      row = el('div', 'bbbss2-row');
      row.appendChild(el('span', 'bbbss2-warn-icon', '!'));
      row.appendChild(el('span', '', 'Domain mismatch'));
      a.appendChild(row);
      a.appendChild(el('div', 'bbbss2-name', 'This shield is registered to ' + view.domain + ', not this website.'));
      a.appendChild(el('div', 'bbbss2-sub', 'Verify with BBB Scam Stop before trusting it'));
    }
    return a;
  }

  function render(host, id, view) {
    host.setAttribute('data-bbbss-state', view.kind);
    while (host.firstChild) host.removeChild(host.firstChild);
    if (view.kind === 'none') return;
    injectStyles();
    host.appendChild(build(view, id, host.getAttribute('data-theme')));
  }

  function init(host) {
    if (host.__bbbss2) return;
    host.__bbbss2 = true;
    var id = normId(host.getAttribute('data-sponsor-id'));
    if (!id) { render(host, '', { kind: 'none' }); return; }
    var base = host.getAttribute('data-status-base') || DEFAULT_STATUS_BASE;
    if (base.slice(-1) !== '/') base += '/';
    var wbase = host.hasAttribute('data-worker-base') ? host.getAttribute('data-worker-base') : DEFAULT_WORKER_BASE;
    if (wbase && wbase.slice(-1) !== '/') wbase += '/';
    getStatus(wbase, base, id).then(function (r) {
      render(host, id, r.found ? decide(r.data, window.location.hostname, Date.now()) : { kind: 'none' });
    }, function () {
      render(host, id, { kind: 'none' });   // endpoint down: show nothing, never a stale claim
    });
  }

  function run() {
    var nodes = document.querySelectorAll(SELECTOR), i;
    for (i = 0; i < nodes.length; i++) init(nodes[i]);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
