// pgkiln builder: behaviour on top of the server-rendered builder pages,
// loaded only by builder pages after app.js (the runtime never loads it).
// Everything here is an enhancement: without script the panes are stacked
// sections, every component is a link and the Arrange buttons are plain forms.
//
//  - [data-tabs]: the .tab-panel[data-tab] children become tabs (optionally
//    only while data-tabs-media matches, e.g. the designer's panes on phones);
//  - .pd-tree: an ARIA tree with collapsible folders and arrow-key navigation;
//  - the property editor: a filter box and collapsible property groups;
//  - the layout canvas: drag and drop to move / create / resize components,
//    Alt+arrow keys as the keyboard alternative, zoom and maximize;
//  - input[data-filter-list]: filters the rows it names as you type;
//  - the query builder's canvas: tables placed and dragged, joins drawn as lines.
(() => {
  'use strict';
  const store = {
    get(k) {
      try {
        return window.localStorage.getItem(`pgkiln.builder.${k}`);
      } catch {
        return null;
      }
    },
    set(k, v) {
      try {
        if (v === null) window.localStorage.removeItem(`pgkiln.builder.${k}`);
        else window.localStorage.setItem(`pgkiln.builder.${k}`, v);
      } catch {}
    },
  };

  // ---------------------------------------------------------------- tabs
  function tabify(box) {
    const panels = [...box.children].filter((c) => c.matches('.tab-panel[data-tab]'));
    if (!panels.length) return;
    const key = box.dataset.tabs;
    const list = document.createElement('div');
    list.className = 'tablist';
    list.setAttribute('role', 'tablist');
    if (box.getAttribute('aria-label')) list.setAttribute('aria-label', box.getAttribute('aria-label'));
    const tabs = panels.map((panel) => {
      const t = document.createElement('button');
      t.type = 'button';
      t.id = `${panel.id}-tab`;
      t.setAttribute('role', 'tab');
      t.setAttribute('aria-controls', panel.id);
      const title = panel.querySelector(':scope > .tab-title');
      t.innerHTML = title ? title.innerHTML : panel.id;
      if (title) t.title = title.textContent.trim();
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', t.id);
      list.appendChild(t);
      return t;
    });
    const select = (i, focus) => {
      tabs.forEach((t, j) => {
        const on = i === j;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        panels[j].hidden = !on;
      });
      if (focus) tabs[i].focus();
      box.dispatchEvent(new CustomEvent('pgkiln:tab', { detail: panels[i], bubbles: true }));
    };
    const remember = (i) => {
      if (box.hasAttribute('data-tabs-remember')) store.set(`tab.${key}`, panels[i].id);
    };
    list.addEventListener('click', (e) => {
      const t = e.target.closest('[role=tab]');
      if (t) {
        select(tabs.indexOf(t), false);
        remember(tabs.indexOf(t));
      }
    });
    // a link to a panel (#id) opens its tab (the REST API page's "Which one do I need?")
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href^="#"]');
      const i = a ? panels.findIndex((p) => `#${p.id}` === a.getAttribute('href')) : -1;
      if (i < 0 || !box.classList.contains('tabs-on')) return;
      e.preventDefault();
      select(i, true);
      remember(i);
    });
    window.addEventListener('hashchange', () => {
      const i = panels.findIndex((p) => `#${p.id}` === window.location.hash);
      if (i >= 0 && box.classList.contains('tabs-on')) select(i, false);
    });
    list.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (n === undefined) return;
      e.preventDefault();
      select((n + tabs.length) % tabs.length, true);
    });
    box.insertBefore(list, panels[0]);
    box.classList.add('tabs-on');
    let active = panels.findIndex((p) => p.hasAttribute('data-tab-active'));
    // boxes marked data-tabs-remember reopen the tab used last (the gallery, the centre tabs)
    const remembered = box.hasAttribute('data-tabs-remember') && store.get(`tab.${key}`);
    const r = remembered ? panels.findIndex((p) => p.id === remembered) : -1;
    // (sprint 202) a panel marked data-tab-force opens even so (the Page Designer's Show as JSON)
    if (r >= 0 && !panels[active]?.hasAttribute('data-tab-force')) active = r;
    const h = window.location.hash.slice(1);
    const hi = h ? panels.findIndex((p) => p.id === h) : -1;
    if (hi >= 0 && !panels[active]?.hasAttribute('data-tab-force')) active = hi;
    select(Math.max(0, active), false);
    box._untab = () => {
      list.remove();
      box.classList.remove('tabs-on');
      for (const p of panels) {
        p.hidden = false;
        p.removeAttribute('role');
        p.removeAttribute('aria-labelledby');
      }
    };
  }
  function setupTabs(root = document) {
    for (const box of root.querySelectorAll('[data-tabs]')) {
      const media = box.dataset.tabsMedia && window.matchMedia(box.dataset.tabsMedia);
      if (!media) {
        tabify(box);
        continue;
      }
      const apply = () => {
        if (media.matches && !box.classList.contains('tabs-on')) tabify(box);
        else if (!media.matches && box._untab) {
          box._untab();
          box._untab = null;
        }
      };
      media.addEventListener('change', apply);
      apply();
    }
  }

  // ---------------------------------------------------------------- component tree
  function setupTree(tree) {
    tree.setAttribute('role', 'tree');
    const nodes = [];
    for (const li of tree.querySelectorAll('li')) {
      li.setAttribute('role', 'none');
      const node = li.querySelector(':scope > .pd-node');
      const sub = li.querySelector(':scope > ul');
      if (!node) continue;
      node.setAttribute('role', 'treeitem');
      node.tabIndex = -1;
      if (node.hasAttribute('aria-current')) node.setAttribute('aria-selected', 'true');
      if (sub) {
        sub.setAttribute('role', 'group');
        node.classList.add('has-kids');
        const label = node.textContent.trim();
        const saved = store.get(`tree.${label}`);
        if (saved === 'closed') li.setAttribute('data-collapsed', '');
        else if (saved === 'open') li.removeAttribute('data-collapsed');
        // the selected component is always visible
        if (li.querySelector('[aria-current]') && li.querySelector(':scope > ul [aria-current]')) li.removeAttribute('data-collapsed');
        node.setAttribute('aria-expanded', String(!li.hasAttribute('data-collapsed')));
      }
      nodes.push(node);
    }
    for (const ul of tree.querySelectorAll('ul')) if (!ul.getAttribute('role')) ul.setAttribute('role', 'group');
    const first = tree.querySelector('[role=treeitem][aria-current]') || nodes[0];
    if (first) first.tabIndex = 0;
    const visible = () => nodes.filter((n) => !n.closest('li[data-collapsed] > ul'));
    const toggle = (node, open) => {
      const li = node.closest('li');
      const now = !li.hasAttribute('data-collapsed');
      const next = open === undefined ? !now : open;
      li.toggleAttribute('data-collapsed', !next);
      node.setAttribute('aria-expanded', String(next));
      store.set(`tree.${node.textContent.trim()}`, next ? 'open' : 'closed');
    };
    const focus = (node) => {
      for (const n of nodes) n.tabIndex = -1;
      node.tabIndex = 0;
      node.focus();
    };
    tree.addEventListener('click', (e) => {
      const node = e.target.closest('.pd-node.has-kids');
      if (!node) return;
      // folders toggle; component nodes toggle only from the twisty
      if (node.matches('.pd-folder') || e.clientX - node.getBoundingClientRect().left < 20) {
        e.preventDefault();
        toggle(node);
      }
    });
    tree.addEventListener('keydown', (e) => {
      const node = e.target.closest('[role=treeitem]');
      if (!node) return;
      const list = visible();
      const i = list.indexOf(node);
      const kids = node.classList.contains('has-kids');
      const open = node.getAttribute('aria-expanded') === 'true';
      switch (e.key) {
        case 'ArrowDown':
          if (list[i + 1]) focus(list[i + 1]);
          break;
        case 'ArrowUp':
          if (list[i - 1]) focus(list[i - 1]);
          break;
        case 'Home':
          focus(list[0]);
          break;
        case 'End':
          focus(list[list.length - 1]);
          break;
        case 'ArrowRight':
          if (kids && !open) toggle(node, true);
          else if (kids && list[i + 1]) focus(list[i + 1]);
          break;
        case 'ArrowLeft':
          if (kids && open) toggle(node, false);
          else {
            const parent = node.closest('li').parentElement.closest('li')?.querySelector(':scope > .pd-node');
            if (parent) focus(parent);
          }
          break;
        case 'Enter':
        case ' ':
          if (node.matches('.pd-folder')) toggle(node);
          else if (e.key === ' ') node.click();
          else return;
          break;
        default:
          return;
      }
      e.preventDefault();
    });
  }

  // ---------------------------------------------------------------- the rendering tree's context menu (sprint 77)
  // Right-click (or Shift+F10 / the menu key) on a region, item or button: create in or below it, duplicate,
  // copy to another page, expand or collapse everything below, delete. Every entry is a link or a form post
  // the server also answers without JavaScript.
  function setupTreeMenu(tree) {
    const pid = tree.dataset.pageId;
    const base = `/builder/pages/${pid}`;
    const token = document.querySelector('input[name="__csrf"]')?.value ?? '';
    let menu = null;
    let opener = null;
    const close = (refocus = true) => {
      menu?.remove();
      menu = null;
      if (refocus) opener?.focus();
    };
    const submit = (action, fields, confirmText) => {
      if (confirmText && !window.confirm(confirmText)) return;
      const f = document.createElement('form');
      f.method = 'post';
      f.action = action;
      for (const [k, v] of Object.entries({ __csrf: token, ...fields })) {
        const i = document.createElement('input');
        i.type = 'hidden';
        i.name = k;
        i.value = v;
        f.appendChild(i);
      }
      document.body.appendChild(f);
      f.submit();
    };
    const setAll = (node, open) => {
      const li = node.closest('li');
      for (const sub of [li, ...li.querySelectorAll('li')]) {
        const n = sub.querySelector(':scope > .pd-node.has-kids');
        if (!n) continue;
        sub.toggleAttribute('data-collapsed', !open);
        n.setAttribute('aria-expanded', String(open));
      }
    };
    const entries = (node) => {
      const kind = node.dataset.kind;
      const id = node.dataset.id;
      const label = node.querySelector('.pd-label')?.textContent ?? '';
      const go = (q) => () => window.location.assign(`${base}?${q}`);
      const copyDialog = () => {
        const d = document.getElementById('pd-copy-dialog');
        if (!d) return;
        d.querySelector('input[name="kind"]').value = kind;
        d.querySelector('input[name="id"]').value = id;
        d.querySelector('[data-copy-what]').textContent = `${kind[0].toUpperCase()}${kind.slice(1)}: ${label}`;
        d.showModal();
      };
      const list = [];
      if (kind === 'region') {
        list.push(['Create page item', go(`new=item&region=${id}`)], ['Create button', go(`new=button&region=${id}`)],
          ['Create dynamic action', go('new=dynamic_action')],
          ['Create region below', () => submit(`${base}/layout/create`, { kind: 'region', type: 'static', position: node.dataset.position ?? '', parent: node.dataset.parent ?? '', before: node.dataset.next ?? '' })]);
        // (172, APEX: Create Sub Region) a region at page level can hold regions (one level)
        if (node.hasAttribute('data-container')) list.push(['Create sub region', () => submit(`${base}/layout/create`, { kind: 'region', type: 'static', parent: id })]);
        list.push(null);
      }
      list.push(['Duplicate', () => submit(`${base}/layout/duplicate`, { kind, id })], ['Copy to other page…', copyDialog]);
      if (kind !== 'region') list.push(['Create dynamic action', go('new=dynamic_action')]);
      if (node.classList.contains('has-kids')) list.push(null, ['Expand all below', () => setAll(node, true)], ['Collapse all below', () => setAll(node, false)]);
      // (sprint 90; APEX: Comment Out) leave a component out of the page without deleting it (build option COMMENTED_OUT)
      if (['region', 'item', 'button', 'dynamic_action', 'validation', 'process', 'computation', 'branch'].includes(kind))
        list.push(null, node.hasAttribute('data-commented')
          ? ['Uncomment', () => submit(`${base}/layout/comment`, { kind, id, on: 'false' })]
          : ['Comment out', () => submit(`${base}/layout/comment`, { kind, id, on: 'true' })]);
      list.push(null, ['Delete', () => submit(`${base}/c/${kind}/${id}/delete`, {}, `Delete ${kind} ${label}?`), 'danger']);
      return list;
    };
    const open = (node, x, y) => {
      close(false);
      opener = node;
      menu = document.createElement('div');
      menu.className = 'pd-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('aria-label', `Actions: ${node.querySelector('.pd-label')?.textContent ?? ''}`);
      for (const e of entries(node)) {
        if (!e) {
          const sep = document.createElement('div');
          sep.setAttribute('role', 'separator');
          menu.appendChild(sep);
          continue;
        }
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        b.tabIndex = -1;
        b.textContent = e[0];
        if (e[2]) b.classList.add(`is-${e[2]}`);
        b.addEventListener('click', () => {
          close(e[0] !== 'Copy to other page…');
          e[1]();
        });
        menu.appendChild(b);
      }
      document.body.appendChild(menu);
      const r = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 4))}px`;
      menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`;
      menu.querySelector('[role=menuitem]')?.focus();
      menu.addEventListener('keydown', (e) => {
        const items = [...menu.querySelectorAll('[role=menuitem]')];
        const i = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') items[(i + 1) % items.length].focus();
        else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length].focus();
        else if (e.key === 'Home') items[0].focus();
        else if (e.key === 'End') items[items.length - 1].focus();
        else if (e.key === 'Escape' || e.key === 'Tab') close();
        else return;
        e.preventDefault();
      });
    };
    tree.addEventListener('contextmenu', (e) => {
      const node = e.target.closest('.pd-node[data-kind][data-id]');
      if (!node || !['region', 'item', 'button'].includes(node.dataset.kind)) return;
      e.preventDefault();
      const r = node.getBoundingClientRect();
      // the keyboard's menu key has no pointer position
      open(node, e.clientX || r.left + 24, e.clientY || r.bottom);
    });
    document.addEventListener('pointerdown', (e) => {
      if (menu && !menu.contains(e.target)) close(false);
    });
    window.addEventListener('blur', () => close(false));
    const dialog = document.getElementById('pd-copy-dialog');
    dialog?.querySelector('[data-dialog-close]')?.addEventListener('click', () => {
      dialog.close();
      opener?.focus();
    });
  }

  // ---------------------------------------------------------------- (sprint 205, AX-1) several columns of a region
  // Ctrl+click (or Ctrl+Space) on a column of the tree adds it to the selected columns of its region or takes it out,
  // Shift+click (Shift+Space) adds the columns between the last one selected and it. The page is the same link with
  // several col= (without JavaScript: Select several columns in the property editor).
  function setupColumnSelect(tree) {
    if (tree.querySelector('.pd-node[data-col]')) tree.setAttribute('aria-multiselectable', 'true');
    const pick = (node, range) => {
      const rid = node.dataset.id;
      const all = [...tree.querySelectorAll(`.pd-node[data-col][data-id="${rid}"]`)];
      const now = all.filter((n) => n.hasAttribute('aria-current'));
      let chosen;
      if (range && now.length) {
        const a = all.indexOf(now[now.length - 1]);
        const b = all.indexOf(node);
        chosen = new Set([...now, ...all.slice(Math.min(a, b), Math.max(a, b) + 1)]);
      } else {
        chosen = new Set(now);
        if (chosen.has(node)) chosen.delete(node);
        else chosen.add(node);
      }
      if (!chosen.size) return;
      const q = new URLSearchParams();
      q.set('c', `column-${rid}`);
      for (const n of all) if (chosen.has(n)) q.append('col', n.dataset.col);
      window.location.assign(`${window.location.pathname}?${q}`);
    };
    tree.addEventListener('click', (e) => {
      const node = e.target.closest('.pd-node[data-col]');
      if (!node || !(e.ctrlKey || e.metaKey || e.shiftKey)) return;
      e.preventDefault();
      pick(node, e.shiftKey && !(e.ctrlKey || e.metaKey));
    });
    tree.addEventListener('keydown', (e) => {
      const node = e.target.closest('.pd-node[data-col]');
      if (!node || e.key !== ' ' || !(e.ctrlKey || e.metaKey || e.shiftKey)) return;
      e.preventDefault();
      e.stopPropagation();
      pick(node, e.shiftKey);
    }, true);
  }

  // ---------------------------------------------------------------- property editor
  function setupProperties() {
    const pe = document.querySelector('.pe');
    const head = document.querySelector('.pe-head');
    if (!pe) return;
    const groups = [...pe.querySelectorAll('fieldset.prop-group')];
    for (const fs of groups) {
      const legend = fs.querySelector(':scope > legend');
      if (!legend) continue;
      const name = legend.textContent.trim();
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pe-toggle';
      b.textContent = name;
      legend.textContent = '';
      legend.appendChild(b);
      const set = (open, remember) => {
        fs.classList.toggle('is-collapsed', !open);
        b.setAttribute('aria-expanded', String(open));
        if (remember) store.set(`group.${name}`, open ? null : 'closed');
      };
      set(store.get(`group.${name}`) !== 'closed', false);
      b.addEventListener('click', () => set(fs.classList.contains('is-collapsed'), true));
    }
    const row = document.querySelector('.pe-filter-row');
    const input = document.getElementById('pe-filter');
    if (row && input && pe.querySelector('.field')) {
      row.hidden = false;
      const none = document.createElement('p');
      none.className = 'pe-empty-filter';
      none.hidden = true;
      none.textContent = 'No property matches the filter.';
      pe.prepend(none);
      input.addEventListener('input', () => {
        const q = input.value.trim().toLowerCase();
        let hits = 0;
        for (const f of pe.querySelectorAll('.field')) {
          const label = f.querySelector('.label, label')?.textContent.toLowerCase() ?? '';
          const name = [...f.querySelectorAll('[name]')].map((x) => x.name.toLowerCase()).join(' ');
          const hit = !q || label.includes(q) || name.includes(q);
          f.hidden = !hit;
          f.classList.toggle('pe-hit', Boolean(q) && hit);
          if (hit) hits++;
        }
        for (const fs of groups) {
          const any = [...fs.querySelectorAll('.field')].some((f) => !f.hidden);
          fs.hidden = Boolean(q) && !any;
          // while filtering every matching group is open
          if (q) fs.classList.toggle('is-collapsed', false);
          else fs.classList.toggle('is-collapsed', fs.querySelector('.pe-toggle')?.getAttribute('aria-expanded') === 'false');
        }
        none.hidden = !q || hits > 0;
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && input.value) {
          input.value = '';
          input.dispatchEvent(new Event('input'));
        }
      });
    }
    // (sprint 77, APEX: Show Common / Show All, Go to Group) next to the filter
    if (row && groups.length) {
      const bar = document.createElement('div');
      bar.className = 'pe-view';
      if (pe.querySelector('[data-more]')) {
        const seg = document.createElement('div');
        seg.className = 'segmented pe-common';
        seg.setAttribute('role', 'group');
        seg.setAttribute('aria-label', 'Properties shown');
        const showCommon = (on, remember) => {
          pe.classList.toggle('pe-show-common', on);
          for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-pressed', String((b.value === 'common') === on));
          for (const fs of groups) fs.classList.toggle('pe-group-more', on && !fs.querySelector('.field:not([data-more] .field), .options-field:not([data-more] .options-field)'));
          if (remember) store.set('pe.common', on ? '1' : null);
        };
        for (const [v, label] of [['common', 'Common'], ['all', 'All']]) {
          const b = document.createElement('button');
          b.type = 'button';
          b.value = v;
          b.textContent = label;
          b.addEventListener('click', () => showCommon(v === 'common', true));
          seg.appendChild(b);
        }
        bar.appendChild(seg);
        showCommon(store.get('pe.common') === '1', false);
      }
      const named = groups.filter((fs) => fs.querySelector(':scope > legend'));
      if (named.length > 1) {
        const sel = document.createElement('select');
        sel.className = 'pe-goto';
        sel.setAttribute('aria-label', 'Go to group');
        sel.innerHTML = '<option value="">Go to group</option>';
        named.forEach((fs, i) => {
          const o = document.createElement('option');
          o.value = String(i);
          o.textContent = fs.querySelector(':scope > legend').textContent.trim();
          sel.appendChild(o);
        });
        sel.addEventListener('change', () => {
          const fs = named[Number(sel.value)];
          sel.value = '';
          if (!fs) return;
          // a group on another tab (a region's Attributes): open that tab first (tabify names its tab <panel id>-tab)
          const panel = fs.closest('[data-tab]');
          if (panel?.hidden) document.getElementById(`${panel.id}-tab`)?.click();
          const t = fs.querySelector('.pe-toggle');
          if (t?.getAttribute('aria-expanded') === 'false') t.click();
          fs.scrollIntoView({ block: 'start', behavior: 'smooth' });
          t?.focus({ preventScroll: true });
        });
        bar.appendChild(sel);
      }
      if (bar.children.length) row.after(bar);
    }
    // (sprint 77, APEX: the Template Options dialog) the checkboxes in a dialog, opened from a button that counts them.
    // The dialog is the body's (not inside the form or the property editor's wrappers, which Common hides); the
    // checkboxes belong to their form through the form attribute, so they are saved with it.
    let optionDialogs = 0;
    for (const fs of pe.querySelectorAll('fieldset.options-field')) {
      const form = fs.closest('form');
      if (!form) continue;
      if (!form.id) form.id = `pe-form-${++optionDialogs}`;
      const boxes = [...fs.querySelectorAll('input[type=checkbox]')];
      for (const x of boxes) x.setAttribute('form', form.id);
      const legend = fs.querySelector('legend')?.textContent.trim() ?? 'Options';
      const holder = document.createElement('div');
      holder.className = 'field pe-options-open';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-sm';
      const count = () => {
        const n = boxes.filter((x) => x.checked).length;
        b.textContent = `${legend}${n ? ` (${n})` : ''}…`;
      };
      const d = document.createElement('dialog');
      d.className = 'pd-dialog';
      d.setAttribute('aria-label', legend);
      fs.replaceWith(holder);
      holder.appendChild(b);
      d.appendChild(fs);
      const ok = document.createElement('div');
      ok.className = 'pd-dialog-buttons';
      ok.innerHTML = '<button type="button" class="btn btn-primary">OK</button>';
      d.appendChild(ok);
      document.body.appendChild(d);
      // the count follows every change (Escape closes the dialog without OK); a change is an unsaved change
      for (const x of boxes)
        x.addEventListener('change', () => {
          count();
          document.querySelector(`.tb-save[form="${form.id}"]`)?.classList.add('is-dirty');
        });
      ok.querySelector('button').addEventListener('click', () => d.close());
      d.addEventListener('close', () => b.focus());
      b.addEventListener('click', () => d.showModal());
      count();
    }
    if (head) {
      const h = () => pe.style.setProperty('--pe-head-h', `${head.offsetHeight}px`);
      h();
      window.addEventListener('resize', h);
    }
    // the toolbar's Save shows unsaved changes
    const save = document.querySelector('.tb-save');
    const form = save && document.getElementById(save.getAttribute('form'));
    if (form) {
      // (sprint 202) the Attributes tab's and Show as JSON's fields belong to the form through form=, outside its element
      const dirty = (e) => { if (e.target?.form === form) save.classList.add('is-dirty'); };
      document.addEventListener('input', dirty);
      document.addEventListener('change', dirty);
      // (UX-2) Ctrl+S saves; leaving with unsaved changes asks first (saving doesn't)
      let submitting = false;
      form.addEventListener('submit', () => (submitting = true));
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's' && !e.target.closest?.('.ws, dialog')) {
          e.preventDefault();
          form.requestSubmit();
        }
      });
      window.addEventListener('beforeunload', (e) => {
        if (!submitting && save.classList.contains('is-dirty')) {
          e.preventDefault();
          e.returnValue = '';
        }
      });
    }
    // (UX-2) on a short window the gallery is only its tabs: choosing a tab opens it, choosing the open one folds it
    const gallery = document.querySelector('.pd-gallery');
    if (gallery) {
      const short = window.matchMedia('(max-height: 800px)');
      const apply = () => gallery.classList.toggle('is-folded', short.matches && store.get('gallery') !== 'open');
      apply();
      short.addEventListener('change', apply);
      gallery.addEventListener('click', (e) => {
        const t = e.target.closest('[role=tab]');
        if (!t || !short.matches) return;
        const folded = gallery.classList.contains('is-folded');
        const wasActive = t.getAttribute('aria-selected') === 'true';
        const open = folded || !wasActive;
        store.set('gallery', open ? 'open' : null);
        gallery.classList.toggle('is-folded', !open);
      }, true); // before the tabs switch, so the tab that was open is known
    }
  }

  // ---------------------------------------------------------------- layout canvas
  function setupCanvas() {
    const canvas = document.getElementById('pd-layout');
    if (!canvas) return;
    const pid = canvas.dataset.pageId;
    const token = document.querySelector('input[name="__csrf"]')?.value ?? '';
    const zoomEl = canvas;

    // zoom and maximize
    let zoom = Number(store.get('zoom')) || 1;
    const setZoom = (z) => {
      zoom = Math.min(1.5, Math.max(0.6, Math.round(z * 10) / 10));
      zoomEl.style.setProperty('--zoom', String(zoom));
      store.set('zoom', zoom === 1 ? null : String(zoom));
    };
    setZoom(zoom);
    for (const b of document.querySelectorAll('[data-zoom]')) {
      b.hidden = false;
      b.addEventListener('click', () => setZoom(zoom + Number(b.dataset.zoom) * 0.1));
    }
    // (sprint 207, AX-4) the bar's ? opens the Help tab (without script it is a link to the Help section)
    for (const a of document.querySelectorAll('[data-show-tab]')) {
      a.addEventListener('click', (e) => {
        const t = document.getElementById(`${a.dataset.showTab}-tab`);
        if (!t) return;
        e.preventDefault();
        t.click();
        t.focus();
      });
    }
    const max = document.querySelector('[data-maximize]');
    if (max) {
      max.hidden = false;
      const setMax = (on) => {
        document.body.classList.toggle('pd-max', on);
        max.setAttribute('aria-pressed', String(on));
        store.set('max', on ? '1' : null);
      };
      setMax(store.get('max') === '1');
      max.addEventListener('click', () => setMax(!document.body.classList.contains('pd-max')));
    }
    // (sprint 210, AX-5) Utilities → Layout: three panes or two (the tree and the layout share the left column, as
    // tabs), remembered in this browser; from 1024 pixels wide (phones have one pane at a time anyway)
    const panesSwitch = document.querySelector('.pd-panes-switch');
    const pd = document.querySelector('.pd');
    if (panesSwitch && pd) {
      panesSwitch.hidden = false;
      const bar = document.createElement('div');
      bar.className = 'pd-twobar';
      bar.setAttribute('role', 'tablist');
      bar.setAttribute('aria-label', panesSwitch.getAttribute('aria-label') || '');
      const twoTabs = ['pd-p-tree', 'pd-p-layout'].map((id) => {
        const t = document.createElement('button');
        t.type = 'button';
        t.setAttribute('role', 'tab');
        t.setAttribute('aria-controls', id);
        t.dataset.twoTab = id === 'pd-p-tree' ? 'tree' : 'layout';
        t.textContent = document.querySelector(`#${id} > .pd-pane-title`)?.textContent.trim() ?? id;
        bar.appendChild(t);
        return t;
      });
      // (only while two panes are on: the phone's pane tabs are the other [role=tab]s of .pd)
      const show = (which, remember) => {
        document.body.classList.toggle('pd-two-layout', which === 'layout');
        for (const t of twoTabs) {
          const on = t.dataset.twoTab === which;
          t.setAttribute('aria-selected', String(on));
          t.tabIndex = on ? 0 : -1;
        }
        if (remember) store.set('two.shown', which === 'layout' ? 'layout' : null);
      };
      bar.addEventListener('click', (e) => {
        const t = e.target.closest('[role=tab]');
        if (t) show(t.dataset.twoTab, true);
      });
      bar.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const next = document.body.classList.contains('pd-two-layout') ? 'tree' : 'layout';
        show(next, true);
        twoTabs.find((t) => t.dataset.twoTab === next)?.focus();
      });
      const phone = window.matchMedia('(max-width: 1023px)');
      const placeBar = () => {
        if (document.body.classList.contains('pd-two') && !phone.matches) pd.prepend(bar);
        else bar.remove();
      };
      phone.addEventListener?.('change', placeBar);
      const setPanes = (n) => {
        document.body.classList.toggle('pd-two', n === 2);
        placeBar();
        for (const b of panesSwitch.querySelectorAll('[data-panes]')) b.setAttribute('aria-pressed', String(Number(b.dataset.panes) === n));
        store.set('panes', n === 2 ? '2' : null);
      };
      show(store.get('two.shown') === 'layout' ? 'layout' : 'tree', false);
      setPanes(store.get('panes') === '2' ? 2 : 3);
      for (const b of panesSwitch.querySelectorAll('[data-panes]'))
        b.addEventListener('click', () => {
          setPanes(Number(b.dataset.panes));
          b.closest('details')?.removeAttribute('open');
        });
    }

    const toast = (message) => {
      document.querySelector('.pd-toast')?.remove();
      const t = document.createElement('div');
      t.className = 'pd-toast';
      t.setAttribute('role', 'alert');
      t.textContent = message;
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 6000);
    };
    // every change is the same form post the Arrange buttons make; the answer says where to go
    let busy = false;
    async function post(op, data) {
      if (busy) return;
      busy = true;
      canvas.classList.add('pd-busy');
      try {
        const res = await fetch(`/builder/pages/${pid}/layout/${op}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ __csrf: token, ...data }),
        });
        const out = await res.json().catch(() => ({ ok: false, error: `The change was refused (${res.status}).` }));
        if (!out.ok) throw new Error(out.error || 'The change was refused.');
        window.location.assign(out.location);
      } catch (e) {
        toast(e.message);
        canvas.classList.remove('pd-busy');
        busy = false;
      }
    }

    // ------------------------------------------------ drag and drop
    let drag = null; // { kind, id } or { kind, type, isNew }
    const clear = () => {
      for (const el of canvas.querySelectorAll('.pd-drop-on, .pd-drop-before, .pd-drop-end')) el.classList.remove('pd-drop-on', 'pd-drop-before', 'pd-drop-end');
    };
    document.addEventListener('dragstart', (e) => {
      const src = e.target.closest?.('[data-kind][draggable], [data-new][draggable]');
      if (!src) return;
      drag = src.dataset.new ? { kind: src.dataset.new, type: src.dataset.type, isNew: true } : { kind: src.dataset.kind, id: src.dataset.id };
      e.dataTransfer.effectAllowed = drag.isNew ? 'copy' : 'move';
      e.dataTransfer.setData('text/plain', drag.isNew ? `new ${drag.kind} ${drag.type}` : `${drag.kind} ${drag.id}`);
      (drag.kind === 'region' && !drag.isNew ? src.closest('.pd-region') : src).classList.add('is-dragging');
      // (sprint 77) empty display positions and button positions show while something can drop there
      canvas.classList.add(`pd-dragging-${drag.kind}`);
      // (sprint 207, AX-4) a region that holds sub regions stays at page level: no Sub regions slot takes it
      drag.holds = drag.kind === 'region' && !drag.isNew && !!src.closest('.pd-region')?.hasAttribute('data-holds');
      if (drag.holds) canvas.classList.add('pd-dragging-holder');
    });
    document.addEventListener('dragend', () => {
      for (const el of document.querySelectorAll('.is-dragging')) el.classList.remove('is-dragging');
      canvas.classList.remove('pd-dragging-region', 'pd-dragging-item', 'pd-dragging-button', 'pd-dragging-holder');
      clear();
      drag = null;
    });
    // where a drop would go: { zone, before (element or null) }
    const target = (e) => {
      if (!drag || !(e.target instanceof Element)) return null;
      if (drag.kind === 'region') {
        const grid = e.target.closest('.pd-grid');
        if (!grid || !canvas.contains(grid)) return null;
        // (sprint 207) not into its own Sub regions slot, nor (holding sub regions) into any
        if (grid.dataset.parent && (drag.holds || grid.closest('.pd-region.is-dragging'))) return null;
        // (172) a sub region grid lies inside its container: only the regions of the grid itself are places
        const over = e.target.closest('.pd-region');
        if (over && over.parentElement === grid) {
          const r = over.getBoundingClientRect();
          // the right half of a region drops after it
          const after = e.clientX > r.left + r.width / 2;
          const next = after ? over.nextElementSibling : over;
          return { zone: grid, before: next && next.matches('.pd-region') ? next : null };
        }
        return { zone: grid, before: null };
      }
      const slot = e.target.closest(`.pd-slot[data-drop="${drag.kind}"]`);
      if (!slot) return null;
      const chip = e.target.closest('.pd-chip');
      if (chip) {
        const r = chip.getBoundingClientRect();
        const after = drag.kind === 'button' ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
        const next = after ? chip.nextElementSibling : chip;
        return { zone: slot, before: next && next.matches('.pd-chip') ? next : null };
      }
      return { zone: slot, before: null };
    };
    document.addEventListener('dragover', (e) => {
      const t = target(e);
      if (!t) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = drag.isNew ? 'copy' : 'move';
      clear();
      t.zone.classList.add('pd-drop-on');
      if (t.before) t.before.classList.add('pd-drop-before');
      else t.zone.classList.add('pd-drop-end');
    });
    document.addEventListener('drop', (e) => {
      const t = target(e);
      if (!t) return;
      e.preventDefault();
      const d = drag;
      clear();
      const before = t.before ? t.before.dataset.id : '';
      const region = d.kind === 'region' ? '' : t.zone.dataset.region;
      // a region's display position, a button's position in its region
      // (172) and a region's parent region ('' = the page)
      const place = d.kind === 'region' ? { position: t.zone.dataset.position ?? '', parent: t.zone.dataset.parent ?? '' } : d.kind === 'button' ? { slot: t.zone.dataset.slot ?? '' } : {};
      if (d.isNew) post('create', { kind: d.kind, type: d.type, region, before, ...place });
      else if (before !== d.id || t.zone !== canvas.querySelector(`[data-kind="${d.kind}"][data-id="${d.id}"]`)?.closest('.pd-grid, .pd-slot')) post('move', { kind: d.kind, id: d.id, region, before, ...place });
    });

    // ------------------------------------------------ resizing a region (drag its right edge)
    canvas.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('.pd-resize');
      if (!handle || e.button !== 0) return;
      e.preventDefault();
      const block = handle.closest('.pd-region');
      const grid = block.closest('.pd-grid');
      const col = (grid.getBoundingClientRect().width + 8) / 12;
      const left = block.getBoundingClientRect().left;
      const start = Number(block.dataset.span);
      let span = start;
      block.classList.add('is-resizing');
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const n = Math.min(12, Math.max(1, Math.round((ev.clientX - left + 4) / col)));
        if (n === span) return;
        block.classList.replace(`pd-span-${span}`, `pd-span-${n}`);
        span = n;
        block.querySelector('.pd-region-meta').textContent = `${n}/12`;
      };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        block.classList.remove('is-resizing');
        if (span !== start) post('span', { id: block.dataset.id, columns: String(span) });
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });

    // ------------------------------------------------ keyboard: Alt+↑/↓ moves, Alt+Shift+←/→ resizes
    canvas.addEventListener('keydown', (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const el = e.target.closest('.pd-chip, .pd-region-link');
      if (!el) return;
      const block = el.closest('.pd-region');
      const kind = el.matches('.pd-chip') ? el.dataset.kind : 'region';
      const id = el.matches('.pd-chip') ? el.dataset.id : block.dataset.id;
      if (!e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        post('move', { kind, id, dir: e.key === 'ArrowUp' ? 'up' : 'down' });
      } else if (e.shiftKey && kind === 'region' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        const n = Number(block.dataset.span) + (e.key === 'ArrowRight' ? 1 : -1);
        if (n >= 1 && n <= 12) post('span', { id, columns: String(n) });
      }
    });
    // after a reload the moved component keeps the focus
    const selected = canvas.querySelector('.pd-chip[aria-current], .pd-region-link[aria-current]');
    if (selected && store.get('kbd') === '1') selected.focus({ preventScroll: false });
    store.set('kbd', null);
    canvas.addEventListener('keydown', (e) => {
      if (e.altKey && e.key.startsWith('Arrow')) store.set('kbd', '1');
    }, true);
  }

  // ---------------------------------------------------------------- small things
  // a select that navigates (the toolbar's page switcher)
  document.addEventListener('change', (e) => {
    if (e.target.matches?.('select[data-autosubmit], input[type=checkbox][data-autosubmit]')) e.target.form?.submit();
  });

  // a search box that filters a list as you type (the App Builder's applications);
  // without script the form searches on the server
  document.addEventListener('input', (e) => {
    const box = e.target;
    if (!box.matches?.('input[data-filter-list]')) return;
    const words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = [...document.querySelectorAll(box.dataset.filterList)];
    let shown = 0;
    for (const row of rows) {
      const text = row.textContent.toLowerCase();
      row.hidden = !words.every((w) => text.includes(w));
      if (!row.hidden) shown++;
    }
    const count = document.querySelector('.ab-count');
    if (count) count.textContent = shown === rows.length ? `${rows.length} application${rows.length === 1 ? '' : 's'}` : `${shown} of ${rows.length}`;
  });

  // icon picker (forms.ts iconPicker): the filter box narrows the grid; the summary shows the choice
  document.addEventListener('input', (e) => {
    const box = e.target;
    if (!box.matches?.('input[data-icon-filter]')) return;
    const q = box.value.trim().toLowerCase();
    const picker = box.closest('.icon-picker');
    for (const c of picker.querySelectorAll('.icon-grid .icon-choice')) c.hidden = !!q && !c.textContent.toLowerCase().includes(q);
    // (0.31) and the Lucide icons by name and search words, as more choices of the same radio group
    clearTimeout(box.pgkilnTimer);
    box.pgkilnTimer = setTimeout(() => moreIcons(box, picker, q), 250);
  });
  async function moreIcons(box, picker, q) {
    const more = picker.querySelector('[data-icon-more]');
    const name = picker.querySelector('.icon-grid input[type=radio]')?.name;
    if (!more || !name || !box.dataset.iconSearch) return;
    if (q.length < 2) {
      more.replaceChildren();
      more.hidden = true;
      return;
    }
    let found = { icons: [], version: '' };
    try {
      const res = await fetch(`${box.dataset.iconSearch}?q=${encodeURIComponent(q)}`, { credentials: 'same-origin', headers: { accept: 'application/json' } });
      if (res.ok) found = await res.json();
    } catch {}
    if (box.value.trim().toLowerCase() !== q) return;
    const NS = 'http://www.w3.org/2000/svg';
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'icon-grid';
    const legend = document.createElement('legend');
    legend.className = 'icon-more-legend';
    legend.textContent = found.icons.length ? `More icons (${found.icons.length})` : 'No more icons';
    fieldset.append(legend);
    for (const n of found.icons) {
      const label = document.createElement('label');
      label.className = 'icon-choice';
      label.title = n;
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = name;
      radio.value = n;
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'icon');
      svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS(NS, 'use');
      use.setAttribute('href', `/static/icon/${n}.svg?v=${encodeURIComponent(found.version)}#i`);
      svg.append(use);
      const text = document.createElement('span');
      text.className = 'icon-name';
      text.textContent = n;
      label.append(radio, svg, text);
      fieldset.append(label);
    }
    more.replaceChildren(fieldset);
    more.hidden = false;
  }
  document.addEventListener('change', (e) => {
    const radio = e.target;
    const picker = radio.closest?.('.icon-picker');
    if (!picker || radio.type !== 'radio') return;
    const summary = picker.querySelector('summary');
    const choice = radio.closest('.icon-choice');
    const svg = choice.querySelector('svg');
    summary.replaceChildren();
    if (svg) summary.append(svg.cloneNode(true));
    const label = document.createElement('span');
    label.textContent = radio.value || '- none -';
    if (!radio.value) label.className = 'muted';
    summary.append(label);
    // a choice from the grid replaces what was typed under "any icon"
    const custom = picker.querySelector('[data-icon-custom]');
    if (custom) custom.value = '';
  });

  // Theme Roller: the style form's values on the preview (CSS variables through the CSSOM, which the CSP allows)
  function setupThemePreview() {
    const preview = document.querySelector('[data-tr-preview]');
    const form = document.querySelector('form[data-tr-form]');
    if (!preview || !form) return;
    let lists = {};
    try {
      lists = JSON.parse(preview.dataset.trPreview);
    } catch {}
    const own = (name) => form.elements[`${name}_own`]?.checked;
    const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : '');
    const from = (list, key) => (key && Object.prototype.hasOwnProperty.call(list || {}, key) ? list[key] : '');
    const set = (name, value) => (value ? preview.style.setProperty(name, value) : preview.style.removeProperty(name));
    const update = () => {
      const accent = own('accent') ? hex(form.elements.accent?.value) : '';
      set('--accent', accent);
      set('--accent-soft', accent ? `color-mix(in srgb, ${accent} 14%, #ffffff)` : '');
      set('--header', own('header') ? hex(form.elements.header?.value) : '');
      set('--font', from(lists.fonts, form.elements.font?.value));
      set('--font-size', from(lists.sizes, form.elements.font_size?.value));
      set('--radius', from(lists.radii, form.elements.radius?.value));
      // (sprint 117) the navigation appearance ('' = the application's, 'default' = none) and the header strip
      const ap = form.elements.appearance?.value ?? '';
      preview.dataset.appearance = ap === 'default' ? '' : ap || preview.dataset.trAppAppearance || '';
      set('--strip', own('strip') ? hex(form.elements.strip?.value) : '');
    };
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    update();
  }

  // ---------------------------------------------------------------- query builder canvas
  // (0.31) SQL Workshop → Query Builder: the chosen tables are boxes. On wider screens they are
  // placed where they were left (data-x/y; dragged by the handle, or moved with its arrow keys,
  // kept in hidden p=table:x,y inputs for the next Apply); on phones they stay stacked. The joins
  // are lines between their columns; dragging a column's dot onto a column of another table adds
  // a join (j=a=b) and applies the form. The Joins section's selects do the same without a mouse.
  function setupQueryCanvas() {
    const canvas = document.querySelector('.qb-canvas');
    if (!canvas) return;
    const form = canvas.closest('form');
    let joins = [];
    try {
      joins = JSON.parse(canvas.dataset.joins || '[]');
    } catch {}
    const free = window.matchMedia('(min-width: 641px)').matches;
    const boxes = [...canvas.querySelectorAll('.qb-table')];
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'qb-lines');
    svg.setAttribute('aria-hidden', 'true');
    canvas.style.position = 'relative';
    canvas.prepend(svg);
    const fit = () => {
      if (!free) return;
      const h = Math.max(0, ...boxes.map((b) => b.offsetTop + b.offsetHeight));
      canvas.style.height = `${h + 16}px`;
    };
    if (free) {
      canvas.classList.add('qb-free');
      for (const b of boxes) {
        b.style.left = `${Number(b.dataset.x) || 0}px`;
        b.style.top = `${Number(b.dataset.y) || 0}px`;
      }
      for (const m of canvas.querySelectorAll('.qb-move')) m.hidden = false;
      fit();
    }
    // a column's row on the canvas (inside its list's visible part), in canvas coordinates
    const anchor = (ref) => {
      const row = [...canvas.querySelectorAll('.qb-col')].find((r) => r.dataset.ref === ref);
      if (!row) return null;
      const c = canvas.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const list = row.parentElement.getBoundingClientRect();
      const y = Math.min(Math.max(r.top + r.height / 2, list.top), list.bottom);
      return { left: r.left - c.left + canvas.scrollLeft, right: r.right - c.left + canvas.scrollLeft, y: y - c.top + canvas.scrollTop };
    };
    const curve = (a, b) => {
      // leave from the sides that face each other (both right sides when they overlap)
      let x1 = a.right;
      let x2 = b.left;
      let bend = 40;
      if (b.right < a.left) [x1, x2] = [a.left, b.right];
      else if (!(a.right < b.left)) [x1, x2, bend] = [a.right, b.right, -40];
      const d1 = x1 === a.left ? -Math.abs(bend) : Math.abs(bend);
      const d2 = bend < 0 ? Math.abs(bend) : x2 === b.left ? -Math.abs(bend) : Math.abs(bend);
      return `M ${x1} ${a.y} C ${x1 + d1} ${a.y}, ${x2 + d2} ${b.y}, ${x2} ${b.y}`;
    };
    const path = (d, cls) => {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      if (cls) p.setAttribute('class', cls);
      svg.append(p);
      return p;
    };
    const draw = () => {
      svg.replaceChildren();
      svg.setAttribute('width', String(canvas.scrollWidth));
      svg.setAttribute('height', String(canvas.scrollHeight));
      for (const j of joins) {
        const a = anchor(j.a);
        const b = anchor(j.b);
        if (a && b) path(curve(a, b), j.custom ? 'qb-custom' : '');
      }
    };
    draw();
    window.addEventListener('resize', draw);
    canvas.addEventListener('scroll', draw, true);

    // moving a table
    const keep = (box) => {
      const value = `${box.dataset.table}:${Math.round(box.offsetLeft)},${Math.round(box.offsetTop)}`;
      let input = box.querySelector('input[name="p"]');
      if (!input) {
        input = document.createElement('input');
        input.type = 'hidden';
        input.name = 'p';
        box.prepend(input);
      }
      input.value = value;
    };
    const moveTo = (box, x, y) => {
      box.style.left = `${Math.max(0, Math.round(x))}px`;
      box.style.top = `${Math.max(0, Math.round(y))}px`;
      fit();
      draw();
    };
    for (const handle of canvas.querySelectorAll('.qb-move')) {
      const box = handle.closest('.qb-table');
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        const start = { x: e.clientX, y: e.clientY, left: box.offsetLeft, top: box.offsetTop };
        box.classList.add('qb-dragging');
        const move = (ev) => moveTo(box, start.left + ev.clientX - start.x, start.top + ev.clientY - start.y);
        const up = () => {
          handle.removeEventListener('pointermove', move);
          box.classList.remove('qb-dragging');
          keep(box);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up, { once: true });
        handle.addEventListener('pointercancel', up, { once: true });
      });
      handle.addEventListener('keydown', (e) => {
        const step = e.shiftKey ? 64 : 16;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (!d) return;
        e.preventDefault();
        moveTo(box, box.offsetLeft + d[0], box.offsetTop + d[1]);
        keep(box);
      });
    }

    // drawing a join: from a column's dot to a column of another table
    for (const dot of canvas.querySelectorAll('.qb-link')) {
      dot.hidden = false;
      // the mouse gesture only; the Joins section's selects are the keyboard way
      dot.tabIndex = -1;
      dot.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        dot.setPointerCapture(e.pointerId);
        const from = anchor(dot.dataset.ref);
        const table = dot.closest('.qb-table');
        const line = path('', 'qb-custom qb-drawing');
        let target = null;
        const move = (ev) => {
          const c = canvas.getBoundingClientRect();
          const x = ev.clientX - c.left + canvas.scrollLeft;
          const y = ev.clientY - c.top + canvas.scrollTop;
          line.setAttribute('d', `M ${x < from.left ? from.left : from.right} ${from.y} L ${x} ${y}`);
          const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.qb-col');
          const next = row && row.closest('.qb-table') !== table ? row : null;
          if (next !== target) {
            target?.classList.remove('qb-target');
            target = next;
            target?.classList.add('qb-target');
          }
        };
        const up = () => {
          dot.removeEventListener('pointermove', move);
          line.remove();
          if (!target) return;
          target.classList.remove('qb-target');
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = 'j';
          input.value = `${dot.dataset.ref}=${target.dataset.ref}`;
          form.append(input);
          for (const box of boxes) if (free) keep(box);
          form.requestSubmit();
        };
        dot.addEventListener('pointermove', move);
        dot.addEventListener('pointerup', up, { once: true });
        dot.addEventListener('pointercancel', () => {
          dot.removeEventListener('pointermove', move);
          line.remove();
          target?.classList.remove('qb-target');
        }, { once: true });
      });
    }
  }

  function init() {
    setupQueryCanvas();
    setupThemePreview();
    setupTabs();
    // (UX-4) Administration: filter the utilities by their text; sections without a match hide
    const admQ = document.querySelector('[data-adm-filter]');
    if (admQ) {
      admQ.closest('.adm-filter').hidden = false;
      const page = admQ.closest('.adm');
      const none = page.querySelector('.adm-none');
      admQ.addEventListener('input', () => {
        const q = admQ.value.trim().toLowerCase();
        let any = false;
        for (const sec of page.querySelectorAll('.adm-section')) {
          let shown = 0;
          for (const li of sec.querySelectorAll('li')) {
            const hit = !q || li.textContent.toLowerCase().includes(q);
            li.hidden = !hit;
            if (hit) shown++;
          }
          sec.hidden = !shown;
          if (shown) any = true;
        }
        none.hidden = any;
      });
    }
    for (const tree of document.querySelectorAll('.pd-tree')) setupTree(tree);
    // (UX-12) a node's type text only when it fits whole: the name comes first (the icon and tooltip tell the type)
    const fitNotes = () => {
      for (const n of document.querySelectorAll('.pd-tree .pd-note')) {
        n.classList.remove('is-cut');
        if (n.scrollWidth > n.clientWidth + 1) n.classList.add('is-cut');
      }
    };
    fitNotes();
    if ('ResizeObserver' in window) {
      const pane = document.querySelector('.pd-tree')?.closest('.pd-pane');
      if (pane) new ResizeObserver(() => requestAnimationFrame(fitNotes)).observe(pane);
    }
    for (const tree of document.querySelectorAll('.pd-tree[data-tree-menu]')) setupTreeMenu(tree);
    for (const tree of document.querySelectorAll('.pd-tree[data-tree-menu]')) setupColumnSelect(tree);
    setupProperties();
    setupCanvas();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

// Mail services: Test connection and Send test mail answer in place, so the form keeps what was typed
// (the secret too). Without JavaScript the buttons post the form and the page comes back with the result.
document.addEventListener('click', async (e) => {
  const btn = e.target.closest?.('button[name="check"][formaction$="/mail/check"]');
  if (!btn || !btn.form) return;
  e.preventDefault();
  const form = btn.form;
  const out = form.querySelector('.mail-check-result');
  const data = new FormData(form);
  data.set('check', btn.value);
  const buttons = form.querySelectorAll('button[name="check"]');
  buttons.forEach((b) => (b.disabled = true));
  if (out) out.textContent = btn.value === 'send' ? 'Sending…' : 'Checking…';
  try {
    const res = await fetch(btn.formAction, { method: 'POST', body: new URLSearchParams(data), headers: { accept: 'application/json' }, credentials: 'same-origin' });
    const json = await res.json();
    const div = document.createElement('div');
    div.className = `alert ${json.ok ? 'alert-success' : 'alert-error'}`;
    div.textContent = json.text || (json.ok ? 'OK' : 'The check failed.');
    out?.replaceChildren(div);
  } catch {
    if (out) out.textContent = 'The check could not be made (the session may have ended: reload the page).';
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
});

// (sprint 59) The Page Designer's help pane (APEX: the Help tab of the property editor): the property
// that has the focus, its help, the column it is stored in and the guide section of the component type.
(() => {
  const pane = document.querySelector('[data-pe-help]');
  if (!pane) return;
  const guide = pane.closest('.pe-help')?.dataset.guide;
  let current = null;
  const show = (field) => {
    if (!field || field === current) return;
    current = field;
    const label = (field.querySelector('label.label, label.check, .label')?.textContent || field.dataset.prop).trim();
    const help = field.querySelector('.help');
    pane.replaceChildren();
    const h = document.createElement('h3');
    h.textContent = label;
    pane.append(h);
    if (help) {
      pane.append(formatHelp(help));
    } else {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = 'This property has no help of its own: see the guide.';
      pane.append(p);
    }
    const meta = document.createElement('p');
    meta.className = 'small muted';
    const code = document.createElement('code');
    code.textContent = field.dataset.prop;
    meta.append('Stored as ', code, ' (in exports and application files).');
    pane.append(meta);
    if (guide) {
      const a = document.createElement('a');
      a.href = guide;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = 'This component in the guide ▸';
      pane.append(a);
    }
  };
  document.addEventListener('focusin', (e) => show(e.target.closest?.('.pe [data-prop]')));
  document.addEventListener('pointerover', (e) => {
    // pointing at a property shows its help too, unless another one has the focus
    if (document.activeElement?.closest?.('.pe [data-prop]')) return;
    show(e.target.closest?.('.pe [data-prop]'));
  });
})();

// A property's help, readable: a leading JSON example pretty printed, a "a: … · b: …" catalogue as a list.
// The help is the server's own (escaped) markup: copied node by node, and only plain text is restructured.
function formatHelp(help) {
  const box = document.createElement('div');
  box.className = 'help-fmt';
  const para = (nodes) => { const p = document.createElement('p'); p.append(...nodes); box.append(p); };
  if ([...help.childNodes].some((n) => n.nodeType !== Node.TEXT_NODE)) {
    para([...help.childNodes].map((n) => n.cloneNode(true)));
    return box;
  }
  let text = help.textContent.trim();
  if (/^[[{]/.test(text)) {
    const close = text[0] === '[' ? ']' : '}';
    for (let i = text.indexOf(close); i > 0; i = text.indexOf(close, i + 1)) {
      let value;
      try { value = JSON.parse(text.slice(0, i + 1)); } catch { continue; }
      const pre = document.createElement('pre');
      pre.textContent = JSON.stringify(value, null, 2);
      box.append(pre);
      text = text.slice(i + 1).replace(/^\s*[—–-]\s*/, '');
      break;
    }
  }
  const parts = text.split(' · ');
  if (parts.length < 3) {
    if (text) para([text]);
    return box;
  }
  // the sentence after the last entry is a note, not an entry
  const last = parts.pop();
  const stop = last.indexOf('. ');
  parts.push(stop > 0 ? last.slice(0, stop) : last);
  const ul = document.createElement('ul');
  for (const part of parts) {
    const li = document.createElement('li');
    const m = /^([^:]{1,60}): (.+)$/s.exec(part) ?? (/^[\w*!]+( \/ [\w*!]+)*$/.test(part) ? [part, part, ''] : null);
    if (m) {
      const b = document.createElement('b');
      b.textContent = m[1];
      li.append(b, m[2] ? `: ${m[2]}` : '');
    } else li.textContent = part;
    ul.append(li);
  }
  box.append(ul);
  if (stop > 0) para([last.slice(stop + 2)]);
  return box;
}

// The property editor: a ? next to a property's label shows its help as a tooltip (hover, focus or click);
// and a label click on a list opens it, a second click closes it again.
(() => {
  const pe = document.querySelector('.pe');
  if (!pe) return;
  const tip = document.createElement('div');
  tip.className = 'pe-tip';
  tip.id = 'pe-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);
  let owner = null;
  let pinned = false;
  const hide = () => {
    owner?.setAttribute('aria-expanded', 'false');
    owner = null;
    pinned = false;
    tip.hidden = true;
  };
  const show = (b) => {
    if (owner === b) return;
    hide();
    owner = b;
    b.setAttribute('aria-expanded', 'true');
    tip.replaceChildren(formatHelp(b.closest('.field').querySelector(':scope > .help')));
    tip.hidden = false;
    const r = b.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    tip.style.left = `${Math.max(8, Math.min(r.left - 12, innerWidth - w - 8))}px`;
    tip.style.top = `${r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - 6 - h) : r.bottom + 6}px`;
  };
  for (const help of pe.querySelectorAll('.field > .help')) {
    const field = help.parentElement;
    const label = field.querySelector(':scope > .label:not([aria-hidden]), :scope > label.check, :scope > legend.label');
    if (!label) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pe-info';
    b.setAttribute('aria-label', `Help: ${label.textContent.trim()}`);
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-controls', 'pe-tip');
    label.append(b);
  }
  pe.addEventListener('pointerover', (e) => { const b = e.target.closest('.pe-info'); if (b && !pinned) show(b); });
  pe.addEventListener('pointerout', (e) => {
    const b = e.target.closest('.pe-info');
    if (b && b === owner && !pinned && !b.contains(e.relatedTarget)) hide();
  });
  pe.addEventListener('focusin', (e) => { const b = e.target.closest('.pe-info'); if (b && !pinned) show(b); });
  pe.addEventListener('focusout', (e) => { if (e.target === owner && !pinned) hide(); });
  pe.addEventListener('click', (e) => {
    const b = e.target.closest('.pe-info');
    if (!b) return;
    e.preventDefault();
    if (pinned && owner === b) { hide(); return; }
    show(b);
    pinned = true;
  });
  document.addEventListener('pointerdown', (e) => { if (pinned && !tip.contains(e.target) && !e.target.closest('.pe-info')) hide(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && owner) hide(); });
  document.addEventListener('scroll', (e) => { if (owner && e.target !== tip) hide(); }, true);

  // A list's open picker is not visible to script: remember the list a label (or the list itself) opened, so a
  // second label click closes it instead of opening it again (Chromium opens a list's picker on its label's click).
  let open = null;
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest?.('label')?.control === open && open) return;
    const sel = e.target.closest?.('select');
    open = sel && sel !== open ? sel : null;
  }, true);
  pe.addEventListener('click', (e) => {
    const sel = e.target.closest('label')?.control;
    if (!(sel instanceof HTMLSelectElement) || e.target.closest('.pe-info')) return;
    if (open === sel) { e.preventDefault(); open = null; } else open = sel;
  });
  const done = (e) => { if (e.target === open) open = null; };
  pe.addEventListener('change', done);
  pe.addEventListener('focusout', done);
  pe.addEventListener('keydown', (e) => { if (['Escape', 'Enter', 'Tab'].includes(e.key)) done(e); });
})();

// (sprint 73) a proposed value is selected on the first focus, so typing replaces it (data-select-once)
document.querySelectorAll('input[data-select-once]').forEach((el) => {
  el.addEventListener('focus', () => {
    el.select();
    // the click that focused it would put the caret back: keep the selection
    el.addEventListener('mouseup', (e) => e.preventDefault(), { once: true });
  }, { once: true });
});

// (sprint 73) a form that takes a while (data-progress="Creating …"): an overlay with the message while the server works
document.addEventListener('submit', (e) => {
  const form = e.target.closest?.('form[data-progress]');
  if (!form || e.defaultPrevented || !form.checkValidity()) return;
  const overlay = document.createElement('div');
  overlay.className = 'progress-overlay';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  const box = document.createElement('div');
  box.className = 'progress-box';
  const spin = document.createElement('span');
  spin.className = 'progress-spinner';
  spin.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.textContent = form.dataset.progress;
  box.append(spin, text);
  overlay.append(box);
  document.body.append(overlay);
  // back from the browser's cache (the back button): no overlay
  window.addEventListener('pageshow', (ev) => { if (ev.persisted) overlay.remove(); }, { once: true });
});

// (sprint 74) a search box that filters a list's rows while typing (data-filter-rows="tbody id"); the form still works without it
document.querySelectorAll('input[data-filter-rows]').forEach((el) => {
  const body = document.getElementById(el.dataset.filterRows);
  if (!body) return;
  el.addEventListener('input', () => {
    const q = el.value.trim().toLowerCase();
    body.querySelectorAll(':scope > tr, :scope > li').forEach((tr) => { tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q); });
  });
});

