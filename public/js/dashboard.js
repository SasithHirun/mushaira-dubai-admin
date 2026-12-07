(function () {
  /* ===================== STATE ===================== */
  const state = {
    admin: null,
    albums: [],
    stats: {},
    view: 'albums', // 'albums' | 'album-detail' | 'all-photos'
    activeAlbumId: null,
    adImages: [],
    adPage: 1,
    adPagination: { page: 1, totalPages: 1, total: 0, limit: 48 },
    adSearch: '',
    adSelected: new Set(),
    apImages: [],
    apPage: 1,
    apPagination: { page: 1, totalPages: 1, total: 0, limit: 48 },
    apSearch: '',
    apAlbumId: '',
    apSelected: new Set(),
    createAlbumFiles: [],
    uploadFiles: [],
    lbList: [],
    lbIdx: 0,
    confirmCallback: null
  };

  /* ===================== HELPERS ===================== */
  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, type = 'info') {
    const stack = $('toastStack');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'opacity 0.2s, transform 0.2s';
      setTimeout(() => el.remove(), 220);
    }, 3600);
  }

  async function api(url, options = {}) {
    const opts = { credentials: 'same-origin', ...options };
    const res = await fetch(url, opts);
    if (res.status === 401) {
      window.location.replace('/admin/login');
      throw new Error('Session expired');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function openModal(id) {
    $(id).hidden = false;
  }

  function closeModal(id) {
    $(id).hidden = true;
  }

  function askConfirm(title, message, okLabel, onConfirm) {
    $('confirmTitle').textContent = title;
    $('confirmMessage').textContent = message;
    $('confirmOkBtn').textContent = okLabel || 'Delete';
    state.confirmCallback = onConfirm;
    openModal('confirmModal');
  }

  function closeSidebarMobile() {
    $('sidebar').classList.remove('open');
    $('sbOverlay').classList.remove('open');
  }

  /* ===================== MAIN 3-TAB SWITCHING ===================== */
  let activeMainTab = 'gallery';

  function setHeading(crumb, heading) {
    $('tbCrumb').textContent = crumb;
    $('tbHeading').textContent = heading;
  }

  function switchMainTab(tab) {
    activeMainTab = tab;
    document.querySelectorAll('[data-main-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mainTab === tab);
    });

    $('tabPanelGallery').hidden = tab !== 'gallery';
    $('tabPanelPoets').hidden = tab !== 'poets';
    $('tabPanelBlogs').hidden = tab !== 'blogs';

    $('sbPanelGallery').hidden = tab !== 'gallery';
    $('sbPanelPoets').hidden = tab !== 'poets';
    $('sbPanelBlogs').hidden = tab !== 'blogs';

    $('tbActionsGallery').hidden = tab !== 'gallery';
    $('tbActionsPoets').hidden = tab !== 'poets';
    $('tbActionsBlogs').hidden = tab !== 'blogs';

    closeSidebarMobile();

    if (tab === 'gallery') {
      switchView(state.view, state.activeAlbumId);
    } else if (tab === 'poets' && window.PoetsTab) {
      window.PoetsTab.activate();
    } else if (tab === 'blogs' && window.BlogsTab) {
      window.BlogsTab.activate();
    }
  }

  window.AdminApp = {
    $,
    esc,
    toast,
    api,
    openModal,
    closeModal,
    askConfirm,
    closeSidebarMobile,
    setHeading,
    switchMainTab
  };

  /* ===================== AUTH & BOOT ===================== */
  async function boot() {
    try {
      const { admin } = await api('/api/auth/me');
      state.admin = admin;
      $('adminName').textContent = admin.name || 'Administrator';
      $('adminEmail').textContent = admin.email || '';
      $('adminAvatar').textContent = (admin.name || admin.email || 'A').trim().charAt(0).toUpperCase();
      await loadAlbums();
      if (window.PoetsTab) window.PoetsTab.load().catch(() => {});
      if (window.BlogsTab) window.BlogsTab.load().catch(() => {});
      switchMainTab('gallery');
    } catch (err) {
      if (err.message !== 'Session expired') {
        toast(err.message, 'error');
      }
    }
  }

  /* ===================== DATA LOADERS ===================== */
  async function loadAlbums() {
    const data = await api('/api/albums');
    state.albums = data.albums || data.years || [];
    state.stats = data.stats || {};
    renderStats();
    renderSidebarAlbums();
    populateAlbumSelects();
    renderAlbumsGrid();
  }

  function renderStats() {
    const s = state.stats;
    const totalAlbums = Number(s.total_albums ?? s.total_years ?? 0);
    const pubAlbums = Number(s.published_albums ?? s.published_years ?? 0);
    $('statTotalAlbums').textContent = totalAlbums.toLocaleString();
    $('statPublishedSub').textContent = `${pubAlbums} published album${pubAlbums === 1 ? '' : 's'}`;
    $('statTotalImages').textContent = Number(s.total_images || 0).toLocaleString();
    $('statLocalImages').textContent = Number(s.local_images || 0).toLocaleString();
    $('statExternalImages').textContent = Number(s.external_images || 0).toLocaleString();
    $('sbAlbumsCount').textContent = totalAlbums;
    $('sbPhotosCount').textContent = Number(s.total_images || 0).toLocaleString();
    $('tabGalleryCount').textContent = totalAlbums;
    $('sbTabGalleryCount').textContent = totalAlbums;
  }

  function renderSidebarAlbums() {
    const ul = $('sbAlbumList');
    if (!state.albums.length) {
      ul.innerHTML = '<li style="padding:8px 12px;font-size:12.5px;color:#8b9bc0">No albums created yet</li>';
      return;
    }
    ul.innerHTML = state.albums
      .map((a) => {
        const active = state.view === 'album-detail' && state.activeAlbumId === a.id ? ' active' : '';
        const draftDot = a.is_published ? '' : '<span class="sb-draft-dot" title="Draft / Hidden"></span>';
        return `<li>
          <button type="button" class="sb-link${active}" data-open-album="${a.id}">
            <svg viewBox="0 0 24 24"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a.menu_name)}</span>
            ${draftDot}
            <span class="sb-pill">${Number(a.image_count || 0)}</span>
          </button>
        </li>`;
      })
      .join('');
  }

  function populateAlbumSelects() {
    const optionsHtml = state.albums
      .map((a) => `<option value="${a.id}">${esc(a.menu_name)}${a.title && a.title !== a.menu_name ? ' — ' + esc(a.title) : ''}</option>`)
      .join('');

    const upSel = $('upAlbumSelect');
    const eiSel = $('eiAlbumSelect');
    const apSel = $('apAlbumFilter');

    const prevUp = upSel.value;
    upSel.innerHTML = optionsHtml || '<option value="">Create an album first</option>';
    if (state.activeAlbumId) upSel.value = String(state.activeAlbumId);
    else if (prevUp) upSel.value = prevUp;

    eiSel.innerHTML = optionsHtml;

    const prevAp = apSel.value;
    apSel.innerHTML = '<option value="">All Albums</option>' + optionsHtml;
    apSel.value = prevAp;
  }

  /* ===================== VIEW SWITCHING ===================== */
  function switchView(view, albumId) {
    state.view = view;
    if (view === 'album-detail' && albumId) {
      state.activeAlbumId = Number(albumId);
    }

    $('viewAlbums').hidden = view !== 'albums';
    $('viewAlbumDetail').hidden = view !== 'album-detail';
    $('viewAllPhotos').hidden = view !== 'all-photos';

    $('navAlbums').classList.toggle('active', view === 'albums');
    $('navAllPhotos').classList.toggle('active', view === 'all-photos');
    renderSidebarAlbums();
    closeSidebarMobile();

    if (view === 'albums') {
      $('tbCrumb').textContent = 'Dashboard / Overview';
      $('tbHeading').textContent = 'Photo Albums';
      renderAlbumsGrid();
    } else if (view === 'album-detail') {
      openAlbumDetailView(state.activeAlbumId);
    } else if (view === 'all-photos') {
      $('tbCrumb').textContent = 'Dashboard / Media Library';
      $('tbHeading').textContent = 'All Photographs';
      state.apSelected.clear();
      loadAllPhotos();
    }
  }

  /* ===================== VIEW 1: ALBUMS GRID ===================== */
  function renderAlbumsGrid() {
    const q = ($('albumSearch').value || '').trim().toLowerCase();
    const statusFilter = $('albumStatusFilter').value;

    const filtered = state.albums.filter((a) => {
      if (statusFilter === 'published' && !a.is_published) return false;
      if (statusFilter === 'draft' && a.is_published) return false;
      if (!q) return true;
      return (
        String(a.menu_name || '').toLowerCase().includes(q) ||
        String(a.title || '').toLowerCase().includes(q) ||
        String(a.description || '').toLowerCase().includes(q)
      );
    });

    $('albumsSummary').textContent = `Showing ${filtered.length} of ${state.albums.length} album${state.albums.length === 1 ? '' : 's'}`;

    const grid = $('albumsGrid');
    const empty = $('albumsEmpty');

    if (!filtered.length) {
      grid.innerHTML = '';
      empty.hidden = false;
      return;
    }

    empty.hidden = true;
    grid.innerHTML = filtered
      .map((a) => {
        const coverHtml = a.cover_image
          ? `<img src="${esc(a.cover_image)}" alt="${esc(a.menu_name)}" loading="lazy">`
          : `<div class="yc-placeholder" style="font-size:22px;padding:16px;text-align:center">${esc(a.menu_name)}</div>`;
        const statusClass = a.is_published ? 'pub' : 'draft';
        const statusText = a.is_published ? 'Published' : 'Hidden';
        const cnt = Number(a.image_count || 0);
        return `
        <article class="year-card">
          <div class="yc-cover" data-open-album="${a.id}">
            ${coverHtml}
            <span class="yc-year-badge">${esc(a.menu_name)}</span>
            <span class="yc-status ${statusClass}">${statusText}</span>
            <span class="yc-count">${cnt} ${cnt === 1 ? 'Photo' : 'Photos'}</span>
          </div>
          <div class="yc-body">
            <h3>${esc(a.title || a.menu_name)}</h3>
            <p>${esc(a.description || `Photo gallery collection for ${a.menu_name}.`)}</p>
            <div class="yc-actions">
              <button type="button" class="btn btn-navy btn-sm btn-open" data-open-album="${a.id}">Open Album</button>
              <button type="button" class="btn btn-secondary btn-sm" data-edit-album="${a.id}">Edit</button>
              <button type="button" class="btn btn-danger-soft btn-sm" data-delete-album="${a.id}">Delete</button>
            </div>
          </div>
        </article>`;
      })
      .join('');
  }

  /* ===================== VIEW 2: SINGLE ALBUM PAGE ===================== */
  async function openAlbumDetailView(albumId) {
    const albumObj = state.albums.find((a) => a.id === Number(albumId));
    if (!albumObj) {
      switchView('albums');
      return;
    }

    $('tbCrumb').textContent = `Photo Albums / ${albumObj.menu_name}`;
    $('tbHeading').textContent = albumObj.menu_name;
    $('adMenuBadge').textContent = albumObj.menu_name;
    $('adStatusBadge').textContent = albumObj.is_published ? 'Published' : 'Hidden / Draft';
    $('adCountBadge').textContent = `${Number(albumObj.image_count || 0)} Photos`;
    $('adTitle').textContent = albumObj.title || albumObj.menu_name;
    $('adDesc').textContent = albumObj.description || `Manage all photographs inside "${albumObj.menu_name}".`;
    $('qdAlbumLabel').textContent = albumObj.menu_name;

    state.adPage = 1;
    state.adSearch = '';
    $('adSearch').value = '';
    state.adSelected.clear();
    await loadAlbumDetailPhotos();
  }

  async function loadAlbumDetailPhotos() {
    if (!state.activeAlbumId) return;
    const params = new URLSearchParams({
      album_id: String(state.activeAlbumId),
      page: String(state.adPage),
      limit: '48'
    });
    if (state.adSearch) params.set('q', state.adSearch);

    const data = await api(`/api/images?${params.toString()}`);
    state.adImages = data.images || [];
    state.adPagination = data.pagination || { page: 1, totalPages: 1, total: 0, limit: 48 };
    state.adSelected.clear();
    renderAlbumDetailPhotos();
  }

  function renderAlbumDetailPhotos() {
    const grid = $('adPhotoGrid');
    const empty = $('adEmpty');
    const pg = state.adPagination;

    $('adCountBadge').textContent = `${pg.total} ${pg.total === 1 ? 'Photo' : 'Photos'}`;
    $('adPgInfo').textContent = `${pg.total} photo${pg.total === 1 ? '' : 's'} found`;
    $('adSelectAll').checked = false;
    updateBulkButtons('ad');

    if (!state.adImages.length) {
      grid.innerHTML = '';
      empty.hidden = false;
      $('adPagination').hidden = true;
      return;
    }

    empty.hidden = true;
    grid.innerHTML = state.adImages.map((img, idx) => renderPhotoCard(img, idx, 'ad', false)).join('');

    const start = (pg.page - 1) * pg.limit + 1;
    const end = Math.min(pg.total, pg.page * pg.limit);
    $('adPgRange').textContent = `Showing ${start}–${end} of ${pg.total} photos`;
    $('adPgNum').textContent = `Page ${pg.page} of ${pg.totalPages}`;
    $('adPrevBtn').disabled = pg.page <= 1;
    $('adNextBtn').disabled = pg.page >= pg.totalPages;
    $('adPagination').hidden = pg.totalPages <= 1;
  }

  /* ===================== VIEW 3: ALL PHOTOS ===================== */
  async function loadAllPhotos() {
    const params = new URLSearchParams({
      page: String(state.apPage),
      limit: '48'
    });
    if (state.apAlbumId) params.set('album_id', state.apAlbumId);
    if (state.apSearch) params.set('q', state.apSearch);

    const data = await api(`/api/images?${params.toString()}`);
    state.apImages = data.images || [];
    state.apPagination = data.pagination || { page: 1, totalPages: 1, total: 0, limit: 48 };
    state.apSelected.clear();
    renderAllPhotos();
  }

  function renderAllPhotos() {
    const grid = $('apPhotoGrid');
    const empty = $('apEmpty');
    const pg = state.apPagination;

    $('apPgInfo').textContent = `${pg.total.toLocaleString()} total photo${pg.total === 1 ? '' : 's'}`;
    $('apSelectAll').checked = false;
    updateBulkButtons('ap');

    if (!state.apImages.length) {
      grid.innerHTML = '';
      empty.hidden = false;
      $('apPagination').hidden = true;
      return;
    }

    empty.hidden = true;
    grid.innerHTML = state.apImages.map((img, idx) => renderPhotoCard(img, idx, 'ap', true)).join('');

    const start = (pg.page - 1) * pg.limit + 1;
    const end = Math.min(pg.total, pg.page * pg.limit);
    $('apPgRange').textContent = `Showing ${start}–${end} of ${pg.total.toLocaleString()} photos`;
    $('apPgNum').textContent = `Page ${pg.page} of ${pg.totalPages}`;
    $('apPrevBtn').disabled = pg.page <= 1;
    $('apNextBtn').disabled = pg.page >= pg.totalPages;
    $('apPagination').hidden = pg.totalPages <= 1;
  }

  function renderPhotoCard(img, idx, scope, showAlbumTag) {
    const thumb = img.thumb_url || img.image_url;
    const badgeClass = img.storage_type === 'local' ? 'local' : 'external';
    const badgeLabel = img.storage_type === 'local' ? 'Local' : 'Archive';
    const albumBadge = showAlbumTag ? `<span class="pc-year-tag">${esc(img.album_name || '')}</span>` : '';
    return `
      <article class="photo-card" data-photo-card="${img.id}">
        <div class="pc-thumb" data-lb-scope="${scope}" data-lb-idx="${idx}">
          <input type="checkbox" class="pc-check" data-select-scope="${scope}" data-select-id="${img.id}" aria-label="Select photo">
          <img src="${esc(thumb)}" alt="${esc(img.title)}" loading="lazy" onerror="if(this.src!=='${esc(img.image_url)}'){this.src='${esc(img.image_url)}';}">
          <span class="pc-badge ${badgeClass}">${badgeLabel}</span>
          ${albumBadge}
        </div>
        <div class="pc-body">
          <div class="pc-title" title="${esc(img.title)}">${esc(img.title)}</div>
          <div class="pc-foot">
            <span class="pc-order">#${Number(img.sort_order || 0)}</span>
            <div class="pc-btns">
              <button type="button" class="btn btn-secondary btn-sm" data-edit-image="${img.id}" data-scope="${scope}">Edit</button>
              <button type="button" class="btn btn-danger-soft btn-sm" data-delete-image="${img.id}">Delete</button>
            </div>
          </div>
        </div>
      </article>`;
  }

  function updateBulkButtons(scope) {
    const set = scope === 'ad' ? state.adSelected : state.apSelected;
    const btn = $(scope === 'ad' ? 'adBulkDeleteBtn' : 'apBulkDeleteBtn');
    btn.hidden = set.size === 0;
    btn.textContent = `Delete Selected (${set.size})`;
  }

  /* ===================== CREATE / EDIT ALBUM MODAL ===================== */
  function renderCreateAlbumPreviews() {
    renderFilePreviewStrip(state.createAlbumFiles, 'afPreviewStrip', (idx) => {
      state.createAlbumFiles.splice(idx, 1);
      renderCreateAlbumPreviews();
    });
  }

  function openCreateAlbumModal() {
    $('albumModalTitle').textContent = 'Create New Album';
    $('afSubmitBtn').textContent = 'Create Album';
    $('afId').value = '';
    $('afMenuName').value = '';
    $('afTitle').value = '';
    $('afDesc').value = '';
    $('afPublished').checked = true;
    $('afCaptionPrefix').value = '';
    $('afImagesSection').hidden = false;
    state.createAlbumFiles = [];
    renderCreateAlbumPreviews();
    openModal('albumModal');
    setTimeout(() => $('afMenuName').focus(), 40);
  }

  function openEditAlbumModal(albumId) {
    const a = state.albums.find((item) => item.id === Number(albumId));
    if (!a) return;
    $('albumModalTitle').textContent = `Edit Album — ${a.menu_name}`;
    $('afSubmitBtn').textContent = 'Save Changes';
    $('afId').value = String(a.id);
    $('afMenuName').value = a.menu_name || '';
    $('afTitle').value = a.title || '';
    $('afDesc').value = a.description || '';
    $('afPublished').checked = Boolean(a.is_published);
    $('afImagesSection').hidden = true;
    openModal('albumModal');
  }

  $('albumForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('afId').value;
    const btn = $('afSubmitBtn');
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = id ? 'Saving...' : 'Creating...';

    try {
      if (id) {
        const data = await api(`/api/albums/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            menu_name: $('afMenuName').value.trim(),
            title: $('afTitle').value.trim(),
            description: $('afDesc').value.trim(),
            is_published: $('afPublished').checked
          })
        });
        toast(data.message, 'success');
        closeModal('albumModal');
        await loadAlbums();
        if (state.view === 'album-detail' && state.activeAlbumId === Number(id)) {
          await openAlbumDetailView(Number(id));
        }
      } else {
        const fd = new FormData();
        fd.append('menu_name', $('afMenuName').value.trim());
        fd.append('title', $('afTitle').value.trim());
        fd.append('description', $('afDesc').value.trim());
        fd.append('is_published', $('afPublished').checked ? '1' : '0');
        fd.append('caption_prefix', $('afCaptionPrefix').value.trim());
        state.createAlbumFiles.forEach((file) => fd.append('images', file));

        const data = await api('/api/albums', { method: 'POST', body: fd });
        toast(data.message, 'success');
        closeModal('albumModal');
        await loadAlbums();
        const created = data.album || data.year;
        if (created && created.id) {
          switchView('album-detail', created.id);
        }
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });

  function confirmDeleteAlbum(albumId) {
    const a = state.albums.find((item) => item.id === Number(albumId));
    if (!a) return;
    askConfirm(
      `Delete "${a.menu_name}"?`,
      `This will permanently delete the album "${a.menu_name}" and all ${Number(a.image_count || 0)} photo(s) inside it. Uploaded files for this album will also be removed.`,
      'Delete Album & Photos',
      async () => {
        const data = await api(`/api/albums/${a.id}`, { method: 'DELETE' });
        toast(data.message, 'success');
        await loadAlbums();
        if (state.view === 'album-detail' && state.activeAlbumId === a.id) {
          switchView('albums');
        }
      }
    );
  }

  /* ===================== UPLOAD / ADD PHOTOS MODAL ===================== */
  function openUploadModal(defaultTab = 'files', preselectAlbumId = null) {
    if (!state.albums.length) {
      toast('Please create an album first.', 'error');
      openCreateAlbumModal();
      return;
    }
    populateAlbumSelects();
    const targetId = preselectAlbumId || (state.view === 'album-detail' ? state.activeAlbumId : state.albums[0].id);
    $('upAlbumSelect').value = String(targetId);

    state.uploadFiles = [];
    $('upBaseTitle').value = '';
    $('urlFull').value = '';
    $('urlThumb').value = '';
    $('urlTitle').value = '';
    renderUploadPreviews();
    switchUploadTab(defaultTab);
    openModal('uploadModal');
  }

  function switchUploadTab(tab) {
    const isFiles = tab === 'files';
    $('tabUploadFiles').classList.toggle('active', isFiles);
    $('tabAddUrl').classList.toggle('active', !isFiles);
    $('uploadFilesForm').hidden = !isFiles;
    $('addUrlForm').hidden = isFiles;
  }

  function renderFilePreviewStrip(files, stripId, onRemove) {
    const strip = $(stripId);
    if (!files.length) {
      strip.hidden = true;
      strip.innerHTML = '';
      return;
    }
    strip.hidden = false;
    strip.innerHTML = '';
    files.forEach((file, idx) => {
      const item = document.createElement('div');
      item.className = 'preview-item';
      const img = document.createElement('img');
      img.src = URL.createObjectURL(file);
      img.alt = file.name;
      img.onload = () => URL.revokeObjectURL(img.src);
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'preview-remove';
      rm.textContent = '×';
      rm.title = `Remove ${file.name}`;
      rm.addEventListener('click', () => onRemove(idx));
      item.appendChild(img);
      item.appendChild(rm);
      strip.appendChild(item);
    });
  }

  function renderUploadPreviews() {
    renderFilePreviewStrip(state.uploadFiles, 'upPreviewStrip', (idx) => {
      state.uploadFiles.splice(idx, 1);
      renderUploadPreviews();
    });
  }

  function addFilesToArray(fileList, targetArr, max = 30) {
    const incoming = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    for (const f of incoming) {
      if (targetArr.length >= max) {
        toast(`Maximum ${max} images per upload batch.`, 'error');
        break;
      }
      targetArr.push(f);
    }
  }

  function wireDropzone(zoneId, inputId, onFiles) {
    const zone = $(zoneId);
    const input = $(inputId);
    zone.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      onFiles(input.files);
      input.value = '';
    });
    ['dragenter', 'dragover'].forEach((ev) => {
      zone.addEventListener(ev, (e) => {
        e.preventDefault();
        zone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((ev) => {
      zone.addEventListener(ev, (e) => {
        e.preventDefault();
        zone.classList.remove('dragover');
      });
    });
    zone.addEventListener('drop', (e) => {
      onFiles(e.dataTransfer.files);
    });
  }

  wireDropzone('afDropzone', 'afFiles', (files) => {
    addFilesToArray(files, state.createAlbumFiles, 30);
    renderCreateAlbumPreviews();
  });

  wireDropzone('upDropzone', 'upFileInput', (files) => {
    addFilesToArray(files, state.uploadFiles, 30);
    renderUploadPreviews();
  });

  // Quick drop directly inside Album Detail Page
  async function quickUploadToActiveAlbum(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/')).slice(0, 30);
    if (!files.length || !state.activeAlbumId) return;
    const fd = new FormData();
    fd.append('album_id', String(state.activeAlbumId));
    files.forEach((f) => fd.append('images', f));
    toast(`Uploading ${files.length} photo${files.length === 1 ? '' : 's'}...`);
    try {
      const data = await api('/api/images/upload', { method: 'POST', body: fd });
      toast(data.message, 'success');
      await loadAlbums();
      await loadAlbumDetailPhotos();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  $('qdPickBtn').addEventListener('click', () => $('qdFileInput').click());
  $('qdFileInput').addEventListener('change', (e) => {
    quickUploadToActiveAlbum(e.target.files);
    e.target.value = '';
  });
  ['dragenter', 'dragover'].forEach((ev) => {
    $('adQuickDrop').addEventListener(ev, (e) => {
      e.preventDefault();
      $('adQuickDrop').classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    $('adQuickDrop').addEventListener(ev, (e) => {
      e.preventDefault();
      $('adQuickDrop').classList.remove('dragover');
    });
  });
  $('adQuickDrop').addEventListener('drop', (e) => {
    quickUploadToActiveAlbum(e.dataTransfer.files);
  });

  $('uploadFilesForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.uploadFiles.length) {
      toast('Please select at least one image file to upload.', 'error');
      return;
    }
    const albumId = Number($('upAlbumSelect').value);
    const btn = $('upFilesSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Uploading...';

    try {
      const fd = new FormData();
      fd.append('album_id', String(albumId));
      fd.append('title', $('upBaseTitle').value.trim());
      state.uploadFiles.forEach((f) => fd.append('images', f));

      const data = await api('/api/images/upload', { method: 'POST', body: fd });
      toast(data.message, 'success');
      closeModal('uploadModal');
      await loadAlbums();
      if (state.view === 'album-detail' && state.activeAlbumId === albumId) {
        await loadAlbumDetailPhotos();
      } else if (state.view === 'all-photos') {
        await loadAllPhotos();
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Upload Photos';
    }
  });

  $('addUrlForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const albumId = Number($('upAlbumSelect').value);
    const btn = $('upUrlSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Adding...';

    try {
      const data = await api('/api/images/url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          album_id: albumId,
          image_url: $('urlFull').value.trim(),
          thumb_url: $('urlThumb').value.trim(),
          title: $('urlTitle').value.trim()
        })
      });
      toast(data.message, 'success');
      closeModal('uploadModal');
      await loadAlbums();
      if (state.view === 'album-detail' && state.activeAlbumId === albumId) {
        await loadAlbumDetailPhotos();
      } else if (state.view === 'all-photos') {
        await loadAllPhotos();
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Add Image URL';
    }
  });

  /* ===================== EDIT / DELETE IMAGE ===================== */
  function openEditImageModal(imageId, scope) {
    const list = scope === 'ad' ? state.adImages : state.apImages;
    const img = list.find((item) => item.id === Number(imageId));
    if (!img) return;
    populateAlbumSelects();
    $('eiId').value = String(img.id);
    $('eiPreview').src = img.image_url || img.thumb_url;
    $('eiTitle').value = img.title || '';
    $('eiAlbumSelect').value = String(img.album_id || img.year_id);
    $('eiSortOrder').value = String(img.sort_order || 0);
    $('eiReplaceFile').value = '';
    $('eiImageUrl').value = img.storage_type === 'external' ? img.image_url : '';
    openModal('editImageModal');
  }

  $('eiReplaceFile').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      const url = URL.createObjectURL(file);
      $('eiPreview').src = url;
      $('eiPreview').onload = () => URL.revokeObjectURL(url);
    }
  });

  $('editImageForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('eiId').value;
    const btn = $('eiSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
      const fd = new FormData();
      const targetAlbumId = Number($('eiAlbumSelect').value);
      fd.append('album_id', String(targetAlbumId));
      fd.append('title', $('eiTitle').value.trim());
      fd.append('sort_order', $('eiSortOrder').value || '0');
      const extUrl = $('eiImageUrl').value.trim();
      if (extUrl && !$('eiReplaceFile').files.length) {
        fd.append('image_url', extUrl);
      }
      if ($('eiReplaceFile').files.length) {
        fd.append('image', $('eiReplaceFile').files[0]);
      }

      const data = await api(`/api/images/${id}`, { method: 'PUT', body: fd });
      toast(data.message, 'success');
      closeModal('editImageModal');
      await loadAlbums();
      if (state.view === 'album-detail') await loadAlbumDetailPhotos();
      if (state.view === 'all-photos') await loadAllPhotos();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Changes';
    }
  });

  function confirmDeleteImage(imageId) {
    askConfirm(
      'Delete This Photo?',
      'This photograph will be permanently removed from the website and media storage.',
      'Delete Photo',
      async () => {
        const data = await api(`/api/images/${imageId}`, { method: 'DELETE' });
        toast(data.message, 'success');
        await loadAlbums();
        if (state.view === 'album-detail') await loadAlbumDetailPhotos();
        if (state.view === 'all-photos') await loadAllPhotos();
      }
    );
  }

  function confirmBulkDelete(scope) {
    const set = scope === 'ad' ? state.adSelected : state.apSelected;
    const ids = Array.from(set);
    if (!ids.length) return;
    askConfirm(
      `Delete ${ids.length} Selected Photo${ids.length === 1 ? '' : 's'}?`,
      `Are you sure you want to permanently delete ${ids.length} selected photograph${ids.length === 1 ? '' : 's'}? This cannot be undone.`,
      `Delete ${ids.length} Photo${ids.length === 1 ? '' : 's'}`,
      async () => {
        const data = await api('/api/images/bulk-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids })
        });
        toast(data.message, 'success');
        await loadAlbums();
        if (state.view === 'album-detail') await loadAlbumDetailPhotos();
        if (state.view === 'all-photos') await loadAllPhotos();
      }
    );
  }

  /* ===================== LIGHTBOX ===================== */
  function openLightbox(scope, idx) {
    state.lbList = scope === 'ad' ? state.adImages : state.apImages;
    if (!state.lbList.length) return;
    state.lbIdx = idx;
    renderLightbox();
    $('lightbox').hidden = false;
  }

  function renderLightbox() {
    const item = state.lbList[state.lbIdx];
    if (!item) return;
    const img = $('lbImg');
    img.onerror = () => {
      if (item.thumb_url && img.src !== item.thumb_url) img.src = item.thumb_url;
    };
    img.src = item.image_url || item.thumb_url;
    img.alt = item.title;
    $('lbTitle').textContent = item.title;
    $('lbSub').textContent = `${item.album_name || 'Album'} · ${item.storage_type === 'local' ? 'Local Upload' : 'Archive'} · ${state.lbIdx + 1} / ${state.lbList.length}`;
  }

  function stepLightbox(delta) {
    if (!state.lbList.length) return;
    state.lbIdx = (state.lbIdx + delta + state.lbList.length) % state.lbList.length;
    renderLightbox();
  }

  /* ===================== GLOBAL EVENT DELEGATION ===================== */
  document.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-main-tab]');
    if (tabBtn) {
      switchMainTab(tabBtn.dataset.mainTab);
      return;
    }

    const closeTarget = e.target.closest('[data-close]');
    if (closeTarget) {
      closeModal(closeTarget.dataset.close);
      return;
    }

    const openAlbumEl = e.target.closest('[data-open-album]');
    if (openAlbumEl) {
      switchView('album-detail', openAlbumEl.dataset.openAlbum);
      return;
    }

    const editAlbumEl = e.target.closest('[data-edit-album]');
    if (editAlbumEl) {
      openEditAlbumModal(editAlbumEl.dataset.editAlbum);
      return;
    }

    const delAlbumEl = e.target.closest('[data-delete-album]');
    if (delAlbumEl) {
      confirmDeleteAlbum(delAlbumEl.dataset.deleteAlbum);
      return;
    }

    const editImgEl = e.target.closest('[data-edit-image]');
    if (editImgEl) {
      openEditImageModal(editImgEl.dataset.editImage, editImgEl.dataset.scope);
      return;
    }

    const delImgEl = e.target.closest('[data-delete-image]');
    if (delImgEl) {
      confirmDeleteImage(delImgEl.dataset.deleteImage);
      return;
    }

    const lbTrigger = e.target.closest('[data-lb-scope]');
    if (lbTrigger && !e.target.closest('.pc-check')) {
      openLightbox(lbTrigger.dataset.lbScope, Number(lbTrigger.dataset.lbIdx));
    }
  });

  document.addEventListener('change', (e) => {
    const chk = e.target.closest('[data-select-id]');
    if (!chk) return;
    const scope = chk.dataset.selectScope;
    const id = Number(chk.dataset.selectId);
    const set = scope === 'ad' ? state.adSelected : state.apSelected;
    const card = chk.closest('.photo-card');
    if (chk.checked) {
      set.add(id);
      if (card) card.classList.add('selected');
    } else {
      set.delete(id);
      if (card) card.classList.remove('selected');
    }
    updateBulkButtons(scope);
  });

  function wireSelectAll(boxId, gridId, scope) {
    $(boxId).addEventListener('change', (e) => {
      const checked = e.target.checked;
      const set = scope === 'ad' ? state.adSelected : state.apSelected;
      set.clear();
      $(gridId).querySelectorAll('.pc-check').forEach((c) => {
        c.checked = checked;
        const card = c.closest('.photo-card');
        if (checked) {
          set.add(Number(c.dataset.selectId));
          if (card) card.classList.add('selected');
        } else if (card) {
          card.classList.remove('selected');
        }
      });
      updateBulkButtons(scope);
    });
  }
  wireSelectAll('adSelectAll', 'adPhotoGrid', 'ad');
  wireSelectAll('apSelectAll', 'apPhotoGrid', 'ap');

  // Navigation & Toolbar bindings
  $('navAlbums').addEventListener('click', () => switchView('albums'));
  $('navAllPhotos').addEventListener('click', () => switchView('all-photos'));
  $('backToAlbumsBtn').addEventListener('click', () => switchView('albums'));
  $('topNewAlbumBtn').addEventListener('click', openCreateAlbumModal);
  $('sbNewAlbumBtn').addEventListener('click', openCreateAlbumModal);
  $('emptyNewAlbumBtn').addEventListener('click', openCreateAlbumModal);
  $('topUploadBtn').addEventListener('click', () => openUploadModal('files'));
  $('adUploadBtn').addEventListener('click', () => openUploadModal('files', state.activeAlbumId));
  $('adEmptyUploadBtn').addEventListener('click', () => openUploadModal('files', state.activeAlbumId));
  $('adUrlBtn').addEventListener('click', () => openUploadModal('url', state.activeAlbumId));
  $('adEditAlbumBtn').addEventListener('click', () => openEditAlbumModal(state.activeAlbumId));
  $('adDeleteAlbumBtn').addEventListener('click', () => confirmDeleteAlbum(state.activeAlbumId));
  $('adBulkDeleteBtn').addEventListener('click', () => confirmBulkDelete('ad'));
  $('apBulkDeleteBtn').addEventListener('click', () => confirmBulkDelete('ap'));

  $('tabUploadFiles').addEventListener('click', () => switchUploadTab('files'));
  $('tabAddUrl').addEventListener('click', () => switchUploadTab('url'));

  $('albumSearch').addEventListener('input', renderAlbumsGrid);
  $('albumStatusFilter').addEventListener('change', renderAlbumsGrid);

  let adTimer = null;
  $('adSearch').addEventListener('input', () => {
    clearTimeout(adTimer);
    adTimer = setTimeout(() => {
      state.adSearch = $('adSearch').value.trim();
      state.adPage = 1;
      loadAlbumDetailPhotos();
    }, 260);
  });

  $('adPrevBtn').addEventListener('click', () => {
    if (state.adPage > 1) { state.adPage -= 1; loadAlbumDetailPhotos(); }
  });
  $('adNextBtn').addEventListener('click', () => {
    if (state.adPage < state.adPagination.totalPages) { state.adPage += 1; loadAlbumDetailPhotos(); }
  });

  let apTimer = null;
  $('apSearch').addEventListener('input', () => {
    clearTimeout(apTimer);
    apTimer = setTimeout(() => {
      state.apSearch = $('apSearch').value.trim();
      state.apPage = 1;
      loadAllPhotos();
    }, 260);
  });
  $('apAlbumFilter').addEventListener('change', () => {
    state.apAlbumId = $('apAlbumFilter').value;
    state.apPage = 1;
    loadAllPhotos();
  });
  $('apPrevBtn').addEventListener('click', () => {
    if (state.apPage > 1) { state.apPage -= 1; loadAllPhotos(); }
  });
  $('apNextBtn').addEventListener('click', () => {
    if (state.apPage < state.apPagination.totalPages) { state.apPage += 1; loadAllPhotos(); }
  });

  // Confirm modal OK
  $('confirmOkBtn').addEventListener('click', async () => {
    const fn = state.confirmCallback;
    closeModal('confirmModal');
    state.confirmCallback = null;
    if (!fn) return;
    try {
      await fn();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Password Change
  $('openPwModalBtn').addEventListener('click', () => {
    $('pwForm').reset();
    openModal('pwModal');
  });
  $('pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cur = $('pwCurrent').value;
    const nw = $('pwNew').value;
    const cf = $('pwConfirm').value;
    if (nw !== cf) {
      toast('New passwords do not match.', 'error');
      return;
    }
    const btn = $('pwSubmitBtn');
    btn.disabled = true;
    try {
      const data = await api('/api/auth/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: cur, newPassword: nw })
      });
      toast(data.message, 'success');
      closeModal('pwModal');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  // Logout
  $('logoutBtn').addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch (_) {}
    window.location.replace('/admin/login');
  });

  // Lightbox Controls & Keyboard
  $('lbClose').addEventListener('click', () => { $('lightbox').hidden = true; });
  $('lbPrev').addEventListener('click', () => stepLightbox(-1));
  $('lbNext').addEventListener('click', () => stepLightbox(1));
  $('lightbox').addEventListener('click', (e) => {
    if (e.target === $('lightbox')) $('lightbox').hidden = true;
  });

  document.addEventListener('keydown', (e) => {
    if (!$('lightbox').hidden) {
      if (e.key === 'Escape') $('lightbox').hidden = true;
      if (e.key === 'ArrowLeft') stepLightbox(-1);
      if (e.key === 'ArrowRight') stepLightbox(1);
    } else if (e.key === 'Escape') {
      ['albumModal', 'uploadModal', 'editImageModal', 'poetEdModal', 'poetModal', 'blogModal', 'pwModal', 'confirmModal'].forEach(closeModal);
    }
  });

  // Mobile Menu
  $('menuBtn').addEventListener('click', () => {
    $('sidebar').classList.toggle('open');
    $('sbOverlay').classList.toggle('open');
  });
  $('sbOverlay').addEventListener('click', closeSidebarMobile);

  boot();
})();
