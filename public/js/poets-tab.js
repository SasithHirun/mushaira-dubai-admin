/* Tab 2: Poets Editions & Poets CRUD Controller */
(function () {
  const { $, esc, toast, api, openModal, closeModal, askConfirm, closeSidebarMobile, setHeading } = window.AdminApp;

  const pState = {
    editions: [],
    stats: {},
    view: 'editions', // 'editions' | 'detail' | 'all'
    activeEdId: null,
    detailPoets: [],
    allPoets: []
  };

  function initials(name) {
    return String(name || 'P')
      .replace(/\b(Dr|Prof|Pro|Mr|Mrs|Col)\.?\s*/gi, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('') || 'P';
  }

  async function load() {
    const data = await api('/api/poets/editions');
    pState.editions = data.editions || [];
    pState.stats = data.stats || {};
    renderStats();
    renderSidebarEditions();
    populateEditionSelects();
    renderEditionsGrid();
  }

  function renderStats() {
    const s = pState.stats;
    const totalEd = Number(s.total_editions || 0);
    const totalPoets = Number(s.total_poets || 0);
    $('statPoetEdTotal').textContent = totalEd.toLocaleString();
    $('statPoetEdPub').textContent = `${Number(s.published_editions || 0)} published editions`;
    $('statPoetsTotal').textContent = totalPoets.toLocaleString();
    $('statPoetsFeatured').textContent = Number(s.featured_poets || 0).toLocaleString();
    $('sbPoetEdCount').textContent = totalEd;
    $('sbAllPoetsCount').textContent = totalPoets.toLocaleString();
    $('tabPoetsCount').textContent = totalPoets;
    $('sbTabPoetsCount').textContent = totalPoets;
  }

  function renderSidebarEditions() {
    const ul = $('sbPoetEdList');
    if (!pState.editions.length) {
      ul.innerHTML = '<li style="padding:8px 12px;font-size:12.5px;color:#8b9bc0">No editions yet</li>';
      return;
    }
    ul.innerHTML = pState.editions
      .map((ed) => {
        const active = pState.view === 'detail' && pState.activeEdId === ed.id ? ' active' : '';
        const draftDot = ed.is_published ? '' : '<span class="sb-draft-dot" title="Hidden"></span>';
        return `<li>
          <button type="button" class="sb-link${active}" data-open-poet-ed="${ed.id}">
            <svg viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(ed.menu_name)}</span>
            ${draftDot}
            <span class="sb-pill">${Number(ed.poet_count || 0)}</span>
          </button>
        </li>`;
      })
      .join('');
  }

  function populateEditionSelects() {
    const opts = pState.editions
      .map((e) => `<option value="${e.id}">${esc(e.menu_name)}</option>`)
      .join('');
    const pfSel = $('pfEdition');
    const prevPf = pfSel.value;
    pfSel.innerHTML = opts || '<option value="">Create an edition first</option>';
    if (pState.activeEdId) pfSel.value = String(pState.activeEdId);
    else if (prevPf) pfSel.value = prevPf;

    const filt = $('allPoetsEdFilter');
    const prevF = filt.value;
    filt.innerHTML = '<option value="">All Editions</option>' + opts;
    filt.value = prevF;
  }

  function switchSubView(view, edId) {
    pState.view = view;
    if (view === 'detail' && edId) pState.activeEdId = Number(edId);

    $('viewPoetEditions').hidden = view !== 'editions';
    $('viewPoetDetail').hidden = view !== 'detail';
    $('viewAllPoets').hidden = view !== 'all';

    $('navPoetEditions').classList.toggle('active', view === 'editions');
    $('navAllPoets').classList.toggle('active', view === 'all');
    renderSidebarEditions();
    closeSidebarMobile();

    if (view === 'editions') {
      setHeading('Dashboard / Poets', 'Poet Editions');
      renderEditionsGrid();
    } else if (view === 'detail') {
      openEditionDetail(pState.activeEdId);
    } else if (view === 'all') {
      setHeading('Dashboard / Poets', 'All Poets');
      loadAllPoets();
    }
  }

  function renderEditionsGrid() {
    const q = ($('poetEdSearch').value || '').trim().toLowerCase();
    const list = pState.editions.filter((e) => {
      if (!q) return true;
      return (
        String(e.menu_name || '').toLowerCase().includes(q) ||
        String(e.title || '').toLowerCase().includes(q)
      );
    });
    $('poetEdSummary').textContent = `Showing ${list.length} of ${pState.editions.length} editions`;
    const grid = $('poetEdGrid');
    const empty = $('poetEdEmpty');

    if (!list.length) {
      grid.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    grid.innerHTML = list
      .map((ed) => {
        const cover = ed.cover_photo
          ? `<img src="${esc(ed.cover_photo)}" alt="${esc(ed.menu_name)}" style="object-position:center top" loading="lazy">`
          : `<div class="yc-placeholder" style="font-size:22px">${esc(ed.menu_name)}</div>`;
        const stCls = ed.is_published ? 'pub' : 'draft';
        const stTxt = ed.is_published ? 'Published' : 'Hidden';
        const cnt = Number(ed.poet_count || 0);
        return `
          <article class="year-card">
            <div class="yc-cover" data-open-poet-ed="${ed.id}">
              ${cover}
              <span class="yc-year-badge">${esc(ed.menu_name)}</span>
              <span class="yc-status ${stCls}">${stTxt}</span>
              <span class="yc-count">${cnt} ${cnt === 1 ? 'Poet' : 'Poets'}</span>
            </div>
            <div class="yc-body">
              <h3>${esc(ed.title || ed.menu_name)}</h3>
              <p>${esc(ed.description || `Participating poets for ${ed.menu_name}.`)}</p>
              <div class="yc-actions">
                <button type="button" class="btn btn-navy btn-sm btn-open" data-open-poet-ed="${ed.id}">Manage Poets</button>
                <button type="button" class="btn btn-secondary btn-sm" data-edit-poet-ed="${ed.id}">Edit</button>
                <button type="button" class="btn btn-danger-soft btn-sm" data-delete-poet-ed="${ed.id}">Delete</button>
              </div>
            </div>
          </article>`;
      })
      .join('');
  }

  async function openEditionDetail(edId) {
    const ed = pState.editions.find((e) => e.id === Number(edId));
    if (!ed) {
      switchSubView('editions');
      return;
    }
    setHeading(`Poets / ${ed.menu_name}`, ed.menu_name);
    $('pdMenuBadge').textContent = ed.menu_name;
    $('pdStatusBadge').textContent = ed.is_published ? 'Published' : 'Hidden';
    $('pdCountBadge').textContent = `${Number(ed.poet_count || 0)} Poets`;
    $('pdTitle').textContent = ed.title || ed.menu_name;
    $('pdDesc').textContent = ed.description || `Manage poets appearing in ${ed.menu_name}.`;
    $('pdSearch').value = '';
    await loadEditionPoets();
  }

  async function loadEditionPoets() {
    if (!pState.activeEdId) return;
    const params = new URLSearchParams({ edition_id: String(pState.activeEdId) });
    const q = ($('pdSearch').value || '').trim();
    if (q) params.set('q', q);
    const data = await api(`/api/poets?${params.toString()}`);
    pState.detailPoets = data.poets || [];
    $('pdCountBadge').textContent = `${pState.detailPoets.length} ${pState.detailPoets.length === 1 ? 'Poet' : 'Poets'}`;
    $('pdInfo').textContent = `${pState.detailPoets.length} poet${pState.detailPoets.length === 1 ? '' : 's'}`;
    renderPoetsGrid('pdPoetGrid', 'pdEmpty', pState.detailPoets, false);
  }

  async function loadAllPoets() {
    const params = new URLSearchParams();
    const q = ($('allPoetsSearch').value || '').trim();
    const edId = $('allPoetsEdFilter').value;
    if (q) params.set('q', q);
    if (edId) params.set('edition_id', edId);
    const data = await api(`/api/poets?${params.toString()}`);
    pState.allPoets = data.poets || [];
    $('allPoetsInfo').textContent = `${pState.allPoets.length} poet${pState.allPoets.length === 1 ? '' : 's'}`;
    renderPoetsGrid('allPoetsGrid', 'allPoetsEmpty', pState.allPoets, true);
  }

  function renderPoetsGrid(gridId, emptyId, list, showEdition) {
    const grid = $(gridId);
    const empty = $(emptyId);
    if (!list.length) {
      grid.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    grid.innerHTML = list
      .map((p) => {
        const imgHtml = p.photo_url
          ? `<img src="${esc(p.photo_url)}" alt="${esc(p.name)}" loading="lazy" onerror="this.remove()">`
          : '';
        const homeBadge = p.featured_home ? '<span class="badge-home">Homepage</span>' : '';
        return `
          <article class="poet-card">
            <div class="pt-portrait">
              <span class="pt-initials">${esc(initials(p.name))}</span>
              ${imgHtml}
              ${homeBadge}
            </div>
            <div class="pt-body">
              <h4>${esc(p.name)}</h4>
              ${p.role ? `<div class="pt-role">${esc(p.role)}</div>` : ''}
              ${showEdition ? `<div class="pt-ed">${esc(p.edition_name || '')}</div>` : ''}
              ${p.bio ? `<p class="pt-bio">${esc(p.bio)}</p>` : ''}
              <div class="pt-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-poet="${p.id}">Edit</button>
                <button type="button" class="btn btn-danger-soft btn-sm" data-delete-poet="${p.id}">Delete</button>
              </div>
            </div>
          </article>`;
      })
      .join('');
  }

  /* ---- Edition Modal ---- */
  function openCreateEditionModal() {
    $('poetEdModalTitle').textContent = 'Create Poet Edition';
    $('peSubmitBtn').textContent = 'Create Edition';
    $('peId').value = '';
    $('peMenuName').value = '';
    $('peTitle').value = '';
    $('peDesc').value = '';
    $('pePublished').checked = true;
    openModal('poetEdModal');
    setTimeout(() => $('peMenuName').focus(), 40);
  }

  function openEditEditionModal(edId) {
    const ed = pState.editions.find((e) => e.id === Number(edId));
    if (!ed) return;
    $('poetEdModalTitle').textContent = `Edit Edition — ${ed.menu_name}`;
    $('peSubmitBtn').textContent = 'Save Changes';
    $('peId').value = String(ed.id);
    $('peMenuName').value = ed.menu_name || '';
    $('peTitle').value = ed.title || '';
    $('peDesc').value = ed.description || '';
    $('pePublished').checked = Boolean(ed.is_published);
    openModal('poetEdModal');
  }

  $('poetEdForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('peId').value;
    const btn = $('peSubmitBtn');
    btn.disabled = true;
    try {
      const payload = {
        menu_name: $('peMenuName').value.trim(),
        title: $('peTitle').value.trim(),
        description: $('peDesc').value.trim(),
        is_published: $('pePublished').checked
      };
      const data = await api(id ? `/api/poets/editions/${id}` : '/api/poets/editions', {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      toast(data.message, 'success');
      closeModal('poetEdModal');
      await load();
      if (!id && data.edition) {
        switchSubView('detail', data.edition.id);
      } else if (pState.view === 'detail') {
        await openEditionDetail(pState.activeEdId);
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  function confirmDeleteEdition(edId) {
    const ed = pState.editions.find((e) => e.id === Number(edId));
    if (!ed) return;
    askConfirm(
      `Delete "${ed.menu_name}"?`,
      `This will permanently delete "${ed.menu_name}" and all ${Number(ed.poet_count || 0)} poet(s) in it.`,
      'Delete Edition',
      async () => {
        const data = await api(`/api/poets/editions/${ed.id}`, { method: 'DELETE' });
        toast(data.message, 'success');
        await load();
        if (pState.view === 'detail' && pState.activeEdId === ed.id) switchSubView('editions');
      }
    );
  }

  /* ---- Poet Modal ---- */
  function openAddPoetModal(preselectEdId) {
    if (!pState.editions.length) {
      toast('Please create a Poet Edition first.', 'error');
      openCreateEditionModal();
      return;
    }
    populateEditionSelects();
    $('poetModalTitle').textContent = 'Add New Poet';
    $('pfSubmitBtn').textContent = 'Add Poet';
    $('pfId').value = '';
    $('pfName').value = '';
    $('pfEdition').value = String(preselectEdId || (pState.view === 'detail' ? pState.activeEdId : pState.editions[0].id));
    $('pfRole').value = '';
    $('pfOrder').value = '';
    $('pfBio').value = '';
    $('pfPhotoFile').value = '';
    $('pfPhotoUrl').value = '';
    $('pfFeatured').checked = false;
    $('pfPreviewWrap').hidden = true;
    openModal('poetModal');
    setTimeout(() => $('pfName').focus(), 40);
  }

  function openEditPoetModal(poetId) {
    const all = pState.view === 'detail' ? pState.detailPoets : pState.allPoets;
    const p = all.find((x) => x.id === Number(poetId));
    if (!p) return;
    populateEditionSelects();
    $('poetModalTitle').textContent = `Edit Poet — ${p.name}`;
    $('pfSubmitBtn').textContent = 'Save Changes';
    $('pfId').value = String(p.id);
    $('pfName').value = p.name || '';
    $('pfEdition').value = String(p.edition_id);
    $('pfRole').value = p.role || '';
    $('pfOrder').value = String(p.sort_order || 0);
    $('pfBio').value = p.bio || '';
    $('pfPhotoFile').value = '';
    $('pfPhotoUrl').value = p.storage_type === 'external' ? (p.photo_url || '') : '';
    $('pfFeatured').checked = Boolean(p.featured_home);
    if (p.photo_url) {
      $('pfPreview').src = p.photo_url;
      $('pfPreviewWrap').hidden = false;
    } else {
      $('pfPreviewWrap').hidden = true;
    }
    openModal('poetModal');
  }

  $('pfPhotoFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) {
      const u = URL.createObjectURL(f);
      $('pfPreview').src = u;
      $('pfPreviewWrap').hidden = false;
      $('pfPreview').onload = () => URL.revokeObjectURL(u);
    }
  });

  $('poetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('pfId').value;
    const btn = $('pfSubmitBtn');
    btn.disabled = true;
    try {
      const fd = new FormData();
      fd.append('name', $('pfName').value.trim());
      fd.append('edition_id', $('pfEdition').value);
      fd.append('role', $('pfRole').value.trim());
      fd.append('bio', $('pfBio').value.trim());
      fd.append('featured_home', $('pfFeatured').checked ? '1' : '0');
      if ($('pfOrder').value !== '') fd.append('sort_order', $('pfOrder').value);
      if ($('pfPhotoFile').files.length) {
        fd.append('photo', $('pfPhotoFile').files[0]);
      } else if ($('pfPhotoUrl').value.trim()) {
        fd.append('photo_url', $('pfPhotoUrl').value.trim());
      }

      const data = await api(id ? `/api/poets/${id}` : '/api/poets', {
        method: id ? 'PUT' : 'POST',
        body: fd
      });
      toast(data.message, 'success');
      closeModal('poetModal');
      await load();
      if (pState.view === 'detail') await loadEditionPoets();
      if (pState.view === 'all') await loadAllPoets();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  function confirmDeletePoet(poetId) {
    askConfirm(
      'Delete Poet?',
      'This poet will be permanently removed from the website and database.',
      'Delete Poet',
      async () => {
        const data = await api(`/api/poets/${poetId}`, { method: 'DELETE' });
        toast(data.message, 'success');
        await load();
        if (pState.view === 'detail') await loadEditionPoets();
        if (pState.view === 'all') await loadAllPoets();
      }
    );
  }

  /* ---- Events ---- */
  document.addEventListener('click', (e) => {
    const openEd = e.target.closest('[data-open-poet-ed]');
    if (openEd) { switchSubView('detail', openEd.dataset.openPoetEd); return; }
    const editEd = e.target.closest('[data-edit-poet-ed]');
    if (editEd) { openEditEditionModal(editEd.dataset.editPoetEd); return; }
    const delEd = e.target.closest('[data-delete-poet-ed]');
    if (delEd) { confirmDeleteEdition(delEd.dataset.deletePoetEd); return; }
    const editP = e.target.closest('[data-edit-poet]');
    if (editP) { openEditPoetModal(editP.dataset.editPoet); return; }
    const delP = e.target.closest('[data-delete-poet]');
    if (delP) { confirmDeletePoet(delP.dataset.deletePoet); return; }
  });

  $('navPoetEditions').addEventListener('click', () => switchSubView('editions'));
  $('navAllPoets').addEventListener('click', () => switchSubView('all'));
  $('backToPoetEdsBtn').addEventListener('click', () => switchSubView('editions'));
  $('topNewPoetEdBtn').addEventListener('click', openCreateEditionModal);
  $('sbNewPoetEdBtn').addEventListener('click', openCreateEditionModal);
  $('emptyNewPoetEdBtn').addEventListener('click', openCreateEditionModal);
  $('topAddPoetBtn').addEventListener('click', () => openAddPoetModal());
  $('pdAddPoetBtn').addEventListener('click', () => openAddPoetModal(pState.activeEdId));
  $('pdEmptyAddBtn').addEventListener('click', () => openAddPoetModal(pState.activeEdId));
  $('pdEditEdBtn').addEventListener('click', () => openEditEditionModal(pState.activeEdId));
  $('pdDeleteEdBtn').addEventListener('click', () => confirmDeleteEdition(pState.activeEdId));

  $('poetEdSearch').addEventListener('input', renderEditionsGrid);
  let pdT = null;
  $('pdSearch').addEventListener('input', () => { clearTimeout(pdT); pdT = setTimeout(loadEditionPoets, 240); });
  let apT = null;
  $('allPoetsSearch').addEventListener('input', () => { clearTimeout(apT); apT = setTimeout(loadAllPoets, 240); });
  $('allPoetsEdFilter').addEventListener('change', loadAllPoets);

  window.PoetsTab = {
    load,
    activate() {
      switchSubView(pState.view, pState.activeEdId);
    }
  };
})();