// (sprint 74) Settings tabs without a reload; the form remembers the tab for the redirect after Save.
// The authentication type shows only its own fields.
(() => {
  const links = [...document.querySelectorAll('[data-tab-link]')];
  if (!links.length) return;
  const show = (tab) => {
    document.querySelectorAll('.settings-panel').forEach((p) => { p.hidden = p.dataset.tab !== tab; });
    links.forEach((l) => (l.dataset.tabLink === tab ? l.setAttribute('aria-current', 'page') : l.removeAttribute('aria-current')));
    document.querySelectorAll('[data-settings-tab]').forEach((i) => { i.value = tab; });
    const save = document.querySelector('.settings-save');
    if (save) save.hidden = tab === 'errors' || tab === 'pwa';
    // (sprint 198) the right rail's parts of the tab: its section links, the checklist on Security and Sign-in
    document.querySelectorAll('.settings-rail [data-tabs]').forEach((p) => { p.hidden = !p.dataset.tabs.split(' ').includes(tab); });
    const layout = document.querySelector('.settings-layout');
    if (layout) layout.dataset.currentTab = tab;
    history.replaceState(null, '', `?tab=${tab}`);
    watchSections();
  };
  links.forEach((l) => l.addEventListener('click', (e) => { e.preventDefault(); show(l.dataset.tabLink); }));
  // (sprint 198) the rail's link of the section in view is marked (aria-current="location"): the last section whose
  // top has passed a third of the window
  let rail = [];
  const mark = () => {
    const line = window.innerHeight / 3;
    let current = rail[0];
    for (const r of rail) if (r.target.getBoundingClientRect().top <= line) current = r;
    if (rail.length && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = rail[rail.length - 1];
    rail.forEach((r) => (r === current ? r.link.setAttribute('aria-current', 'location') : r.link.removeAttribute('aria-current')));
  };
  const watchSections = () => {
    rail = [...document.querySelectorAll('.settings-rail-nav:not([hidden]) [data-rail-link]')]
      .map((link) => ({ link, target: document.getElementById(link.getAttribute('href').slice(1)) }))
      .filter((r) => r.target && r.target.getClientRects().length && !r.target.closest('.settings-rail'));
    mark();
  };
  let queued = false;
  window.addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; mark(); }); } }, { passive: true });
  watchSections();
  const auth = document.querySelector('.settings-form select[name="authentication"]');
  auth?.addEventListener('change', () => {
    document.querySelectorAll('.auth-part').forEach((p) => { p.hidden = p.dataset.auth !== auth.value; });
  });
})();

