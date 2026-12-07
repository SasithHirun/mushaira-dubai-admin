/* Shared live sync between Mushaira Dubai Content Admin Portal (Node.js + MySQL) and v2 website */
(function (win, doc) {
  var API_BASE = (win.MUSHAIRA_GALLERY_API || '').replace(/\/+$/, '');

  function fetchJson(path) {
    var sep = path.indexOf('?') === -1 ? '?' : '&';
    var opts = { cache: 'no-store' };
    if (API_BASE) opts.mode = 'cors';
    return fetch(API_BASE + path + sep + '_ts=' + Date.now(), opts).then(function (res) {
      if (!res.ok) throw new Error('API HTTP ' + res.status);
      return res.json();
    });
  }

  function findMegaMenuByHref(hrefPart) {
    var items = doc.querySelectorAll('#sec-header .has-sub');
    for (var i = 0; i < items.length; i++) {
      var link = items[i].querySelector('a.dd');
      if (link && link.getAttribute('href') && link.getAttribute('href').indexOf(hrefPart) !== -1) {
        return items[i].querySelector('ul.sub.mega');
      }
    }
    return null;
  }

  function syncHeaderMenu(albums) {
    if (!Array.isArray(albums) || !albums.length) return;
    var ul = findMegaMenuByHref('gallery.html');
    if (!ul) return;

    var isGalleryPage = /gallery\.html$/i.test(win.location.pathname || '');
    var qs = isGalleryPage ? new URLSearchParams(win.location.search) : null;
    var activeKey = qs ? (qs.get('album') || qs.get('year')) : null;

    var frag = doc.createDocumentFragment();
    var head = doc.createElement('li');
    head.className = 'sub-head';
    head.innerHTML = '<span>Photo Gallery Albums</span><a href="gallery.html">All Photos &rarr;</a>';
    frag.appendChild(head);

    albums.forEach(function (a) {
      var slug = String(a.slug !== undefined ? a.slug : (a.year !== undefined ? a.year : a));
      var label = String(a.menu_name || (a.year ? 'Gallery ' + a.year : slug));
      var li = doc.createElement('li');
      var link = doc.createElement('a');
      link.href = 'gallery.html?album=' + encodeURIComponent(slug);
      link.textContent = label;
      if (activeKey && (activeKey === slug || (a.year && activeKey === String(a.year)))) {
        link.setAttribute('aria-current', 'page');
      }
      li.appendChild(link);
      frag.appendChild(li);
    });

    ul.innerHTML = '';
    ul.appendChild(frag);
  }

  function syncPoetsMenu(editions) {
    if (!Array.isArray(editions) || !editions.length) return;
    var ul = findMegaMenuByHref('poets.html');
    if (!ul) return;

    var isPoetsPage = /poets\.html$/i.test(win.location.pathname || '');
    var qs = isPoetsPage ? new URLSearchParams(win.location.search) : null;
    var activeKey = qs ? (qs.get('edition') || qs.get('year')) : null;

    var frag = doc.createDocumentFragment();
    var head = doc.createElement('li');
    head.className = 'sub-head';
    head.innerHTML = '<span>Poets by Edition</span><a href="poets.html?year=all">All Editions &rarr;</a>';
    frag.appendChild(head);

    editions.forEach(function (e) {
      var slug = String(e.slug !== undefined ? e.slug : (e.year !== undefined ? e.year : e));
      var label = String(e.menu_name || (e.year ? 'Poets ' + e.year : slug));
      var li = doc.createElement('li');
      var link = doc.createElement('a');
      link.href = 'poets.html?edition=' + encodeURIComponent(slug);
      link.textContent = label;
      if (activeKey && (activeKey === slug || (e.year && activeKey === String(e.year)))) {
        link.setAttribute('aria-current', 'page');
      }
      li.appendChild(link);
      frag.appendChild(li);
    });

    ul.innerHTML = '';
    ul.appendChild(frag);
  }

  var albumsPromise = null;
  var poetsPromise = null;
  var blogsPromise = null;

  function fetchAlbums() {
    if (!albumsPromise) {
      albumsPromise = fetchJson('/api/public/gallery/albums').then(function (data) {
        return Array.isArray(data.albums) ? data.albums : (Array.isArray(data.years) ? data.years : []);
      });
    }
    return albumsPromise;
  }

  function fetchGallery(albumKey) {
    var qs = albumKey ? '?album=' + encodeURIComponent(albumKey) : '';
    return fetchJson('/api/public/gallery' + qs);
  }

  function fetchPoets() {
    if (!poetsPromise) {
      poetsPromise = fetchJson('/api/public/poets');
    }
    return poetsPromise;
  }

  function fetchBlogs(key) {
    if (key) return fetchJson('/api/public/blogs/' + encodeURIComponent(key));
    if (!blogsPromise) {
      blogsPromise = fetchJson('/api/public/blogs');
    }
    return blogsPromise;
  }

  function bootHeaderSync() {
    fetchAlbums()
      .then(function (albums) {
        syncHeaderMenu(albums);
        try {
          win.dispatchEvent(new CustomEvent('mushaira:gallery-albums-loaded', { detail: { albums: albums } }));
        } catch (_) {}
      })
      .catch(function () {});

    fetchPoets()
      .then(function (data) {
        if (data && Array.isArray(data.editions)) {
          syncPoetsMenu(data.editions);
          try {
            win.dispatchEvent(new CustomEvent('mushaira:poets-loaded', { detail: data }));
          } catch (_) {}
        }
      })
      .catch(function () {});
  }

  win.MushairaGallerySync = {
    apiBase: API_BASE,
    fetchAlbums: fetchAlbums,
    fetchYears: fetchAlbums,
    fetchGallery: fetchGallery,
    fetchPoets: fetchPoets,
    fetchBlogs: fetchBlogs,
    syncHeaderMenu: syncHeaderMenu,
    syncPoetsMenu: syncPoetsMenu
  };

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', bootHeaderSync);
  } else {
    bootHeaderSync();
  }
})(window, document);
