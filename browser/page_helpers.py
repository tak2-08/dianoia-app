"""hermes-local: ego-style page helpers prepended to every ``browser_exec`` call.

The agent batches a whole sub-task in one call: ``snapshot()`` turns the page into a short outline where every
actionable element carries a ref (``[e12] button "Search"``), and ``click`` / ``fill`` / ``wait_for`` / ``read``
act on those refs with the virtual mouse and keyboard (a pointer that travels, buttons that go down and up, one key at a
time). ``hermes_act`` is one such step for the ``browser_act`` tool. Refs live as ``data-hermes-ref`` attributes, so they survive until
the page re-renders; a stale ref raises and tells the agent to snapshot again.
"""

PREAMBLE = r'''
# hermes: page helpers (snapshot/click/fill/wait_for/read, mouse and keyboard)
import json as _hj, time as _ht
_hheadless = None
def _hshow():
    """A tab behind another one draws nothing and never answers the mouse. In a browser without a window, bring it to its
    front (nobody's view changes); in a browser the user looks at, leave the tabs alone."""
    global _hheadless
    if _hheadless is None:
        _hheadless = "Headless" in str(cdp("Browser.getVersion").get("product")) + str(cdp("Browser.getVersion").get("userAgent"))
    if _hheadless and js("document.visibilityState") == "hidden":
        cdp("Target.activateTarget", targetId=current_tab()["targetId"])
        _ht.sleep(0.1)

_HDEEP_JS = r"""
  const CAROUSEL = /(^|[\s_-])(swiper|slick|carousel|slider|marquee|rolling|ticker|bxslider|flicking|owl)([\s_-]|$)/, CLOSE = /닫기|닫음|열지 ?않|보지 ?않|그만 ?보기|나중에|close|dismiss|(^|[\s_-])btn_?x([\s_-]|$)|no thanks|skip|^(확인|ok|okay|got it)$/i;
  const memo = f => { const m = new Map(); return e => { if (m.has(e)) return m.get(e); const v = f(e); m.set(e, v); return v; }; };
  const shows = e => { const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none') return false; if (/^(checkbox|radio|file)$/.test(e.type || '')) return true; return !e.checkVisibility || e.checkVisibility({ opacityProperty: true }); };
  const inView = r => r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  const walk = (root, out) => { for (const e of root.querySelectorAll('*')) { if (e.tagName === 'HERMES-POINTER') continue; out.push(e); if (e.shadowRoot) walk(e.shadowRoot, out); } return out; };
  const up = n => n.parentNode || n.host || null;
  const inside = (a, b) => { for (let n = b; n; n = up(n)) if (n === a) return true; return false; };
  const hitAt = (x, y) => { let e = document.elementFromPoint(x, y); while (e && e.shadowRoot) { const i = e.shadowRoot.elementFromPoint(x, y); if (!i || i === e) break; e = i; } return e; };
  const reaches = (e, hit) => !!hit && (inside(e, hit) || inside(hit, e) || (hit.closest && hit.closest('label') && hit.closest('label').control === e));
  const spot = e => { let hit = null;
    for (const r of [...e.getClientRects()].filter(r => r.width > 1 && r.height > 1).slice(0, 4))
      for (const [fx, fy] of [[.5, .5], [.25, .5], [.75, .5], [.5, .2], [.5, .8], [.1, .5]]) {
        const x = r.left + r.width * fx, y = r.top + r.height * fy;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        const h = hitAt(x, y); if (reaches(e, h)) return { x, y }; hit = hit || h; }
    return { hit }; };
  const layerOf = hit => { let best = null; for (let n = hit; n && n.nodeType === 1 || n && n.host; n = up(n)) { if (n.nodeType !== 1) continue;
      const s = getComputedStyle(n); if (n.matches('dialog,[role=dialog],[aria-modal=true]') || s.position === 'fixed' || (s.position === 'absolute' && +s.zIndex > 0)) best = n; } return best; };
  const beside = e => { let b = e; for (let k = 0; b && k < 3; k++, b = b.parentElement) { let t = ''; for (let p = b.previousSibling; p && !t; p = p.previousSibling) t = p.nodeType === 3 ? p.nodeValue.trim() : p.nodeType === 1 && !p.querySelector('input,select,textarea,button,a') && !/^(INPUT|SELECT|TEXTAREA|BUTTON|A|SCRIPT|STYLE)$/.test(p.tagName) ? (p.innerText || '').trim() : p.nodeType === 1 ? '-' : '';
    if (t === '-') return ''; if (t && t.length < 40) return t; if (t) return ''; } return ''; };
  const label = e => { if (/^(SELECT|TEXTAREA)$/.test(e.tagName) || e.tagName === 'INPUT' && !/^(submit|button|reset|image|password)$/.test(e.type) || e.isContentEditable) return (e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.getAttribute('placeholder') || e.title || (/^(checkbox|radio)$/.test(e.type) && e.nextSibling && e.nextSibling.nodeType === 3 && e.nextSibling.nodeValue.trim()) || (!/^(checkbox|radio)$/.test(e.type) && (beside(e) || e.getAttribute('name') || e.id)) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (e.childElementCount && e.querySelector(':scope > ul, :scope > ol')) { const own = [...e.childNodes].filter(c => !/^(UL|OL)$/.test(c.nodeName)).map(c => c.nodeType === 3 ? c.nodeValue : c.innerText || '').join(' ').replace(/\s+/g, ' ').trim(); if (own) return own.slice(0, 80); } if (e.type === 'password') return (e.getAttribute('aria-label') || e.placeholder || e.title || (e.labels && e.labels[0] && e.labels[0].innerText) || e.name || e.id || '').trim().slice(0, 80);
    const said = (e.getAttribute('aria-labelledby') || '').split(/\s+/).map(k => k && document.getElementById(k)).filter(Boolean).map(k => k.innerText || k.textContent).join(' ');
    const img = e.querySelector && e.querySelector('img[alt]:not([alt=""]),svg title,[aria-label]'), text = (e.innerText || '').trim();
    const real = e.getAttribute('aria-label') || said || (e.tagName === 'IMG' && e.alt) || (e.labels && e.labels[0] && e.labels[0].innerText) || e.getAttribute('placeholder') || text || e.getAttribute('title') ||
      (/^(submit|button)$/.test(e.type || '') && e.value) || (img && (img.getAttribute('alt') || img.getAttribute('aria-label') || img.textContent)) || e.getAttribute('data-tooltip') || e.getAttribute('data-title');
    if (real && String(real).trim()) return String(real).replace(/\(?(새 ?창(으로)? ?(열림|열기)?|opens in (a )?new (tab|window))\)?/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || String(real).trim().slice(0, 80);
    // no words on it: what the page's author called it, marked with a dot
    const cls = n => (typeof n.id === 'string' ? n.id + ' ' : '') + (n.getAttribute('name') || '') + ' ' + (n.getAttribute('class') || ''), inner = e.querySelector && e.querySelector('svg,i,span,img');
    const w = (cls(e) + ' ' + (inner ? cls(inner) : '')).split(/\s+/).filter(k => /^[a-z][a-z_-]{2,28}$/i.test(k) && !/^(btn|button|link|icon|ico|wrap|inner|item|on|active|style-scope|flex|relative|absolute)$/i.test(k));
    return w.length ? '.' + w.slice(0, 2).join(' .') : ''; };
"""
_HSNAP_JS = r"""((max, view, prefix, find, base) => {""" + _HDEEP_JS + r"""
  const all = walk(document, []); let below = 0, above = 0;
  // An element keeps its ref while it lives, and a number is never given twice: an old ref means the same thing or nothing.
  const store = window.__hermesRefs || Object.defineProperty(window, '__hermesRefs', { value: { next: base, own: new WeakMap(), shown: null } }).__hermesRefs;
  store.next = Math.max(store.next, base);
  const refOf = e => { let v = store.own.get(e); if (!v) { v = prefix + 'e' + (++store.next); store.own.set(e, v); } if (e.getAttribute('data-hermes-ref') !== v) e.setAttribute('data-hermes-ref', v); return v; };
  all.forEach(e => { const v = e.getAttribute('data-hermes-ref'); if (v && store.own.get(e) !== v) e.removeAttribute('data-hermes-ref'); });
  const sel = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=tab],' +
    '[role=menuitem],[role=checkbox],[role=radio],[role=option],[role=combobox],[role=switch],[role=slider],[role=textbox],[contenteditable=true],[contenteditable=""],h1,h2,h3,h4';
  const heavy = all.length > 9000, items = [], squash = t => String(t || '').replace(/\s+/g, ' ').trim();
  const names = e => ((typeof e.id === 'string' ? e.id : '') + ' ' + (e.getAttribute('class') || '')).toLowerCase();
  const kindOf = memo(e => { if (!e || e.nodeType !== 1) return e && e.host ? kindOf(e.host) : 'PAGE';
    const t = e.tagName, role = e.getAttribute('role') || '', n = names(e);
    if (t === 'BODY' || t === 'HTML') return 'PAGE';
    const box = e.getBoundingClientRect(), huge = box.width > innerWidth * .6 && box.height > innerHeight * .75; if (huge && !/^(FOOTER|NAV)$/.test(t)) return kindOf(up(e));
    if (t === 'FOOTER' || role === 'contentinfo' || /(^|[\s_-])(footer|foot)/.test(n)) return 'FOOTER';
    if (/(^|[\s_-])(ad|ads|adv|advert|sponsor)([\s_-]|$)/.test(n)) return 'AD';
    if (role === 'region' && /carousel/.test(e.getAttribute('aria-roledescription') || '') || CAROUSEL.test(n)) { const outer = kindOf(up(e)); return outer === 'PAGE' ? 'ROTATING BANNER' : outer; }
    if (t === 'NAV' || /^(navigation|menubar|menu)$/.test(role) || /(^|[\s_-])(gnb|lnb|snb|navi?|menu|allmenu|sitemap)([\s_-]|$)/.test(n)) return 'MENU';
    if (t === 'HEADER' || role === 'banner' || /(^|[\s_-])(header|util)([\s_-]|$)/.test(n)) return 'HEADER';
    if (t === 'ASIDE' || role === 'complementary' || /(^|[\s_-])(aside|sidebar|quick)([\s_-]|$)/.test(n)) return 'SIDE';
    if (t === 'MAIN' || role === 'main' || t === 'ARTICLE') return 'PAGE';
    return kindOf(up(e)); });
  const signIn = [...all.filter(e => e.tagName === 'INPUT' && e.type === 'password' && shows(e))].map(e => { let b = e.form; if (!b) { b = e; for (let k = 0; k < 6; k++) { const q = up(b); if (!q || q.nodeType !== 1 || q.tagName === 'BODY' || q.querySelector('header,nav,footer,[class*=footer],[class*=gnb],h2 ~ h2') || q.querySelectorAll('a,button').length > 25) break; b = q; } } return b; });
  const fieldType = e => e.matches('input:not([type=button]):not([type=submit]):not([type=image]):not([type=reset]),textarea,select,[role=combobox],[role=textbox],[contenteditable=true],[contenteditable=""],[role=slider],[role=switch],[role=checkbox],[role=radio]');
  for (const e of all) {
    const known = e.matches(sel);
    if (!known && (heavy || !(e instanceof HTMLElement))) continue;
    if (!known && !e.onclick && !e.hasAttribute('onclick') && !e.hasAttribute('tabindex') && !e.draggable && !/^(DIV|SPAN|LI|IMG|TD|DT|DD|P|I|EM|LABEL|STRONG|B)$/.test(e.tagName)) continue;
    const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    if (!shows(e)) continue;
    if (!known) { // a plain element that acts as a button
      const q = up(e), pointer = getComputedStyle(e).cursor, pc = q && q.nodeType === 1 && getComputedStyle(q).cursor === pointer;
      const hot = /^(pointer|grab|move)$/.test(pointer) && (!pc || /^(LI|TD|DD|OPTION)$/.test(e.tagName) && e.parentElement.children.length > 1 && e.childElementCount < 4);
      if (!(e.onclick || e.hasAttribute('onclick') || hot || e.getAttribute('draggable') === 'true') || e.closest('a[href],button') || e.querySelector('a[href],button,input') || r.width * r.height > innerWidth * innerHeight * .5) continue; }
    if (!known && !e.childElementCount && !squash(e.textContent) && /^(TD|LI|DD|DT|P)$/.test(e.tagName)) continue;
    items.push({ e, known, r, seen: inView(r), area: false, head: /^H[1-4]$/.test(e.tagName) && !e.closest('a[href],button') && !e.onclick });
    if (items.length >= 1500) break;
  }
  for (const e of all) { if (e.scrollHeight < e.clientHeight + 40 || e.clientHeight < 50 || e.clientWidth < 100 || /^(HTML|BODY|TEXTAREA|SELECT)$/.test(e.tagName) || !/auto|scroll/.test(getComputedStyle(e).overflowY) || !shows(e)) continue;
    const r = e.getBoundingClientRect(), at = items.findIndex(it => e.compareDocumentPosition(it.e) & 4); if (items.some(it => it.e === e)) continue; items.splice(at < 0 ? items.length : at, 0, { e, known: true, r, seen: inView(r), area: true, head: false }); }
  let n = 0; const layers = new Map();
  for (const it of items) { const e = it.e, tag = e.tagName.toLowerCase(); it.name = label(e);
    if (it.head) continue;
    n++; it.ref = refOf(e);
    it.role = it.area ? 'scroll area' : e.isContentEditable || tag === 'textarea' ? 'writing box' : e.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'input' ? (e.type || 'text') : it.known ? tag : e.getAttribute('draggable') === 'true' || /^(grab|move)$/.test(getComputedStyle(e).cursor) ? 'draggable' : 'clickable');
    it.field = fieldType(e); it.kind = signIn.some(b => inside(b, e)) ? 'SIGN-IN FORM' : kindOf(e);
    let x = '';
    if (e.type === 'password') x = e.value ? ' (filled, ' + e.value.length + ' characters)' : ' value=""';
    else if (e.isContentEditable) x = ' value="' + squash(e.innerText).slice(0, 60) + '"';
    else if (tag === 'select') x = ' value="' + squash((e.selectedOptions[0] || {}).text).slice(0, 40) + '" options: ' + [...e.options].slice(0, 14).map(o => squash(o.text)).join(' | ').slice(0, 240);
    else if (['input', 'textarea'].includes(tag) && !['submit', 'button', 'checkbox', 'radio', 'image', 'file', 'reset'].includes(e.type)) x = ' value="' + String(e.value || '').slice(0, 60) + '"' + (e.type === 'range' ? ' (' + (e.min || 0) + '-' + (e.max || 100) + ')' : '');
    if (e.checked || e.getAttribute('aria-checked') === 'true') x += ' checked';
    const cls = names(e) + ' ' + (e.parentElement ? names(e.parentElement) : '');
    if (e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-current') && e.getAttribute('aria-current') !== 'false' || /(^|[\s_-])(selected|active|current)([\s_-]|$)/.test(cls) && !it.field) x += ' (current)';
    if (e.getAttribute('aria-expanded')) x += e.getAttribute('aria-expanded') === 'true' ? ' open' : ' closed';
    if (e.disabled || e.getAttribute('aria-disabled') === 'true') x += ' disabled';
    if (e.readOnly && it.field) x += ' (choose by clicking, not typing)';
    if (it.area) { it.name = squash(e.innerText).slice(0, 40); x = ' (at ' + Math.round(100 * e.scrollTop / Math.max(1, e.scrollHeight - e.clientHeight)) + '%: scroll with this ref to see the rest)'; }
    it.state = x;
    if (tag === 'a') { let h = e.getAttribute('href') || ''; try { h = decodeURI(h); } catch (_) {} if (h && !/^(#|javascript:)/.test(h)) it.href = h; }
    if (it.seen) { const p = spot(e); if (p.hit) { it.covered = true; const l = layerOf(p.hit); if (l) { if (!layers.has(l)) layers.set(l, { covers: 0 }); layers.get(l).covers++; } } }
  }
  const mid = layerOf(hitAt(innerWidth / 2, innerHeight / 2) || hitAt(innerWidth / 2, innerHeight / 3));
  if (mid && !layers.has(mid) && getComputedStyle(mid).position !== 'absolute') { const r = mid.getBoundingClientRect(); if (r.width * r.height > innerWidth * innerHeight * .04 && mid.innerText) layers.set(mid, { covers: 3 }); }
  // the same word on many buttons ("Apply", "Apply", ...): say which row or card each belongs to
  const byName = new Map(); for (const it of items) if (!it.head) { const k = it.name || '?'; byName.has(k) ? byName.get(k).push(it) : byName.set(k, [it]); }
  const around = it => { if (it.row !== undefined) return it.row; const twins = byName.get(it.name || '?') || []; let b = up(it.e), t = '';
    for (let k = 0; b && b.nodeType === 1 && b.tagName !== 'BODY' && k < 7; k++, b = up(b)) { if (twins.length > 1 && twins.some(o => o !== it && inside(b, o.e))) break; const v = squash(b.innerText); if (v.length > 160) break; if (v.length > (it.name || '').length + 2) { t = v; it.box = b; } if (t.length > 40) break; }
    return it.row = (it.name ? t.replace(it.name, '') : t).trim().slice(0, 70); };
  const crowd = it => { if (it.crowd === undefined) { around(it); it.crowd = it.box ? items.filter(o => !o.head && inside(it.box, o.e)).length : 0; } return it.crowd; };
  const word = (it, long) => '[' + it.ref + '] ' + it.role + ' "' + it.name + '"' + (it.state || '') +
    (((byName.get(it.name || '?') || []).length > 1 || !it.name) && !(it.name && (it.pop || crowd(it) > 6)) && around(it) ? ' in "' + around(it) + '"' : '') +
    (long && it.href && (!it.name || it.name.startsWith('.')) ? ' -> ' + it.href.slice(0, 60) : '') + (it.covered ? ' (covered)' : '');
  const popups = [];
  for (const [l, info] of layers) { if (info.covers < 3 && !l.matches('dialog,[role=dialog],[aria-modal=true]')) continue;
    const own = items.filter(it => !it.head && it.seen && inside(l, it.e)); own.forEach(it => it.pop = true);
    const closers = own.filter(it => !it.covered && (CLOSE.test(it.name) || CLOSE.test(names(it.e)) || /^[x×✕✖]$/i.test(it.name)));
    const closer = closers.find(it => !it.field && !/오늘|하루|일 ?동안|다시|today|again/i.test(it.name)) || closers.find(it => !it.field) || closers[0];
    popups.push({ text: squash(l.innerText).slice(0, 200), closer: closer ? closer.ref : '', asks: own.some(it => it.field && !/^(checkbox|radio)$/.test(it.role)), top: !own.length || own.some(it => !it.covered),
      lines: own.slice(0, 25).map(it => word(it) + (it === closer ? '  <- closes it' : '')) }); }
  popups.sort((a, b) => b.top - a.top);
  // what the agent is looking for, wherever it is on the page
  const focus = [];
  if (find) { const roleWords = { button: /버튼|button|btn/i, link: /링크|link/i, field: /입력|칸|field|input|box|창|textbox/i, tab: /탭|tab/i, checkbox: /체크|checkbox/i, menu: /메뉴|menu/i };
    const low = t => String(t || '').toLowerCase().replace(/[\s·・,.:;!?()\[\]"'“”‘’<>\/|_-]+/g, ' ').trim(), tight = t => low(t).replace(/ /g, '');
    const want = Object.entries(roleWords).filter(([, re]) => re.test(find)).map(([k]) => k);
    let q = low(find).split(' ').filter(w => !/^(버튼|링크|입력|입력칸|입력란|칸|메뉴|탭|체크박스|선택|클릭|누르기|찾기|button|link|field|input|tab|checkbox|menu|the|a|to|for|of)$/.test(w)); if (!q.length) q = low(find).split(' ');
    const qt = q.join(''), grams = t => { const g = new Set(); for (let k = 0; k < t.length - 1; k++) g.add(t.slice(k, k + 2)); return g; }, qg = grams(qt);
    const rate = (name, extra, row) => { const t = tight(name), x = tight(extra), w = tight(row); let v = 0;
      if (t && t === qt) v += 12; else if (t && qt && (t.startsWith(qt) || t.includes(qt))) v += 8 - Math.min(3, (t.length - qt.length) / 15);
      let hit = 0, own = 0; for (const k of q) { if (t.includes(k)) { hit++; own++; } else if (x.includes(k)) hit += .6; else if (w.includes(k)) hit += .8; }
      v += 6 * hit / q.length + (own ? 1.5 : 0); if (!own && t.length > 1 && qg.size) { const g = grams(t); let c = 0; g.forEach(k => qg.has(k) && c++); v += 5 * c / Math.max(qg.size, g.size); } return v; };
    const cut = [];
    for (const it of items) { if (it.head) continue; const e = it.e; let v = rate(it.name, [it.href, e.title, e.getAttribute('name'), names(e), e.getAttribute('placeholder')].join(' '), q.length > 1 ? around(it) : '');
      if (v < 3) continue;
      if (want.includes('field') && it.field || want.includes('button') && /button|submit|image|clickable/.test(it.role) || want.includes('link') && it.role === 'link' || want.includes('tab') && it.role === 'tab' || want.includes('checkbox') && it.role === 'checkbox') v += 2.5; else if (want.includes('field')) v -= 2;
      v += (it.seen ? .8 : 0) + (it.pop ? 1 : 0) + (/PAGE|SIGN/.test(it.kind) ? .6 : 0) - (/FOOTER|AD|BANNER/.test(it.kind) ? 1 : 0) - (/disabled/.test(it.state) ? 1 : 0);
      const c = it.r; cut.push({ score: v, ref: it.ref, name: it.name, line: word(it, true) + '  - ' + it.kind.toLowerCase() + ', ' + (it.seen ? (c.top < innerHeight / 3 ? 'top' : c.top > innerHeight * 2 / 3 ? 'bottom' : 'middle') + ' ' + (c.left + c.width / 2 < innerWidth / 3 ? 'left' : c.left + c.width / 2 > innerWidth * 2 / 3 ? 'right' : 'center') : c.top >= innerHeight ? 'further down' : 'further up') }); }
    for (const e of all) { if (cut.length > 400) break; if (!e.matches('a,button,[role=menuitem],[role=tab],[role=option],[onclick]') || items.some(it => it.e === e)) continue; const t = squash(e.textContent); if (!t || t.length > 60) continue;
      const v = rate(t, e.title, ''); if (v < 7.5) continue; let b = up(e); while (b && (b.nodeType !== 1 || !shows(b) || b.getBoundingClientRect().height < 1)) b = up(b); if (!b || b.tagName === 'BODY' || b.tagName === 'HTML') { continue; }
      let opener = null; for (let k = 0; b && b.nodeType === 1 && k < 2 && !opener; k++, b = up(b)) { const near = items.filter(it => it.ref && inside(b, it.e)); if (near.length > 4) break; opener = near.find(it => /link|button|menuitem|clickable|tab/.test(it.role)); }
      if (opener && opener.name && !opener.name.startsWith('.') && !/BANNER/.test(opener.kind) && !tight(opener.name).includes(tight(t))) cut.push({ score: v - 2, ref: '', name: t, line: '(not shown yet) "' + t + '": first point at (hover) or click [' + opener.ref + '] "' + opener.name + '"' }); }
    cut.sort((a, b) => b.score - a.score); const best = cut.length ? cut[0].score : 0, had = new Set();
    for (const c of cut) { if (c.score < Math.max(3.5, best * .5) || focus.length >= 6) break; if (had.has(c.line)) continue; had.add(c.line); focus.push(c); } }
  // lists of alike rows (posts, results, videos, products): one line each
  const listRow = memo(e => { let b = e; for (let k = 0; b && b.nodeType === 1 && k < 9; k++, b = up(b)) { const p = b.parentElement; if (!p || /^(BODY|MAIN|TBODY)$/.test(b.tagName)) break; if (/^(TD|TH|SPAN|A|B|STRONG|EM|I)$/.test(b.tagName)) continue;
      const alike = [...p.children].filter(c => c.tagName === b.tagName && (c.tagName === 'TR' || c.tagName === 'LI' || c.tagName === 'ARTICLE' || c.tagName.includes('-') || names(c).split(' ').some(w => w.length > 2 && names(b).split(' ').includes(w))));
      if (alike.length < 4) continue; const r = b.getBoundingClientRect(), t = squash(b.innerText); if (t.length < 12 || t.length > 700 || r.height < 14 || r.height > innerHeight * .9) continue;
      const big = alike.filter(c => c.innerText && c.innerText.trim().length > 11).length; if (big < 3) continue; if (r.width < 90) continue; return b; } return null; });
  const LAYOUT = () => { const box = new Map(); for (const it of items) { if (it.head || !it.kind || !it.seen || it.pop || it.r.width < 2) continue; const k = it.kind === 'SIGN-IN FORM' ? 'sign-in form' : it.kind === 'PAGE' ? 'page content' : it.kind.toLowerCase(); const c = box.get(k) || { l: 1e9, t: 1e9, r: 0, b: 0, n: 0 }; c.l = Math.min(c.l, it.r.left); c.t = Math.min(c.t, it.r.top); c.r = Math.max(c.r, it.r.right); c.b = Math.max(c.b, it.r.bottom); c.n++; box.set(k, c); }
    const pc = (v, w) => Math.max(0, Math.min(100, Math.round(v / w * 100))); return [...box].filter(([, c]) => c.n > 1 || c.r - c.l > 200).sort((a, b) => a[1].t - b[1].t || a[1].l - b[1].l).map(([k, c]) => k + ' x' + pc(c.l, innerWidth) + '-' + pc(c.r, innerWidth) + ' y' + pc(c.t, innerHeight) + '-' + pc(c.b, innerHeight)).join(' | '); };
  // sections: what is worked on first, menus and banners folded into one line each
  const order = ['SIGN-IN FORM', 'PAGE', 'SIDE', 'HEADER', 'MENU', 'ROTATING BANNER', 'AD', 'FOOTER'], groups = new Map(); let shown = 0, more = false, hidden = 0;
  const busy = popups.length && items.filter(it => it.covered).length > 8;
  for (const it of items) { if (it.pop) continue; const formy = it.kind === 'SIGN-IN FORM';
    if (view && !it.seen && !formy) { if (it.head) continue; if (it.r.top >= innerHeight) below++; else above++; continue; }
    if (busy && (it.covered || it.head)) { if (!it.head) hidden++; continue; }
    if (it.head) { if (!it.name) continue; it.kind = signIn.some(b => inside(b, it.e)) ? 'SIGN-IN FORM' : kindOf(it.e); if (!/PAGE|SIGN|SIDE/.test(it.kind)) continue; }
    if (shown >= max) { more = true; continue; } shown++;
    if (!groups.has(it.kind)) groups.set(it.kind, []); groups.get(it.kind).push(it); }
  const lines = [], tiny = it => !it.head && !it.field && !it.state.replace(' (current)', '') && !it.covered && it.name && it.name.length <= 24;
  const fold = its => its.map(it => '[' + it.ref + '] ' + it.name.slice(0, 24) + (it.state.includes('(current)') ? ' (current)' : '')).join(' · ');
  for (const kind of order) { const its = groups.get(kind); if (!its) continue; const main = /PAGE|SIGN|SIDE/.test(kind);
    lines.push('== ' + (kind === 'PAGE' ? 'PAGE CONTENT' : kind));
    for (let k = 0; k < its.length;) { let m = k;
      const R = its[k].field || !main ? null : listRow(its[k].e);
      if (R) { while (m < its.length && inside(R, its[m].e)) m++;
        const own = its.slice(k, m).filter(it => !it.head), kept = [], worth = it => it.name.startsWith('.') ? 0 : it.name.length; for (const it of own) { const twin = it.href && kept.find(o => o.href && o.href.split('#')[0] === it.href.split('#')[0]); if (twin) { if (worth(it) > worth(twin)) kept[kept.indexOf(twin)] = it; } else kept.push(it); }
        if (!kept.length) { k = m; continue; }
        const say = squash(R.innerText), one = kept.length === 1 && !/checkbox|radio/.test(kept[0].role); const text = say.slice(0, 150) + (say.length > 150 ? '…' : '');
        lines.push('- ' + (one ? '[' + kept[0].ref + '] ' + text + kept[0].state : text + '  → ' + kept.slice(0, 6).map(it => '[' + it.ref + '] ' + (it.field ? it.role + ' ' : '') + (it.head ? '' : it.name || it.role).slice(0, 28) + it.state).join(' · ') + (kept.length > 6 ? ' …' : '')) + (own.every(it => it.covered) ? ' (covered)' : '')); k = m; continue; }
      if (main) { let box = null; for (let a = k; a < Math.min(k + 4, its.length) && !box; a++) { const it = its[a]; if (it.head || (byName.get(it.name || '?') || []).length < 2) continue; around(it); if (it.box && inside(it.box, its[k].e)) { const own = items.filter(o => inside(it.box, o.e)); if (own.length <= 8 && own.filter(o => o.field).length < 3 && own.filter(o => o.head).length < 2) box = it.box; } }
        if (box) { while (m < its.length && inside(box, its[m].e)) m++; if (m - k >= 2) { lines.push('ROW "' + squash(box.innerText).slice(0, 90) + '": ' + its.slice(k, m).filter(it => !it.head).map(it => '[' + it.ref + '] ' + (it.field ? it.role + ' ' : '') + (it.name || it.role).slice(0, 40) + it.state + (it.covered ? ' (covered)' : '')).join(' · ')); k = m; continue; } m = k; } }
      while (m < its.length && tiny(its[m]) && !(main && !/^\d+$/.test(its[m].name) && (byName.get(its[m].name) || []).length > 1 && around(its[m]) && crowd(its[m]) <= 6)) m++;
      if (m - k >= (main ? 7 : 2)) { lines.push(fold(its.slice(k, m))); k = m; continue; }
      const it = its[k++]; lines.push(it.head ? it.e.tagName + ' ' + it.name : word(it, main) + (it.seen ? '' : ' (offscreen)')); } }
  // a list that goes on: easy to miss when the page links are below the screen
  const nums = items.filter(it => it.ref && !it.pop && /^\d{1,4}$/.test(it.name) && /link|button|clickable/.test(it.role) && !/^(TD|LI)$/.test(it.e.tagName)), pagers = [];
  for (let k = 0; k < nums.length; k++) { let m = k; while (m + 1 < nums.length && +nums[m + 1].name === +nums[m].name + 1 && Math.abs(nums[m + 1].r.top - nums[m].r.top) < 6) m++; if (m > k && +nums[k].name <= 2 && m - k < 21) { const p = up(nums[k].e), box = p && p.nodeType === 1 ? squash(p.innerText) : ''; if (box.length < 160) pagers.push(nums.slice(k, m + 1)); } k = m; }
  if (pagers.length && !busy) { const p = pagers[pagers.length - 1], now = p.find(it => it.state.includes('(current)')); const note = 'THIS LIST GOES ON over several pages: ' + p.slice(0, 10).map(it => '[' + it.ref + '] ' + it.name + (it === now ? ' (current)' : '')).join(' · ') + ' - only this page of it is listed here. Before you say most, least, only or none: sort or filter it, or open the other pages.'; const at = lines.indexOf('== PAGE CONTENT'); lines.splice(at < 0 ? 0 : at + 1, 0, note); }
  if (hidden) lines.push('(' + hidden + ' elements behind the popup are not listed)');
  const nowShown = new Set(items.filter(it => it.ref && it.seen).map(it => it.ref)), fresh = store.shown && !popups.length ? items.filter(it => it.ref && it.seen && !it.covered && !store.shown.has(it.ref) && (it.name || it.field) && it.kind !== 'ROTATING BANNER').slice(0, 40) : [];
  store.shown = nowShown;
  const f = document.activeElement, d = document.documentElement;
  return JSON.stringify({ title: document.title.replace(/^\u{1F434} /u, ''), url: location.href, layout: LAYOUT(), lines, popups, focus, fresh: fresh.length > 30 ? [] : fresh.map(it => word(it)), last: store.next, more, above, below, n,
    focused: f && f.getAttribute && f.getAttribute('data-hermes-ref') || '', w: innerWidth, h: innerHeight,
    scroll: Math.round(scrollY) + '/' + Math.max(0, d.scrollHeight - innerHeight) });
})"""
_HTEXT_JS = r"""(() => {""" + _HDEEP_JS + r"""
  const out = [], took = new Set();
  for (const e of walk(document, [])) { if (/^(SCRIPT|STYLE|NOSCRIPT|OPTION|TITLE|TEMPLATE)$/.test(e.tagName) || took.has(up(e))) { took.has(up(e)) && took.add(e); continue; }
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) continue; if (!shows(e)) continue;
    let c = e, spin = false; for (let k = 0; c && k < 9; k++, c = up(c)) if (c.nodeType === 1 && CAROUSEL.test(((typeof c.id === 'string' ? c.id : '') + ' ' + (c.getAttribute('class') || '')).toLowerCase())) { spin = true; break; }
    took.add(e); if (spin) continue; const t = String(e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160); if (t && !/^\D{0,6}\d{1,2}:\d{2}(:\d{2})?$/.test(t)) out.push(t); if (out.length > 3000) break; }
  const form = [...document.querySelectorAll('input,select,textarea,[aria-expanded],[aria-selected],[aria-checked]')].map(e => (e.checked ? 1 : 0) + (e.type === 'password' ? String(e.value.length) : String(e.value || '')) + (e.getAttribute('aria-expanded') || '') + (e.getAttribute('aria-selected') || '') + (e.getAttribute('aria-checked') || '')).join('|');
  return JSON.stringify([out, form + scrollX + ',' + scrollY]); })"""
_HFIND_JS = r"""((ref, what) => {""" + _HDEEP_JS + r"""
  const e = walk(document, []).find(n => n.getAttribute('data-hermes-ref') === ref); if (!e) return null;
  if (what === 'focus') { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; if (!inside(e, a) && !(a && inside(a, e) && a !== document.body)) e.focus(); return '1'; }
  if (what === 'value') return JSON.stringify({ v: e.type === 'password' ? null : 'value' in e ? String(e.value) : e.innerText, n: String('value' in e ? e.value : e.innerText).length });
  if (what === 'clear') { if ('value' in e) { const p = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(p.prototype, 'value').set.call(e, ''); e.dispatchEvent(new Event('input', { bubbles: true })); } return '1'; }
  if (what.startsWith('set:')) { const p = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); e.focus(); p.set.call(e, what.slice(4)); for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); return '1'; }
  if (what === 'submit') { const f = e.form; if (f) { f.requestSubmit ? f.requestSubmit() : f.submit(); } return '1'; }
  if (what.startsWith('pick:')) { const want = what.slice(5).trim().toLowerCase(); if (e.tagName !== 'SELECT') return JSON.stringify({ error: 'not a dropdown list: click it, then click the option that appears' });
    const o = [...e.options]; const hit = o.find(x => x.text.trim().toLowerCase() === want || x.value.toLowerCase() === want) || o.find(x => x.text.toLowerCase().includes(want));
    if (!hit) return JSON.stringify({ error: 'no such option. Options: ' + o.map(x => x.text.trim()).slice(0, 40).join(' | ') });
    e.focus(); e.value = hit.value; hit.selected = true; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return JSON.stringify({ ok: hit.text.trim() }); }
  let r = e.getBoundingClientRect();
  if (what === 'spot' && (r.width < 1 || r.height < 1 || !shows(e))) return JSON.stringify({ gone: label(e) || (e.textContent || '').trim().slice(0, 60) });
  if (r.top < 60 || r.bottom > innerHeight - 40 || r.left < 0 || r.right > innerWidth) { e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); r = e.getBoundingClientRect(); }
  const p = spot(e), base = { name: label(e), tag: e.tagName.toLowerCase(), type: e.type || '', disabled: !!e.disabled, editable: e.isContentEditable || /^(INPUT|TEXTAREA)$/.test(e.tagName) };
  if (!p.hit && p.x !== undefined) return JSON.stringify({ ...base, x: p.x, y: p.y });
  const l = p.hit && layerOf(p.hit);
  return JSON.stringify({ ...base, x: r.left + r.width / 2, y: r.top + r.height / 2, covered: p.hit ? ((l || p.hit).innerText || '').replace(/\s+/g, ' ').trim().slice(0, 120) || (p.hit.tagName.toLowerCase() + ' ' + (p.hit.id || p.hit.className || '')) : '' });
})"""
_HPOINTER_JS = r"""((x, y, ms, press) => { let h = document.querySelector('hermes-pointer');
  if (!h) { h = document.createElement('hermes-pointer'); h.setAttribute('aria-hidden', 'true'); const s = h.style; s.position = 'fixed'; s.left = s.top = '0'; s.zIndex = '2147483647'; s.pointerEvents = 'none';
    const r = h.attachShadow({ mode: 'open' }), ns = 'http://www.w3.org/2000/svg', v = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    v.setAttribute('width', '26'); v.setAttribute('height', '26'); v.setAttribute('viewBox', '0 0 26 26'); p.setAttribute('d', 'M4 2 L4 20 L9 15.5 L12.4 23 L15.6 21.6 L12.3 14.3 L19 14 Z');
    p.setAttribute('fill', '#111'); p.style.transformOrigin = '4px 2px'; p.setAttribute('stroke', '#fff'); p.setAttribute('stroke-width', '1.6'); v.appendChild(p); r.appendChild(v); (document.body || document.documentElement).appendChild(h);
    h._at = [x, y]; s.transform = `translate(${x - 4}px,${y - 2}px)`; }
  clearTimeout(h._t); h.style.opacity = '1';
  h.animate([{ transform: `translate(${h._at[0] - 4}px,${h._at[1] - 2}px)` }, { transform: `translate(${x - 4}px,${y - 2}px)` }], { duration: ms, easing: 'ease-in-out', fill: 'forwards' }); h._at = [x, y];
  if (press) h.shadowRoot.querySelector('path').animate([{ transform: 'scale(1)' }, { transform: 'scale(.65)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 320 });
  h._t = setTimeout(() => h.remove(), 6000); return 1; })"""

def _hstate(**change):
    """What must survive between calls (each call is a new process): frames of the last snapshot, mouse position."""
    import os
    path = os.path.join(os.environ.get("BH_AGENT_WORKSPACE") or os.path.expanduser("~"), ".hermes_page.json")
    try:
        with open(path, encoding="utf-8") as fh:
            state = _hj.load(fh)
    except Exception:
        state = {}
    if change:
        state.update(change)
        try:
            with open(path, "w", encoding="utf-8") as fh:
                _hj.dump(state, fh)
        except OSError:
            pass
    return state

def _hframe_eval(frame, code):
    """Run JS inside an embedded frame, whether it shares the page's process or has its own."""
    if frame["own"]:
        sid = cdp("Target.attachToTarget", targetId=frame["id"], flatten=True)["sessionId"]
        try:
            return cdp("Runtime.evaluate", session_id=sid, expression=code, returnByValue=True)["result"].get("value")
        finally:
            try:
                cdp("Target.detachFromTarget", sessionId=sid)
            except Exception:
                pass
    ctx = cdp("Page.createIsolatedWorld", frameId=frame["id"], worldName="hermes")["executionContextId"]
    return cdp("Runtime.evaluate", contextId=ctx, expression=code, returnByValue=True)["result"].get("value")

def _hframes():
    """Embedded frames big enough to matter, with where they sit in the page."""
    found, size = [], js("[innerWidth, innerHeight]")
    def nested(tree, own):
        for child in tree.get("childFrames") or []:
            found.append({"id": child["frame"]["id"], "url": child["frame"].get("url", ""), "own": own})
            nested(child, own)
    nested(cdp("Page.getFrameTree")["frameTree"], False)
    known = {f["id"] for f in found}
    found += [{"id": t["targetId"], "url": t.get("url", ""), "own": True} for t in cdp("Target.getTargets")["targetInfos"]
              if t["type"] == "iframe" and t["targetId"] not in known]
    if not found:
        return []
    cdp("DOM.enable")
    out = []
    for frame in found:
        try:
            owner = cdp("DOM.getFrameOwner", frameId=frame["id"])["backendNodeId"]
            box = cdp("DOM.getBoxModel", backendNodeId=owner)["model"]
        except Exception:  # hidden, or a frame of another tab
            continue
        x, y = box["content"][0], box["content"][1]
        if box["width"] >= 60 and box["height"] >= 30 and x < size[0] and y < size[1] and x + box["width"] > 0 and y + box["height"] > 0:
            out.append({**frame, "x": x, "y": y})
    return out[:6]

def _hlook(max_refs=150, view=False, find=""):
    ask, base = _hj.dumps(str(find or "")[:120]), int(_hstate().get("last") or 0)
    base = 0 if base > 20000 else base
    info = _hj.loads(js(_HSNAP_JS + "(%d, %s, '', %s, %d)" % (int(max_refs), "true" if view else "false", ask, base)))
    frames, small = {}, []
    try:
        for k, frame in enumerate(_hframes(), 1):
            try:
                inner = _hj.loads(_hframe_eval(frame, _HSNAP_JS + "(40, %s, 'f%d', %s, %d)" % ("true" if view else "false", k, ask, base)) or "null")
            except Exception:
                continue
            if inner and inner["n"]:
                frames["f%d" % k] = {"id": frame["id"], "own": frame["own"]}
                where = "EMBEDDED FRAME f%d %s" % (k, inner["title"] or frame["url"][:60])
                inside = [w for w in inner["lines"] if not w.startswith("== ")]
                if len(inside) < 2 and not inner["focus"] and "captcha" not in where.lower():
                    small.append(" ".join(inside)[:70])
                else:
                    info["lines"] += ["== " + where] + inside
                info["last"] = max(info["last"], inner["last"])
                info["fresh"] += inner["fresh"]
                info["focus"] += [{**hit, "line": hit["line"] + " (in frame f%d)" % k} for hit in inner["focus"]]
    except Exception:
        pass
    if small:
        info["lines"].append("== SMALL FRAMES (ads, widgets): " + " · ".join(small))
    info["focus"] = sorted(info["focus"], key=lambda hit: -hit["score"])[:6]
    _hstate(frames=frames, last=info["last"])
    return info

def _hview(info):
    from urllib.parse import unquote as _uq
    text = "# %s\n%s  (scroll %s)" % (info["title"], _uq(info["url"])[:300], info["scroll"])
    if info.get("layout"):
        text += "\nLAYOUT (percent of the screen): " + info["layout"]
    for popup in info["popups"]:
        text += "\nPOPUP IN FRONT of the page (deal with it first%s): %s\n  %s" % (
            "; action=close_popup closes it" if popup["closer"] and not popup["asks"] else "", popup["text"],
            "\n  ".join(popup["lines"]) or "(nothing to click in it: try key Escape)")
    if info["focus"]:
        text += "\nCLOSEST TO WHAT YOU LOOK FOR:\n  " + "\n  ".join(hit["line"] for hit in info["focus"])
    text += "\n" + "\n".join(info["lines"])
    if info["more"]:
        text += "\n... more elements: scroll and look again"
    return text

def snapshot(max_refs=150, show=True):
    """Short outline of the page: popups, H1-H3 headings and every visible actionable element as [eN] role "label"."""
    text = _hview(_hlook(max_refs))
    if show:
        print(text)
    return text

def _hresolve(words):
    """The ref of the one element these words describe; when several fit, says which, so the agent chooses."""
    import re
    if re.fullmatch(r"\[?(f\d+)?e\d+\]?", str(words).strip()):
        return str(words).strip().strip("[]")
    hits = _hlook(10, find=words)["focus"]
    if not hits:
        raise RuntimeError("nothing on this page looks like \"%s\": scroll, open the right menu, or look with other words" % words)
    if not hits[0]["ref"]:
        raise RuntimeError(hits[0]["line"])
    if len(hits) > 1 and hits[1]["ref"] and hits[0]["score"] - hits[1]["score"] < 1.5:
        raise RuntimeError("several things fit \"%s\"; use the ref of the right one:\n  %s" % (words, "\n  ".join(h["line"] for h in hits)))
    return hits[0]["ref"]

def _href(ref, what="spot"):
    """Element [ref] of the latest snapshot, in page coordinates; raises when it is gone."""
    import re
    ref = str(ref).strip().strip("[]@")
    if not re.fullmatch(r"(f\d+)?e\d+", ref):
        ref = _hresolve(ref)
    code = _HFIND_JS + "(%s, %s)" % (_hj.dumps(ref), _hj.dumps(what))
    if ref[0] != "f":
        got = js(code)
    else:
        name = ref[:ref.index("e")]
        frame = (_hstate().get("frames") or {}).get(name)
        got = _hframe_eval(frame, code) if frame else None
    if not got:
        raise RuntimeError("ref %s is gone (the page changed). Use a ref from the list below" % ref)
    got = _hj.loads(got)
    if isinstance(got, dict) and "gone" in got:
        raise RuntimeError("%s \"%s\" is not on show now (its menu or popup closed): open that again first" % (ref, got["gone"]))
    if ref[0] == "f" and isinstance(got, dict) and "x" in got:
        live = next((f for f in _hframes() if f["id"] == frame["id"]), None)
        if live is None:
            raise RuntimeError("the embedded frame of %s is not visible: scroll to it and look again" % ref)
        got["x"] += live["x"]; got["y"] += live["y"]
    return got

def _href_center(ref):
    spot = _href(ref)
    if spot.get("covered"):
        raise RuntimeError("%s \"%s\" is covered by something in front of it: \"%s\". Close that first (its close button, or Escape), "
                           "then look again." % (ref, spot["name"], spot["covered"]))
    return spot["x"], spot["y"]

def _hmouse(kind, x, y, **more):
    return cdp("Input.dispatchMouseEvent", type=kind, x=x, y=y, **more)

def mouse_move(x, y, held=0):
    """Move the pointer the way a hand does: along a slightly bent path, slower at both ends."""
    import math
    at = _hstate().get("mouse") or [x * 0.6 + 80, y * 0.6 + 60]
    far = math.hypot(x - at[0], y - at[1])
    steps = max(3, min(18, int(far / 35)))
    try:
        js(_HPOINTER_JS + "(%f, %f, %d, false)" % (x, y, steps * 14))
    except Exception:
        pass
    bend = min(40.0, far / 8)
    try:  # inside an open menu go along it, not across other entries that would close it
        corner = js("""((x0, y0, x1, y1) => { const at = (x, y) => document.elementFromPoint(x, y), a = at(x0, y0), b = at(x1, y1); if (!a || !b) return null;
          let c = a; while (c && !c.contains(b)) c = c.parentElement; if (!c || c === document.body || c === document.documentElement) return null;
          const r = c.getBoundingClientRect(); if (r.width * r.height > innerWidth * innerHeight * .7) return null;
          for (const [x, y] of [[x0, y1], [x1, y0]]) { const m = at(x0 + (x - x0) / 2, y0 + (y - y0) / 2), e = at(x, y); if (e && m && c.contains(e) && c.contains(m)) return [x, y]; } return null; })(%f,%f,%f,%f)""" % (at[0], at[1], x, y))
    except Exception:
        corner = None
    if corner and not held:
        for a, b in ((at, corner), (corner, [x, y])):
            for i in range(1, 7):
                _hmouse("mouseMoved", a[0] + (b[0] - a[0]) * i / 6, a[1] + (b[1] - a[1]) * i / 6, button="none")
                _ht.sleep(0.015)
        steps = 0
    for i in range(1, steps + 1):
        t = i / steps
        ease = t * t * (3 - 2 * t)
        arc = math.sin(math.pi * t) * bend / max(far, 1)
        _hmouse("mouseMoved", at[0] + (x - at[0]) * ease - (y - at[1]) * arc, at[1] + (y - at[1]) * ease + (x - at[0]) * arc,
                buttons=held, button="left" if held else "none")
        _ht.sleep(0.01)
    _hmouse("mouseMoved", x, y, buttons=held, button="left" if held else "none")
    _hstate(mouse=[x, y])

def _htrail(x, y, start):
    """One picture of the moment before a press, with where the pointer came from, for the record the user can replay."""
    import base64, os
    folder, view = os.environ.get("HERMES_TRAIL_DIR"), os.environ.get("HERMES_TRAIL_VIEW")
    if not folder or not view:
        return
    hide = "(h => { if (h) h.style.visibility = '%s'; return 1; })(document.querySelector('hermes-pointer'))"
    try:
        made = len([f for f in os.listdir(folder) if f.endswith(".json")])
        if made >= 10:
            return
        seen = _hj.loads(js(view))
        if not str(seen.get("url", "")).startswith("http"):
            return
        width, height = js("[innerWidth, innerHeight]")
        name = js("""((x, y) => { let e = document.elementFromPoint(x, y); if (!e) return ''; e = e.closest('a,button,label,summary,[role],[onclick]') || e;
          const words = e.getAttribute('aria-label') || e.innerText || e.getAttribute('alt') || e.getAttribute('title') || (e.querySelector('img[alt]') || {}).alt || '';
          return String(words).replace(/\\s+/g, ' ').trim().slice(0, 40); })(%f, %f)""" % (x, y))
        path = os.path.join(folder, "%02d" % made)
        mask = os.environ.get("HERMES_TRAIL_MASK")
        def shoot():
            return cdp("Page.captureScreenshot", format="jpeg", quality=65, _response_timeout=5).get("data") or ""
        secret, data = bool(seen.pop("secret", False)), ""
        js(hide % "hidden")
        try:
            if not secret:
                data = shoot()
                secret = bool(_hj.loads(js(view)).get("secret"))  # such a form opened while the picture was taken
            if secret:  # a sign-in or card form: the fields are painted over first; no paint, no picture
                data = ""
                try:
                    if mask and js(mask + "(true)") == 1:
                        data = shoot()
                finally:
                    if mask:
                        js(mask + "(false)")
        finally:
            js(hide % "")
        seen["masked"] = secret
        if data:
            with open(path + ".jpg", "wb") as fh:
                fh.write(base64.b64decode(data))
        seen.update(name=name, at=_ht.time(), pointer={"x": x, "y": y, "fx": start[0], "fy": start[1], "w": width, "h": height})
        with open(path + ".json", "w", encoding="utf-8") as fh:
            _hj.dump(seen, fh)
    except Exception:
        pass

def mouse_click(x, y, button="left", count=1):
    """Move there and press the real mouse button."""
    start = _hstate().get("mouse") or [x * 0.6 + 80, y * 0.6 + 60]
    mouse_move(x, y)
    _ht.sleep(0.06)
    bits = {"left": 1, "right": 2, "middle": 4}[button]
    try:
        js(_HPOINTER_JS + "(%f, %f, 1, true)" % (x, y))
    except Exception:
        pass
    _htrail(x, y, start)
    for n in range(1, count + 1):
        _hmouse("mousePressed", x, y, button=button, buttons=bits, clickCount=n)
        _ht.sleep(0.05)
        try:
            _hmouse("mouseReleased", x, y, button=button, buttons=0, clickCount=n, _response_timeout=2.5)
        except TimeoutError:  # the click opened a message box, or the page is busy with it: it did arrive
            return
        _ht.sleep(0.07 if n < count else 0)

def keyboard_type(text):
    """Type on the keyboard, key by key; Korean and other non-ASCII text goes in as an input method would commit it."""
    import re
    text = str(text)
    if len(text) > 400:  # a long passage is pasted, as a person would
        type_text(text)
        return
    for part in re.findall(r"[\x20-\x7e]|[^\x00-\x7f]+|[\n\t]", text):
        if part == "\n":
            press_key("Enter")
        elif part == "\t":
            press_key("Tab")
        elif ord(part[0]) < 127:
            press_key(part)
        else:
            type_text(part)
        _ht.sleep(0.012)

def click(ref):
    """Click element [ref] from the latest snapshot() with the real mouse."""
    _hshow()
    x, y = _href_center(ref)
    mouse_click(x, y)
    _ht.sleep(0.3)

def fill(ref, text, submit=False):
    """Replace the text of input [ref]: click it, select all, type; optionally press Enter."""
    text = str(text)
    ref = _hresolve(ref)
    kind = _href(ref).get("type")
    if kind in ("date", "time", "month", "week", "datetime-local", "color", "range"):
        _href(ref, "set:" + text)
        return _href(ref, "value")
    if kind == "file":
        raise RuntimeError("choosing a file is for the user: call browser_handoff")
    click(ref)
    try:
        _href(ref, "focus")
    except RuntimeError:
        # Some sites swap the box for a richer one when it is clicked. A person types where the cursor now is; so do we.
        if ref[0] == "f" or not js("""((ref) => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
          if (!a || !(a.isContentEditable || a.matches('textarea,input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio])'))) return false;
          a.setAttribute('data-hermes-ref', ref); if (window.__hermesRefs) window.__hermesRefs.own.set(a, ref); return true; })(%s)""" % _hj.dumps(ref)):
            raise
    if (_href(ref, "value") or {}).get("n"):
        select = {"key": "a", "code": "KeyA", "modifiers": _hmod(), "windowsVirtualKeyCode": 65, "nativeVirtualKeyCode": 65}
        cdp("Input.dispatchKeyEvent", type="rawKeyDown", commands=["selectAll"], **select)
        cdp("Input.dispatchKeyEvent", type="keyUp", **select)
        press_key("Backspace")
    keyboard_type(text)
    now = _href(ref, "value")
    if now["n"] != len(text) and "\n" not in text and now["n"] == 0:  # the field ignored single keys
        type_text(text)
        now = _href(ref, "value")
    if submit:
        before = js("location.href")
        _ht.sleep(0.15)
        press_key("Enter")
        _ht.sleep(0.8)
        if js("location.href") == before:  # some sites ignore Enter: submit the field's form
            try:
                _href(ref, "submit")
            except Exception:
                pass
            _ht.sleep(0.5)
    return now

def _hmod():
    return 4 if "Mac" in (cdp("Browser.getVersion").get("userAgent") or "") else 2

_hfill_input = fill_input
def fill_input(selector, text, *args, **kw):
    """The harness's fill_input, also taking a ref of the latest snapshot."""
    import re
    if re.fullmatch(r"\[?(f\d+)?e\d+\]?", str(selector)):
        return fill(selector, text)
    return _hfill_input(selector, text, *args, **kw)

def wait_for(text=None, selector=None, gone=False, timeout=10.0):
    """Wait until `text` appears in the page (or `selector` matches); gone=True waits for it to disappear."""
    probe = ("document.body && document.body.innerText.includes(%s)" % _hj.dumps(text)) if text else \
            ("!!document.querySelector(%s)" % _hj.dumps(selector))
    end = _ht.time() + timeout
    while _ht.time() < end:
        try:
            if bool(js(probe)) != bool(gone):
                return True
        except Exception:
            pass
        _ht.sleep(0.25)
    raise TimeoutError("wait_for(%r) timed out after %ss" % (text or selector, timeout))

def read(max_chars=4000):
    """The page's visible text (trimmed), for reading articles and results."""
    return str(js("(document.querySelector('main, article, [role=main], #content') || document.body || {innerText: ''}).innerText") or "")[:max_chars]
# ── browser_act: one human-like step, answered with what the screen shows afterwards ──
def _hlines():
    """Visible text line by line (rotating banners left out), and the state of the fields."""
    try:
        lines, form = _hj.loads(js(_HTEXT_JS + "()"))
        return lines, form
    except Exception:
        return [], ""

def _hdialog():
    try:
        return page_info().get("dialog")
    except Exception:
        return None

def _hanswer(said):
    """Reads out message boxes that only need OK and closes them; true when one waits for the agent's choice."""
    for _ in range(4):
        box = _hdialog()
        if not box:
            return False
        text = 'The page showed a message: "%s"' % str(box.get("message") or "")[:300]
        if not said or said[-1] != text:
            said.append(text)
        if box.get("type") not in ("alert", "beforeunload"):
            return True
        try:
            cdp("Page.handleJavaScriptDialog", accept=True, _response_timeout=3)
        except Exception:
            pass
        _ht.sleep(0.25)
    return False

def _hsettle(said, limit=9.0):
    """Wait until the page stops changing (a navigation, a request). Banners that never stop do not count for long."""
    start, last, same, ready = _ht.time(), None, 0, None
    _ht.sleep(0.25)
    while _ht.time() - start < limit and same < 3:
        try:
            state, url, size, busy = cdp("Runtime.evaluate", _response_timeout=1.5, returnByValue=True, expression="""[document.readyState, location.href, document.getElementsByTagName('*').length, [...document.querySelectorAll('[aria-busy=true],[class*=loading],[class*=spinner],[id*=loading]')]
              .some(e => { const r = e.getBoundingClientRect(); return r.width > 8 && r.height > 8 && r.bottom > 0 && r.top < innerHeight && r.width < innerWidth * 1.1 && (!e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true })); })]""")["result"]["value"]
            now = [state, url, size]
        except Exception:  # a message box holds the page, or it is between two pages
            now, busy = None, True
            if _hanswer(said):
                return True
            try:
                if current_tab()["targetId"] not in _hpages():
                    return False
            except Exception:
                return False
        if now and now[0] == "complete":
            ready = ready or _ht.time()
        if ready and _ht.time() - ready > 4.0:  # something keeps spinning: that is how this page looks
            break
        if now and now[0] == "complete" and not busy:
            same = same + 1 if now == last else 0
            if _ht.time() - ready > 2.0:
                break
        else:
            same = 0
        last = now
        _ht.sleep(0.15)
    return False

def _hpages():
    return {t["targetId"]: t for t in cdp("Target.getTargets")["targetInfos"] if t["type"] == "page"}

def hermes_act(action, ref="", text="", x=None, y=None, to_ref="", to_x=None, to_y=None, url="", key="", direction="down", amount=1, submit=False,
               fields=None, seconds=8.0, accept=True, find=""):
    done, failed, said, before, pages, here = "", "", [], ([], ""), {}, ""
    start_url = ""
    try:
        here = current_tab()["targetId"]
        pages = _hpages()
        mine = _hstate()
        if here not in pages or (mine.get("tab") and mine["tab"] not in pages and here not in (mine.get("trail") or [])):
            # The tab was closed (a sign-in window that finished): back to the one it came from, not to whatever else is open.
            back = [t for t in mine.get("trail") or [] if t in pages]
            if back:
                switch_tab(back[-1]); here = back[-1]
        _hstate(tab=here) if action != "open" else None
    except Exception:
        pass
    if action not in ("open", "dialog", "answered"):
        try:
            _hshow()
        except Exception:
            pass
        before = _hlines()
        try:
            start_url = js("location.href")
        except Exception:
            pass
    def point():
        if ref:
            where = _hresolve(ref)
            spot = _href(where)
            if spot.get("disabled"):
                raise RuntimeError("%s \"%s\" is disabled: something else has to be filled in or chosen first" % (ref, spot["name"]))
            if spot.get("covered"):
                raise RuntimeError("%s \"%s\" is behind something: \"%s\". Close that first (its close button, or key Escape)" % (ref, spot["name"], spot["covered"]))
            return spot["x"], spot["y"], "[%s] %s" % (where, spot["name"])
        if x is None or y is None:
            raise RuntimeError("give a ref from the last look (or x and y)")
        return float(x), float(y), "(%d, %d)" % (x, y)
    def write(where, words, enter):
        now = fill(where, words)
        if now["n"] == 0 and words:
            raise RuntimeError("%s did not take the text: click it first, or choose another field" % where)
        if now["v"] is not None and now["v"] != words and "\n" not in words:
            said.append("The field now shows \"%s\", not exactly what was typed." % now["v"][:80])
        if enter:
            _ht.sleep(0.15); press_key("Enter")
    try:
        if action == "open":
            mine = _hstate().get("tab")
            if mine and mine == here:
                goto_url(url)
            else:
                opened = new_tab(url)
                if opened and current_tab()["targetId"] != opened:
                    switch_tab(opened)
            here = current_tab()["targetId"]
            _hstate(tab=here, trail=[here]); _hshow(); done = "opened"
        elif action == "answered":  # through the supervisor
            done = "answered the message box"
        elif action == "look":
            done = "looked"
        elif action in ("click", "double_click", "right_click", "hover"):
            px, py, name = point()
            if action == "hover":
                mouse_move(px, py); _ht.sleep(0.4)
            else:
                mouse_click(px, py, "right" if action == "right_click" else "left", 2 if action == "double_click" else 1)
            done = "%s %s" % ({"hover": "pointed at", "double_click": "double-clicked", "right_click": "right-clicked"}.get(action, "clicked"), name)
        elif action == "type":
            if ref:
                write(ref, str(text), submit)
            else:
                if x is not None and y is not None:
                    mouse_click(float(x), float(y)); _ht.sleep(0.15)
                keyboard_type(text)
                if submit:
                    press_key("Enter")
            done = "typed" + (" and pressed Enter" if submit else "")
        elif action == "fill_form":
            for item in fields or []:
                write(str(item["ref"]), str(item.get("text", "")), False)
            done = "filled %d fields" % len(fields or [])
            if ref:
                px, py, name = point(); mouse_click(px, py); done += " and clicked " + name
            elif submit:
                press_key("Enter"); done += " and pressed Enter"
        elif action == "key":
            parts = [p.strip() for p in str(key or text).split("+") if p.strip()] or ["+"]
            names = {"enter": "Enter", "return": "Enter", "esc": "Escape", "escape": "Escape", "tab": "Tab", "space": " ", "backspace": "Backspace", "delete": "Delete",
                     "up": "ArrowUp", "down": "ArrowDown", "left": "ArrowLeft", "right": "ArrowRight", "home": "Home", "end": "End", "pageup": "PageUp", "pagedown": "PageDown"}
            mods = sum({"alt": 1, "ctrl": 2, "control": 2, "cmd": 4, "meta": 4, "shift": 8}.get(p.lower(), 0) for p in parts[:-1])
            for _ in range(max(1, min(int(amount or 1), 30))):
                press_key(names.get(parts[-1].lower(), parts[-1]), mods)
                _ht.sleep(0.03)
            done = "pressed " + "+".join(parts)
        elif action == "select":
            got = _href(ref, "pick:" + str(text))
            if got.get("error"):
                raise RuntimeError(got["error"])
            done = "chose \"%s\"" % got["ok"]
        elif action == "scroll":
            size = js("[innerWidth, innerHeight]")
            px, py = point()[:2] if ref or x is not None else (size[0] / 2, size[1] / 2)
            mouse_move(px, py)
            far = 1
            if direction in ("top", "bottom"):  # all the way, however long the page is
                amount, direction, far = 10, {"top": "up", "bottom": "down"}[direction], 60
            sign = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}[direction]
            for _ in range(5 * max(1, min(int(amount or 1), 10))):
                _hmouse("mouseWheel", px, py, deltaX=sign[0] * size[0] * 0.16, deltaY=sign[1] * size[1] * 0.16 * far)
                _ht.sleep(0.03)
            done = "scrolled " + direction
        elif action == "drag":
            px, py, name = point()
            if to_ref:
                spot = _href(to_ref); tx, ty = spot["x"], spot["y"]
            else:
                tx, ty = float(to_x), float(to_y)
            mouse_move(px, py); _hmouse("mousePressed", px, py, button="left", buttons=1, clickCount=1); _ht.sleep(0.12)
            mouse_move(tx, ty, held=1); _ht.sleep(0.12); _hmouse("mouseReleased", tx, ty, button="left", buttons=0, clickCount=1)
            done = "dragged " + name
        elif action == "wait":
            if text:
                wait_for(text=str(text), timeout=min(float(seconds), 60))
            else:
                _ht.sleep(min(float(seconds), 30))
            done = "waited"
        elif action == "back":
            history = cdp("Page.getNavigationHistory")
            if history["currentIndex"] < 1:
                raise RuntimeError("there is no earlier page")
            cdp("Page.navigateToHistoryEntry", entryId=history["entries"][history["currentIndex"] - 1]["id"]); done = "went back"
        elif action == "dialog":
            cdp("Page.handleJavaScriptDialog", accept=bool(accept), _response_timeout=5, **({"promptText": str(text)} if text else {})); done = "answered the message box"
        elif action == "close_popup":
            closed, rest = [], _hstate().get("mouse")
            for _ in range(6):
                front = [w for w in _hlook(1, view=True)["popups"] if w["closer"] and not w["asks"]]
                if not front:
                    break
                mouse_click(*_href_center(front[0]["closer"])); _ht.sleep(0.5)
                if front[0]["text"] in closed:
                    raise RuntimeError("the popup does not close: %s" % front[0]["text"][:80])
                closed.append(front[0]["text"])
            if not closed:
                raise RuntimeError("no popup with a close button is in front")
            if rest:  # back to where the hand was: a menu that is open only under the mouse opens again
                mouse_move(*rest); _ht.sleep(0.2)
            done = "closed %d popup(s): %s" % (len(closed), " / ".join(w[:50] for w in closed))
        elif action == "read":
            text = read(200000 if find else 12000)
            if find:
                rows, words = text.split("\n"), [w for w in str(find).lower().split() if w]
                hits = [i for i, row in enumerate(rows) if any(w in row.lower() for w in words)]
                hits.sort(key=lambda i: -sum(w in " ".join(rows[max(0, i - 2):i + 3]).lower() for w in words))
                keep = sorted({k for i in hits[:12] for k in range(max(0, i - 3), min(len(rows), i + 5))})
                text = "\n".join(("... " if n and keep[n - 1] != i - 1 else "") + rows[i] for n, i in enumerate(keep))[:9000] or "The page text does not mention: " + find
            print(text); return
        elif action == "screenshot":
            print(capture_screenshot(max_dim=1400)); done = "took a screenshot"
    except Exception as exc:
        failed = str(exc).strip() or type(exc).__name__
    if action not in ("look", "hover") or failed:
        waits = _hanswer(said) or (action != "screenshot" and _hsettle(said)) or _hanswer(said)
        if said and "timed out" in failed:
            failed = ""
        if waits:
            print("\n".join([("NOT DONE: " + failed) if failed else "OK: " + (done or action)] + said + ["It waits for an answer: use action=dialog with accept true or false."])); return
        try:
            fresh = [t for i, t in _hpages().items() if i not in pages and i != here and t.get("openerId") == here]
            if fresh and action != "open":
                switch_tab(fresh[-1]["targetId"])
                _hstate(tab=fresh[-1]["targetId"], trail=((_hstate().get("trail") or [here]) + [fresh[-1]["targetId"]])[-6:])
                said.append("A new tab opened; you are in it now. When it closes you return to the previous one."); _hsettle(said)
            elif action != "open" and here not in _hpages():
                back = [t for t in _hstate().get("trail") or [] if t in _hpages()]
                if back:
                    switch_tab(back[-1]); _hstate(tab=back[-1]); said.append("That tab closed; you are back in the previous one."); _hsettle(said)
        except Exception:
            pass
    print(("NOT DONE: " + failed) if failed else "OK: " + (done or action))
    for line in said:
        print(line)
    try:
        try:
            info = _hlook(110, view=True, find=find)
        except Exception:  # the page moved on while it was being read
            _ht.sleep(0.8); _hsettle(said, 4.0)
            info = _hlook(110, view=True, find=find)
    except Exception as exc:
        print("The page is not readable yet (%s). Use action=wait, then look." % str(exc)[:160]); return
    lines, form = _hlines()
    import re, zlib
    now_in, seen = (_hstate().get("tab") or here), _hstate().get("seen") or {}
    known, new = set(before[0]), []
    if now_in != here or action in ("dialog", "answered"):  # another tab than the one looked at before the step
        old = set(seen.get(now_in) or [])
        known = {line for line in lines if zlib.crc32(line.encode()) in old}
    seen.pop(now_in, None)
    seen[now_in] = [zlib.crc32(line.encode()) for line in lines[:1500]]
    _hstate(seen=dict(list(seen.items())[-3:]))
    for line in lines:
        if line not in known and len(line) > 1:
            known.add(line); new.append(line)
    view = _hview(info)
    new = [line for line in new if line not in view] if action in ("open", "back") or info["url"] != start_url else new
    head = (info["title"] + " " + info["url"] + " " + " ".join(lines[:12])).lower()
    if len(lines) < 60 and re.search(r"just a moment|잠시만 기다리|attention required|access denied|you have been blocked|보안 확인 수행|verify you are (a )?human|unusual traffic|비정상적인 트래픽|/sorry/index|captcha|로봇이 아닙니다|봇이 아님", head):
        print("THE SITE IS CHECKING FOR ROBOTS or refuses this browser. Do not try to get around it. A check that asks for a person: call browser_handoff so the user "
              "does it, then look again. A plain refusal: tell the user, and get the information from another site or web_search.")
    if action not in ("look", "scroll", "screenshot", "wait") and new and len(new) < 600:
        print("NEW TEXT ON THE PAGE: " + " / ".join(new[:16])[:1000])
    elif not failed and not said and not new and action in ("click", "double_click", "key", "select", "drag") and info["url"] == start_url and form == before[1] and lines == before[0]:
        print("NOTHING CHANGED on the page after this. It may need another element (a button beside it, a double_click), a moment (wait), or it was already so.")
    plain = lambda line: re.sub(r"\d+", "#", line)  # a clock or a counter is not news
    still = set(map(plain, lines))
    gone = [line for line in dict.fromkeys(before[0]) if len(line) > 1 and plain(line) not in still] if before[0] and info["url"] == start_url else []
    if action in ("click", "hover", "scroll", "key") and 0 < len(gone) < 12:
        print("NO LONGER SHOWN: " + " / ".join(gone)[:300] + " (a menu that opens under the mouse closes when it leaves: hover it again)")
    if find and not info["focus"]:
        print("Nothing here looks like \"%s\"." % find)
    if info["fresh"] and not info["focus"] and action not in ("look", "scroll", "open") and info["url"] == start_url:
        print("NEW HERE, what the step opened:\n  " + "\n  ".join(info["fresh"][:20]))
    print(view)
    hidden = [w for w in ("%d above" % info["above"] if info["above"] else "", "%d below" % info["below"] if info["below"] else "") if w]
    if hidden:
        print("(only what is on screen is listed; more elements: %s - scroll to see them)" % ", ".join(hidden))
# hermes: end of page helpers
'''