// (sprint 75) the Object Browser's filter: objects whose name holds the text; folders without any are hidden
document.querySelectorAll('input[data-filter-tree]').forEach((el) => {
  const tree = document.getElementById(el.dataset.filterTree);
  if (!tree) return;
  el.addEventListener('input', () => {
    const q = el.value.trim().toLowerCase();
    tree.querySelectorAll('details.ob-folder').forEach((folder) => {
      let n = 0;
      folder.querySelectorAll('li').forEach((li) => {
        const hit = !q || li.textContent.toLowerCase().includes(q);
        li.hidden = !hit;
        if (hit) n++;
      });
      folder.hidden = !!q && n === 0;
      if (q && n) folder.open = true;
    });
  });
});

// (sprint 87) The create application wizard:
// - an alias follows its name (data-derive-from) until the developer types in it, like aliasFor() on the server;
// - choosing a schema under Data reloads the Pages list (and the proposed name and alias, while untouched)
//   without leaving the page; without JavaScript, "Show its tables" does the same with a reload;
// - First user and Password are hidden while Authentication is None (the server ignores them then).
(() => {
  const slug = (v) => {
    let a = v.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    if (a && !/^[a-z]/.test(a)) a = `app-${a}`;
    return a;
  };
  document.querySelectorAll('input[data-derive-from]').forEach((alias) => {
    const name = document.getElementById(alias.dataset.deriveFrom);
    if (!name) return;
    alias.addEventListener('input', () => alias.setAttribute('data-edited', ''));
    name.addEventListener('input', () => {
      if (!alias.hasAttribute('data-edited')) alias.value = slug(name.value);
    });
  });
  // (sprint 196) the short Create screen: an empty alias is made from the name; the placeholder shows it
  document.querySelectorAll('input[data-placeholder-from]').forEach((alias) => {
    const name = document.getElementById(alias.dataset.placeholderFrom);
    if (!name) return;
    const sync = () => (alias.placeholder = slug(name.value));
    name.addEventListener('input', sync);
    sync();
  });

  document.querySelectorAll('select[name="authentication"]').forEach((auth) => {
    const form = auth.form;
    const fields = ['admin_user', 'admin_password'].map((n) => form?.elements.namedItem(n)?.closest?.('.field')).filter(Boolean);
    if (!fields.length) return;
    const sync = () => fields.forEach((f) => (f.hidden = auth.value === 'none'));
    auth.addEventListener('change', sync);
    sync();
  });

  // (UX-7) the footer's summary follows the page types, the sign-in and the language
  const awForm = document.querySelector('form.aw-form');
  const summary = document.getElementById('aw-summary');
  const sum = () => {
    const tpl = document.getElementById('aw-summary-pages');
    if (!awForm || !summary || !tpl) return;
    let parts;
    if (tpl.dataset.schema) {
      let n = 1;
      awForm.querySelectorAll('#aw-pages select').forEach((sel) => (n += Number(sel.selectedOptions[0]?.dataset.pages ?? 0)));
      const chart = awForm.querySelector('#aw-pages input[name="chart"]');
      if (chart?.checked && n > 1) n += 1;
      parts = [n === 1 ? tpl.dataset.one : tpl.dataset.many.replace('{n}', String(n))];
    } else parts = [tpl.dataset.new];
    for (const name of ['authentication', 'language']) {
      const sel = awForm.elements.namedItem(name);
      const text = sel?.selectedOptions?.[0]?.textContent?.replace(/\s*\([a-z-]+\)$/i, '');
      if (text) parts.push(text);
    }
    summary.textContent = parts.join(' · ');
  };
  awForm?.addEventListener('change', sum);

  const picker = document.querySelector('select[name="schema"][form="aw-schema-get"]');
  const pages = document.getElementById('aw-pages');
  const hidden = document.getElementById('aw-schema-fields');
  if (!picker || !pages || !hidden) return;
  const name = document.getElementById('f_name');
  let nameTouched = false;
  name?.addEventListener('input', () => (nameTouched = true));
  picker.addEventListener('change', async () => {
    const url = `${picker.form.action}?schema=${encodeURIComponent(picker.value)}`;
    pages.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(url, { headers: { accept: 'text/html' }, credentials: 'same-origin' });
      if (!res.ok) throw new Error(String(res.status));
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      const nextPages = doc.getElementById('aw-pages');
      const nextHidden = doc.getElementById('aw-schema-fields');
      if (!nextPages || !nextHidden) throw new Error('unexpected page');
      pages.replaceWith(nextPages);
      hidden.replaceWith(nextHidden);
      // the proposals for the new schema, unless the developer already typed a name or alias
      const alias = document.querySelector('input[data-derive-from]');
      if (!nameTouched && name) name.value = doc.getElementById('f_name')?.value ?? name.value;
      if (alias && !alias.hasAttribute('data-edited')) alias.value = doc.getElementById('f_alias')?.value ?? alias.value;
      history.replaceState(null, '', url);
      document.getElementById('aw-pages')?.removeAttribute('aria-busy');
      sum();
    } catch {
      picker.form.submit();
    }
  });
  // the button is for pages without JavaScript
  document.querySelector('button[form="aw-schema-get"]')?.setAttribute('hidden', '');
})();

