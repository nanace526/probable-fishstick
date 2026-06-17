/* ===== 全局状态 ===== */
let editMode = false;
let currentSlide = 0;
let carouselInterval;

function initFestivalCard() {
  const card = document.querySelector('.festival-promo-card');
  if (!card) return;

  card.addEventListener('click', () => {
    if (editMode) return;
    const href = card.dataset.href;
    if (href) {
      location.href = href;
    }
  });
}

/* ===== IndexedDB 存储（替代 localStorage，支持更大容量） ===== */
const DB_NAME = 'zmlz_db';
const DB_VERSION = 1;

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('texts')) db.createObjectStore('texts', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('gallery')) db.createObjectStore('gallery', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('guestbook')) db.createObjectStore('guestbook', { keyPath: 'key' });
    };
  });
}

async function dbSet(store, key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const st = tx.objectStore(store);
    const req = st.put({ key, value, updated: Date.now() });
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function dbGet(store, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const st = tx.objectStore(store);
    const req = st.get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : undefined);
    req.onerror = () => reject(req.error);
  });
}

async function dbGetAll(store) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const st = tx.objectStore(store);
    const req = st.getAll();
    req.onsuccess = () => {
      const result = {};
      req.result.forEach(item => { result[item.key] = item.value; });
      resolve(result);
    };
    req.onerror = () => reject(req.error);
  });
}

async function dbDelete(store, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const st = tx.objectStore(store);
    const req = st.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function dbClearByPrefix(store, prefix) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const st = tx.objectStore(store);
    const req = st.openCursor();
    req.onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        if (cursor.key.startsWith(prefix)) cursor.delete();
        cursor.continue();
      } else {
        resolve();
      }
    };
    req.onerror = () => reject(req.error);
  });
}

// 从 localStorage 迁移旧数据到 IndexedDB（兼容一次）
async function migrateFromLocalStorage() {
  if (localStorage.getItem('zmlz_migrated')) return;
  try {
    const savedImages = JSON.parse(localStorage.getItem('zmlz_savedImages') || '{}');
    for (const [k, v] of Object.entries(savedImages)) await dbSet('images', k, v);
  } catch (e) {}
  try {
    const savedTexts = JSON.parse(localStorage.getItem('zmlz_savedTexts') || '{}');
    for (const [k, v] of Object.entries(savedTexts)) await dbSet('texts', k, v);
  } catch (e) {}
  try {
    const savedGallery = JSON.parse(localStorage.getItem('zmlz_savedGallery') || '{}');
    for (const [k, v] of Object.entries(savedGallery)) await dbSet('gallery', k, v);
  } catch (e) {}
  try {
    const msgs = JSON.parse(localStorage.getItem('zmlz_guestbook') || '[]');
    await dbSet('guestbook', 'messages', msgs);
  } catch (e) {}
  try {
    const bookings = JSON.parse(localStorage.getItem('zmlz_bookings') || '[]');
    await dbSet('guestbook', 'bookings', bookings);
  } catch (e) {}
  localStorage.setItem('zmlz_migrated', '1');
}

/* ===== 初始化 ===== */
document.addEventListener('DOMContentLoaded', async () => {
  await migrateFromLocalStorage();
  initNav();
  initCarousel();
  initMap();
  initFestivalCard();
  initEditMode();
  initGuestbook();
  initBooking();
  loadSavedContent();
});

/* ===== 导航高亮 ===== */
function initNav() {
  const links = document.querySelectorAll('.nav-links a');
  const current = location.pathname.split('/').pop() || 'index.html';
  links.forEach(a => {
    const href = a.getAttribute('href');
    if (href === current || (current === '' && href === 'index.html')) {
      a.classList.add('active');
    }
  });
}

