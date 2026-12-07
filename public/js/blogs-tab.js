/* Tab 3: Blogs CRUD Controller */
(function () {
  const { $, esc, toast, api, openModal, closeModal, askConfirm, closeSidebarMobile, setHeading } = window.AdminApp;

  const bState = {
    blogs: [],
    stats: {},
    category: 'all'
  };

  async function load() {
    const data = await api('/api/blogs');
    bState.blogs = data.blogs || [];
    bState.stats = data.stats || {};
    renderStats();
    renderSidebarCategories();
    renderBlogsGrid();
  }

  function renderStats() {
    const s = bState.stats;
    const total = Number(s.total_blogs || 0);
    $('statBlogsTotal').textContent = total;
    $('statBlogsPub').textContent = Number(s.published_blogs || 0);
    $('statBlogsFeatured').textContent = Number(s.featured_blogs || 0);
    $('tabBlogsCount').textContent = total;
    $('sbTabBlogsCount').textContent = total;
  }

  function renderSidebarCategories() {
    const ul = $('sbBlogCatList');
    const counts = { all: bState.blogs.length };
    bState.blogs.forEach((b) => {
      const c = b.category || 'Event Highlights';
      counts[c] = (counts[c] || 0) + 1;
    });
    const cats = ['all', ...Object.keys(counts).filter((k) => k !== 'all')];
    ul.innerHTML = cats
      .map((c) => {
        const active = bState.category === c ? ' active' : '';
        const label = c === 'all' ? 'All Blogs' : c;
        return `<li>
          <button type="button" class="sb-link${active}" data-blog-cat="${esc(c)}">
            <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(label)}</span>
            <span class="sb-pill">${counts[c]}</span>
          </button>
        </li>`;
      })
      .join('');
  }

  function renderBlogsGrid() {
    const q = ($('blogSearch').value || '').trim().toLowerCase();
    const cat = $('blogCatFilter').value;
    const filtered = bState.blogs.filter((b) => {
      if (cat !== 'all' && b.category !== cat) return false;
      if (!q) return true;
      return (
        String(b.title || '').toLowerCase().includes(q) ||
        String(b.excerpt || '').toLowerCase().includes(q) ||
        String(b.category || '').toLowerCase().includes(q) ||
        String(b.author || '').toLowerCase().includes(q)
      );
    });

    $('blogsSummary').textContent = `Showing ${filtered.length} of ${bState.blogs.length} blog article${bState.blogs.length === 1 ? '' : 's'}`;
    const grid = $('blogsAdminGrid');
    const empty = $('blogsAdminEmpty');

    if (!filtered.length) {
      grid.innerHTML = '';
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    grid.innerHTML = filtered
      .map((b) => {
        const coverHtml = b.cover_url
          ? `<img src="${esc(b.cover_url)}" alt="${esc(b.title)}" loading="lazy">`
          : `<div class="yc-placeholder" style="font-size:18px;padding:16px">No Cover</div>`;
        const stCls = b.is_published ? 'pub' : 'draft';
        const stTxt = b.is_published ? 'Published' : 'Draft';
        const homeTag = b.featured_home ? '<span class="ba-home-tag">Homepage News</span>' : '';
        return `
          <article class="blog-admin-card">
            <div class="ba-cover">
              ${coverHtml}
              <span class="ba-cat">${esc(b.category)}</span>
              <span class="yc-status ${stCls}">${stTxt}</span>
              ${homeTag}
            </div>
            <div class="ba-body">
              <div class="ba-meta">${esc(b.published_date)} · ${esc(b.author)} · ${esc(b.read_time)}</div>
              <h3>${esc(b.title)}</h3>
              <p>${esc(b.excerpt)}</p>
              <div class="ba-actions">
                <button type="button" class="btn btn-navy btn-sm btn-edit" data-edit-blog="${b.id}">Edit Blog</button>
                <button type="button" class="btn btn-danger-soft btn-sm" data-delete-blog="${b.id}">Delete</button>
              </div>
            </div>
          </article>`;
      })
      .join('');
  }

  function openCreateBlogModal() {
    $('blogModalTitle').textContent = 'Create New Blog';
    $('bfSubmitBtn').textContent = 'Publish Blog';
    $('bfId').value = '';
    $('bfTitle').value = '';
    $('bfCategory').value = 'Event Highlights';
    const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
    $('bfDate').value = today;
    $('bfAuthor').value = 'Organizing Committee';
    $('bfReadTime').value = '5 min read';
    $('bfCoverFile').value = '';
    $('bfCoverUrl').value = '';
    $('bfCaption').value = '';
    $('bfExcerpt').value = '';
    $('bfLead').value = '';
    $('bfBody').value = '';
    $('bfQuote').value = '';
    $('bfQuoteBy').value = '';
    $('bfHighlights').value = '';
    $('bfTags').value = '';
    $('bfOrder').value = '0';
    $('bfPublished').checked = true;
    $('bfFeatured').checked = false;
    $('bfPreviewWrap').hidden = true;
    openModal('blogModal');
    setTimeout(() => $('bfTitle').focus(), 40);
  }

  function openEditBlogModal(blogId) {
    const b = bState.blogs.find((x) => x.id === Number(blogId));
    if (!b) return;
    $('blogModalTitle').textContent = 'Edit Blog Article';
    $('bfSubmitBtn').textContent = 'Save Changes';
    $('bfId').value = String(b.id);
    $('bfTitle').value = b.title || '';
    $('bfCategory').value = b.category || 'Event Highlights';
    $('bfDate').value = b.published_date || '';
    $('bfAuthor').value = b.author || '';
    $('bfReadTime').value = b.read_time || '5 min read';
    $('bfCoverFile').value = '';
    $('bfCoverUrl').value = b.storage_type === 'external' ? (b.cover_url || '') : '';
    $('bfCaption').value = b.caption || '';
    $('bfExcerpt').value = b.excerpt || '';
    $('bfLead').value = b.lead || '';
    $('bfBody').value = b.body_text || '';
    $('bfQuote').value = b.quote || '';
    $('bfQuoteBy').value = b.quote_by || '';
    $('bfHighlights').value = (b.highlights || []).join('\n');
    $('bfTags').value = (b.tags || []).join(', ');
    $('bfOrder').value = String(b.sort_order || 0);
    $('bfPublished').checked = Boolean(b.is_published);
    $('bfFeatured').checked = Boolean(b.featured_home);
    if (b.cover_url) {
      $('bfPreview').src = b.cover_url;
      $('bfPreviewWrap').hidden = false;
    } else {
      $('bfPreviewWrap').hidden = true;
    }
    openModal('blogModal');
  }

  $('bfCoverFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) {
      const u = URL.createObjectURL(f);
      $('bfPreview').src = u;
      $('bfPreviewWrap').hidden = false;
      $('bfPreview').onload = () => URL.revokeObjectURL(u);
    }
  });

  $('blogForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('bfId').value;
    const btn = $('bfSubmitBtn');
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = id ? 'Saving...' : 'Publishing...';

    try {
      const fd = new FormData();
      fd.append('title', $('bfTitle').value.trim());
      fd.append('category', $('bfCategory').value);
      fd.append('published_date', $('bfDate').value.trim());
      fd.append('author', $('bfAuthor').value.trim() || 'Editorial Desk');
      fd.append('read_time', $('bfReadTime').value.trim() || '5 min read');
      fd.append('caption', $('bfCaption').value.trim());
      fd.append('excerpt', $('bfExcerpt').value.trim());
      fd.append('lead', $('bfLead').value.trim());
      fd.append('body_text', $('bfBody').value);
      fd.append('quote', $('bfQuote').value.trim());
      fd.append('quote_by', $('bfQuoteBy').value.trim());
      fd.append('highlights', $('bfHighlights').value);
      fd.append('tags', $('bfTags').value);
      fd.append('sort_order', $('bfOrder').value || '0');
      fd.append('is_published', $('bfPublished').checked ? '1' : '0');
      fd.append('featured_home', $('bfFeatured').checked ? '1' : '0');
      if ($('bfCoverFile').files.length) {
        fd.append('cover', $('bfCoverFile').files[0]);
      } else if ($('bfCoverUrl').value.trim()) {
        fd.append('cover_url', $('bfCoverUrl').value.trim());
      }

      const data = await api(id ? `/api/blogs/${id}` : '/api/blogs', {
        method: id ? 'PUT' : 'POST',
        body: fd
      });
      toast(data.message, 'success');
      closeModal('blogModal');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });

  function confirmDeleteBlog(blogId) {
    const b = bState.blogs.find((x) => x.id === Number(blogId));
    if (!b) return;
    askConfirm(
      'Delete Blog Post?',
      `Permanently delete "${b.title}" from the website and database?`,
      'Delete Blog',
      async () => {
        const data = await api(`/api/blogs/${b.id}`, { method: 'DELETE' });
        toast(data.message, 'success');
        await load();
      }
    );
  }

  /* ---- Events ---- */
  document.addEventListener('click', (e) => {
    const catBtn = e.target.closest('[data-blog-cat]');
    if (catBtn) {
      bState.category = catBtn.dataset.blogCat;
      $('blogCatFilter').value = bState.category;
      renderSidebarCategories();
      renderBlogsGrid();
      closeSidebarMobile();
      return;
    }
    const editB = e.target.closest('[data-edit-blog]');
    if (editB) { openEditBlogModal(editB.dataset.editBlog); return; }
    const delB = e.target.closest('[data-delete-blog]');
    if (delB) { confirmDeleteBlog(delB.dataset.deleteBlog); return; }
  });

  $('topNewBlogBtn').addEventListener('click', openCreateBlogModal);
  $('sbNewBlogBtn').addEventListener('click', openCreateBlogModal);
  $('emptyNewBlogBtn').addEventListener('click', openCreateBlogModal);
  $('blogSearch').addEventListener('input', renderBlogsGrid);
  $('blogCatFilter').addEventListener('change', () => {
    bState.category = $('blogCatFilter').value;
    renderSidebarCategories();
    renderBlogsGrid();
  });

  window.BlogsTab = {
    load,
    activate() {
      setHeading('Dashboard / Blogs', 'Blog Articles');
      renderSidebarCategories();
      renderBlogsGrid();
    }
  };
})();