// (sprint 101, DA-12) SQL Workshop › Scheduling: the schedule builder's five fields and the common schedules fill the
// schedule; the preview (in words, next five runs) follows as you type. Without JavaScript the Use / Preview buttons
// post the form and it comes back with the same.
(() => {
  const form = document.querySelector('form[data-cron-form]');
  const input = form?.querySelector('[data-cron-schedule]');
  const preview = form?.querySelector('[data-cron-preview]');
  if (!form || !input || !preview) return;
  const fields = [...form.querySelectorAll('[data-cron-field]')];
  let timer = 0;
  let seq = 0;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++seq;
      try {
        const res = await fetch(`${preview.dataset.cronPreview}?schedule=${encodeURIComponent(input.value)}`, { headers: { accept: 'text/html' }, credentials: 'same-origin' });
        if (!res.ok || mine !== seq) return;
        const doc = new DOMParser().parseFromString(`<div>${await res.text()}</div>`, 'text/html');
        preview.replaceChildren(...doc.body.firstElementChild.childNodes);
      } catch {
        /* the Preview button still works */
      }
    }, 250);
  };
  const split = () => {
    const parts = input.value.trim().split(/\s+/);
    if (parts.length === 5) fields.forEach((f, i) => (f.value = parts[i] === '*' ? '' : parts[i]));
  };
  input.addEventListener('input', () => {
    split();
    refresh();
  });
  for (const f of fields) {
    f.addEventListener('input', () => {
      input.value = fields.map((x) => x.value.trim() || '*').join(' ');
      refresh();
    });
  }
  form.querySelector('[data-cron-preset]')?.addEventListener('change', (e) => {
    if (!e.target.value) return;
    input.value = e.target.value;
    split();
    refresh();
  });
  for (const b of form.querySelectorAll('[data-cron-nojs]')) b.hidden = true;
})();