/* ===== 轮播图 ===== */
function initCarousel() {
  const track = document.querySelector('.carousel-track');
  if (!track) return;
  const slides = track.children;
  const dotsContainer = document.querySelector('.carousel-dots');
  if (!dotsContainer || slides.length === 0) return;

  // 创建圆点
  dotsContainer.innerHTML = '';
  Array.from(slides).forEach((_, i) => {
    const dot = document.createElement('span');
    dot.className = 'dot' + (i === 0 ? ' active' : '');
    dot.addEventListener('click', () => goToSlide(i));
    dotsContainer.appendChild(dot);
  });

  goToSlide(0);
  startCarousel();

  const carousel = document.querySelector('.carousel');
  if (carousel) {
    carousel.addEventListener('mouseenter', stopCarousel);
    carousel.addEventListener('mouseleave', startCarousel);
  }

  // 左右翻页按钮
  const prevBtn = document.querySelector('.carousel-nav.prev');
  const nextBtn = document.querySelector('.carousel-nav.next');
  if (prevBtn) prevBtn.addEventListener('click', prevSlide);
  if (nextBtn) nextBtn.addEventListener('click', nextSlide);
}

function goToSlide(index) {
  const track = document.querySelector('.carousel-track');
  if (!track) return;
  const slides = document.querySelectorAll('.carousel-slide');
  if (!slides.length) return;
  currentSlide = index;
  track.style.transform = `translateX(-${index * 100}%)`;
  document.querySelectorAll('.dot').forEach((d, i) => {
    d.classList.toggle('active', i === index);
  });
}

function nextSlide() {
  const slides = document.querySelectorAll('.carousel-slide');
  if (!slides.length) return;
  goToSlide((currentSlide + 1) % slides.length);
}

function prevSlide() {
  const slides = document.querySelectorAll('.carousel-slide');
  if (!slides.length) return;
  goToSlide((currentSlide - 1 + slides.length) % slides.length);
}

function startCarousel() {
  stopCarousel();
  carouselInterval = setInterval(nextSlide, 4000);
}

function stopCarousel() {
  clearInterval(carouselInterval);
}

/* ===== 地图交互 ===== */
function initMap() {
  const container = document.getElementById('mapContainer');
  if (!container) return;

  const layers = {};
  const labels = {};
  const regionNames = {
    luxian: '泸县',
    longmatai: '龙马潭区',
    jiangyang: '江阳区',
    naxi: '纳溪区',
    hejiang: '合江县',
    xuyong: '叙永县',
    gulin: '古蔺县'
  };

  document.querySelectorAll('.map-layer').forEach(layer => {
    layers[layer.dataset.area] = layer;
  });

  // 创建标签元素
  const tooltip = document.createElement('div');
  tooltip.className = 'map-tooltip';
  tooltip.style.display = 'none';
  container.appendChild(tooltip);

  // 区域边界 [left%, top%, right%, bottom%] —— 精确匹配地图上的实际区域
  const regions = [
    { area: 'luxian', bounds: [0.26, 0.02, 0.55, 0.18], center: [0.40, 0.10] },
    { area: 'longmatai', bounds: [0.20, 0.16, 0.42, 0.30], center: [0.31, 0.23] },
    { area: 'jiangyang', bounds: [0.22, 0.28, 0.45, 0.44], center: [0.33, 0.36] },
    { area: 'naxi', bounds: [0.20, 0.42, 0.40, 0.56], center: [0.30, 0.49] },
    { area: 'hejiang', bounds: [0.50, 0.25, 0.82, 0.55], center: [0.66, 0.40] },
    { area: 'xuyong', bounds: [0.32, 0.55, 0.52, 0.75], center: [0.42, 0.65] },
    { area: 'gulin', bounds: [0.50, 0.70, 0.85, 0.98], center: [0.67, 0.84] },
  ];

  let activeArea = null;

  function clearActive() {
    if (activeArea && layers[activeArea]) {
      layers[activeArea].classList.remove('active');
      layers[activeArea].style.zIndex = '';
    }
    activeArea = null;
    tooltip.style.display = 'none';
  }

  function updateHover(clientX, clientY) {
    const rect = container.getBoundingClientRect();
    const x = (clientX - rect.left) / rect.width;
    const y = (clientY - rect.top) / rect.height;

    if (x < 0 || x > 1 || y < 0 || y > 1) {
      clearActive();
      return;
    }

    let found = null;
    let foundRegion = null;
    for (const r of regions) {
      const [l, t, rt, b] = r.bounds;
      if (x >= l && x <= rt && y >= t && y <= b) {
        found = r.area;
        foundRegion = r;
        break;
      }
    }

    if (found !== activeArea) {
      clearActive();
      activeArea = found;
      if (activeArea && layers[activeArea]) {
        layers[activeArea].classList.add('active');
        layers[activeArea].style.zIndex = '30';
      }
    }

    if (activeArea && foundRegion) {
      const centerX = foundRegion.center[0] * rect.width;
      const centerY = foundRegion.center[1] * rect.height;
      tooltip.textContent = regionNames[activeArea] || activeArea;
      tooltip.style.left = (centerX + 20) + 'px';
      tooltip.style.top = (centerY - 15) + 'px';
      tooltip.style.display = 'block';
    }
  }

  container.addEventListener('mousemove', (e) => updateHover(e.clientX, e.clientY));
  container.addEventListener('mouseleave', clearActive);

  container.addEventListener('click', (e) => {
    const rect = container.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;

    for (const r of regions) {
      const [l, t, rt, b] = r.bounds;
      if (x >= l && x <= rt && y >= t && y <= b) {
        const layer = layers[r.area];
        if (layer && layer.dataset.href) {
          location.href = layer.dataset.href;
        }
        break;
      }
    }
  });
}

/* ===== 编辑模式 ===== */
function initEditMode() {
  const toggleBtn = document.getElementById('editToggle');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      toggleEditMode();
    });
  }

  const toggleBtnFixed = document.getElementById('editToggleFixed');
  if (toggleBtnFixed) {
    toggleBtnFixed.addEventListener('click', (e) => {
      e.preventDefault();
      toggleEditMode();
    });
  }

  const saveBtn = document.getElementById('saveEdit');
  if (saveBtn) saveBtn.addEventListener('click', saveAllChanges);

  const exitBtn = document.getElementById('exitEdit');
  if (exitBtn) exitBtn.addEventListener('click', exitEditMode);
}

function toggleEditMode() {
  editMode = !editMode;
  document.body.classList.toggle('edit-mode', editMode);
  setupEditableElements();
}

function exitEditMode() {
  editMode = false;
  document.body.classList.remove('edit-mode');
  removeEditableElements();
}

function setupEditableElements() {
  if (!editMode) return;

  // 文字区域可编辑
  document.querySelectorAll('.editable-text, .card-body h3, .card-body p, .section-desc, .detail-text, .culture-text p, .culture-text h3, .district-hero h1, .district-hero p, .district-intro-card p, .district-card .overlay h3, .district-card .overlay p').forEach(el => {
    el.setAttribute('contenteditable', 'true');
  });

  // 图片添加替换按钮
  document.querySelectorAll('img:not(.map-base):not(.nav-icon)').forEach(img => {
    let wrap = img.parentElement;
    if (!wrap.classList.contains('img-wrap')) {
      wrap = document.createElement('span');
      wrap.className = 'img-wrap';
      img.parentNode.insertBefore(wrap, img);
      wrap.appendChild(img);
    }
    let btn = wrap.querySelector('.img-edit-btn');
    if (!btn) {
      btn = document.createElement('span');
      btn.className = 'img-edit-btn';
      btn.textContent = '✏️';
      btn.title = '更换图片';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        replaceImage(img);
      });
      wrap.appendChild(btn);
    }
  });

  // 在编辑模式下禁用链接跳转
  document.querySelectorAll('.district-card, .culture-item').forEach(card => {
    if (card.tagName === 'A') {
      card.dataset.originalHref = card.href;
      card.removeAttribute('href');
    }
  });
}