// (123) Workflow diagram as PNG: the server's SVG file drawn on a canvas. Without JavaScript the
// button stays hidden and the SVG link is the download.
(() => {
  for (const button of document.querySelectorAll('[data-wf-png]')) {
    const link = button.parentElement?.querySelector('[data-wf-svg]');
    if (!link || typeof HTMLCanvasElement === 'undefined') continue;
    button.hidden = false;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const res = await fetch(link.href, { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const svg = await res.text();
        const img = new Image();
        await new Promise((ok, fail) => {
          img.onload = ok;
          img.onerror = () => fail(new Error('The diagram could not be drawn.'));
          img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        });
        const scale = 2;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || 600) * scale));
        const g = canvas.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.drawImage(img, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
        if (!blob) throw new Error('The browser could not make a PNG.');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'workflow.png';
        const name = /([^/?]+)\.svg/.exec(res.headers.get('content-disposition') || '');
        if (name) a.download = `${name[1]}.png`;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      } catch (e) {
        window.alert(e.message);
      } finally {
        button.disabled = false;
      }
    });
  }
})();

// (sprint 127) Passkeys: the [data-passkey] buttons are handled by app.js (sprint 131), which every builder page loads too.

// (UX-8) a side drawer (details.drawer): Close, Escape and a click outside close it; the first field gets the focus
document.querySelectorAll('details.drawer').forEach((d) => {
  const close = () => { d.open = false; d.querySelector('summary')?.focus(); };
  d.querySelector('[data-drawer-close]')?.addEventListener('click', close);
  d.addEventListener('toggle', () => { if (d.open) d.querySelector('.drawer-panel input:not([type=hidden]), .drawer-panel select, .drawer-panel textarea')?.focus(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d.open) close(); });
  document.addEventListener('click', (e) => { if (d.open && !d.contains(e.target)) d.open = false; });
});