function removeEditableElements() {
  document.querySelectorAll('[contenteditable="true"]').forEach(el => {
    el.removeAttribute('contenteditable');
  });
  
  // 恢复链接
  document.querySelectorAll('.district-card, .culture-item').forEach(card => {
    if (card.dataset.originalHref) {
      card.href = card.dataset.originalHref;
      card.removeAttribute('data-original-href');
    }
  });
}

function replaceImage(img) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => {
    const file = input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      // 立即更新图片显示
      img.src = reader.result;
      img.dataset.edited = 'true';
      // 强制浏览器重新渲染图片
      img.style.display = 'none';
      img.offsetHeight; // 触发重排
      img.style.display = '';
    };
    reader.readAsDataURL(file);
  };
  input.click();
}

// 额外保存钩子（供详情页等注册自定义保存逻辑）
const extraSavers = [];
function registerExtraSave(fn) {
  extraSavers.push(fn);
}

async function saveAllChanges() {
  const pageKey = getPageStorageKey();

  // 保存被修改的图片（优先 data-area，其次 alt，最后 DOM 路径）
  const imagePromises = [];
  document.querySelectorAll('img[data-edited="true"]').forEach((img, i) => {
    const key = img.dataset.area || img.alt || getElementPath(img) || `img_${i}`;
    console.log('[saveAllChanges] 保存图片:', pageKey + '::' + key, '大小:', Math.round(img.src.length / 1024) + 'KB');
    imagePromises.push(dbSet('images', pageKey + '::' + key, img.src));
  });

  // 保存文字内容
  const textPromises = [];
  document.querySelectorAll('[contenteditable="true"]').forEach((el, i) => {
    const key = getElementPath(el) || `text_${i}`;
    textPromises.push(dbSet('texts', pageKey + '::' + key, el.innerHTML));
  });

  try {
    await Promise.all([...imagePromises, ...textPromises]);
    // 执行额外的保存逻辑
    for (const fn of extraSavers) {
      await fn();
    }
    
    // 清除编辑标记，表示已保存
    document.querySelectorAll('img[data-edited="true"]').forEach(img => {
      img.removeAttribute('data-edited');
    });
    
    // 显示保存成功提示（不刷新页面）
    const banner = document.querySelector('.edit-banner');
    if (banner) {
      banner.textContent = '保存成功！更改已生效。';
      banner.style.background = '#4CAF50';
      setTimeout(() => {
        banner.textContent = '正在编辑模式，点击图片或文字即可修改';
        banner.style.background = '';
      }, 2000);
    }
  } catch (e) {
    console.error('保存失败:', e);
    alert('保存失败：' + e.message + '\n\n建议方案：\n1. 压缩图片后再上传\n2. 减少同时修改的图片数量\n3. 使用更小尺寸的图片');
  }
}

function getPageStorageKey() {
  const page = location.pathname.split('/').pop() || 'index.html';
  const params = new URLSearchParams(location.search);
  const id = params.get('id') || '';
  return id ? `${page}#${id}` : page;
}

function getElementPath(el) {
  const path = [];
  let node = el;
  while (node && node.nodeType === 1 && node.tagName.toLowerCase() !== 'html') {
    const tag = node.tagName.toLowerCase();
    const siblings = Array.from(node.parentElement ? node.parentElement.children : []).filter(n => n.tagName === node.tagName);
    const index = siblings.indexOf(node) + 1;
    path.unshift(`${tag}:nth-of-type(${index})`);
    node = node.parentElement;
  }
  return path.join('>');
}