// (sprint 194) a value shown once (a new builder token): Copy puts it on the clipboard; a click in the field selects it
document.querySelectorAll('[data-copy-from]').forEach((b) => {
  const field = document.getElementById(b.dataset.copyFrom);
  if (!field || !navigator.clipboard) return;
  b.hidden = false;
  const label = b.innerHTML;
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      b.textContent = b.dataset.copied || 'Copied';
      setTimeout(() => { b.innerHTML = label; }, 2000);
    } catch {
      field.select();
    }
  });
});
document.querySelectorAll('[data-select-all]').forEach((f) => f.addEventListener('focus', () => f.select()));

// A side list with its own scrollbar (Shared Components' tree and other .designer pages): each click is a new page,
// which would put the list back at the top. Its position is kept per path for this tab and restored; without one (a
// new tab, a link from elsewhere) the selected entry is scrolled into view.
document.querySelectorAll('.designer > aside').forEach((aside, i) => {
  const key = `pgkiln.aside.${location.pathname}.${i}`;
  let saved = null;
  try { saved = sessionStorage.getItem(key); } catch { /* storage blocked: only the selected entry is shown */ }
  if (saved !== null && aside.scrollHeight > aside.clientHeight) aside.scrollTop = Number(saved) || 0;
  else {
    const current = aside.querySelector('[aria-current="page"]');
    if (current && aside.scrollHeight > aside.clientHeight) {
      const a = aside.getBoundingClientRect();
      const c = current.getBoundingClientRect();
      if (c.top < a.top || c.bottom > a.bottom) aside.scrollTop += c.top - a.top - aside.clientHeight / 3;
    }
  }
  window.addEventListener('pagehide', () => {
    try { sessionStorage.setItem(key, String(Math.round(aside.scrollTop))); } catch { /* storage blocked */ }
  });
});