async function loadSavedContent() {
  try {
    const pageKey = getPageStorageKey();
    const savedImages = await dbGetAll('images');
    const savedTexts = await dbGetAll('texts');
    console.log('[loadSavedContent] pageKey:', pageKey, '图片数:', Object.keys(savedImages).length, '文字数:', Object.keys(savedTexts).length);

    // 恢复图片（优先使用 data-area，fallback 到 alt 和路径）
    document.querySelectorAll('img').forEach(img => {
      const key = img.dataset.area || img.alt || getElementPath(img);
      const fullKey = pageKey + '::' + key;
      if (savedImages[fullKey]) {
        console.log('[loadSavedContent] 恢复图片:', fullKey);
        img.src = savedImages[fullKey];
      }
    });

    // 恢复文字
    document.querySelectorAll('.editable-text, .card-body h3, .card-body p, .section-desc, .detail-text, .culture-text p, .culture-text h3, .district-hero h1, .district-hero p, .district-intro-card p, .district-card .overlay h3, .district-card .overlay p').forEach(el => {
      const key = getElementPath(el);
      const fullKey = pageKey + '::' + key;
      if (savedTexts[fullKey]) {
        console.log('[loadSavedContent] 恢复文字:', fullKey);
        el.innerHTML = savedTexts[fullKey];
      }
    });
  } catch (e) {
    console.error('加载保存内容时出错:', e);
  }
}

/* ===== 留言板 ===== */
async function initGuestbook() {
  const form = document.querySelector('.guestbook-form');
  if (!form) return;

  // 加载已有留言
  const list = document.querySelector('.guestbook-list');
  if (list) {
    const msgs = await dbGet('guestbook', 'messages') || [];
    msgs.forEach(m => addMessageToList(m.name, m.content, m.time));
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = form.querySelector('input[name="name"]').value.trim();
    const content = form.querySelector('textarea[name="content"]').value.trim();
    if (!name || !content) return alert('请填写昵称和留言内容');
    const time = new Date().toLocaleString();
    addMessageToList(name, content, time);
    const msgs = await dbGet('guestbook', 'messages') || [];
    msgs.unshift({ name, content, time });
    await dbSet('guestbook', 'messages', msgs.slice(0, 50));
    form.reset();
  });
}

function addMessageToList(name, content, time) {
  const list = document.querySelector('.guestbook-list');
  if (!list) return;
  const item = document.createElement('div');
  item.className = 'guestbook-item';
  item.innerHTML = `<div style="display:flex;align-items:center;gap:8px;"><span class="name">${escapeHtml(name)}</span><span class="time">${time}</span></div><div class="content">${escapeHtml(content)}</div>`;
  list.prepend(item);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/* ===== 预约体验 ===== */
function initBooking() {
  const cards = document.querySelectorAll('.booking-card');
  cards.forEach(card => {
    card.addEventListener('click', () => {
      const title = card.querySelector('h3').textContent;
      openBookingModal(title);
    });
  });

  const overlay = document.querySelector('.modal-overlay');
  if (overlay) {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.remove('active');
    });
  }

  const closeBtn = document.querySelector('.modal .close');
  if (closeBtn) closeBtn.addEventListener('click', () => {
    const overlay = document.querySelector('.modal-overlay');
    if (overlay) overlay.classList.remove('active');
  });

  const form = document.querySelector('.modal-form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const record = {};
      data.forEach((v, k) => record[k] = v);
      record.time = new Date().toLocaleString();
      const bookings = await dbGet('guestbook', 'bookings') || [];
      bookings.push(record);
      await dbSet('guestbook', 'bookings', bookings);
      alert('预约成功！我们会尽快与您联系确认。');
      form.reset();
      document.querySelector('.modal-overlay').classList.remove('active');
    });
  }
}

function openBookingModal(title) {
  const overlay = document.querySelector('.modal-overlay');
  const titleEl = document.querySelector('.modal h3');
  if (titleEl) titleEl.textContent = `预约：${title}`;
  if (overlay) overlay.classList.add('active');
}

/* ===== 区县详情页标签切换 ===== */
document.addEventListener('DOMContentLoaded', () => {
  const tabs = document.querySelectorAll('.district-tab');
  const panels = document.querySelectorAll('.district-panel');
  if (!tabs.length) return;

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      tabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      panels.forEach(p => {
        p.style.display = p.dataset.panel === target ? 'grid' : 'none';
      });
    });
  });
});
