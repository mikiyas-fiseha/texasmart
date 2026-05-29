// =====================================================
// TEXAS MART — app.js
// Supabase-powered fitness supplement store
// =====================================================

const SUPABASE_URL = 'https://llrghpgptngglvrsqqgj.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxscmdocGdwdG5nZ2x2cnNxcWdqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg5MzE3ODIsImV4cCI6MjA5NDUwNzc4Mn0.vLZ0aMbRlrGRkO6Py3qGuTLwOLiFC7TFgLJT7uZVFQU';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ===================== STATE =====================
const state = {
  user: null,
  profile: null,
  products: [],
  filteredProducts: [],
  categories: [],
  cart: JSON.parse(localStorage.getItem('txm_cart') || '[]'),
  activeCategory: 'all',
  currentPanel: 'home',
  currentProductDetail: null,
  editingProductId: null,
  custPreset: 'all',
  adminPreset: 'all',
};

// ===================== INIT =====================
async function init() {
  // Check auth session
  const { data: { session } } = await db.auth.getSession();
  if (session?.user) {
    state.user = session.user;
    await loadProfile();
  }
  updateNavUI();
  updateCartUI();
  await loadCategories();
  await loadProducts();

  // Listen for auth changes
  db.auth.onAuthStateChange(async (event, session) => {
    if (event === 'SIGNED_IN' && session?.user) {
      state.user = session.user;
      await loadProfile();
      updateNavUI();
      closeAuthModal();
      showToast('success', 'Welcome back!', state.profile?.full_name || state.user.email);
    } else if (event === 'SIGNED_OUT') {
      state.user = null;
      state.profile = null;
      updateNavUI();
      showPanel('shop');
      showToast('success', 'Signed out', 'See you next time! 👋');
    }
  });

  // Search
  document.getElementById('search-input').addEventListener('input', debounce(handleSearch, 300));

  // Initialize routing and hash listeners
  window.addEventListener('hashchange', handleRouting);
  handleRouting();
}

// ===================== PROFILE =====================
async function loadProfile() {
  if (!state.user) return;
  const { data, error } = await db
    .from('profiles')
    .select('*')
    .eq('id', state.user.id)
    .single();
  if (!error && data) state.profile = data;
}

// ===================== NAVIGATION =====================
function showPanel(panel, updateHash = true) {
  // Hide all panels
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  const panelEl = document.getElementById(`panel-${panel}`);
  if (panelEl) panelEl.classList.add('active');
  state.currentPanel = panel;

  // Update nav active states
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById(`nav-${panel}-btn`);
  if (btn) btn.classList.add('active');

  // Load panel-specific data
  if (panel === 'dashboard') loadCustomerDashboard();
  if (panel === 'admin') loadAdminPanel();

  if (updateHash) {
    if (panel === 'home') {
      window.location.hash = '';
    } else {
      window.location.hash = `#/${panel}`;
    }
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function requireAuth(fn) {
  if (state.user) fn();
  else openAuthModal();
}

function updateNavUI() {
  const profileBtn = document.getElementById('profile-btn');
  const dashBtn = document.getElementById('nav-dashboard-btn');
  const adminBtn = document.getElementById('nav-admin-btn');

  if (state.user && state.profile) {
    const initials = (state.profile.full_name || state.user.email || '?')
      .split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
    profileBtn.textContent = initials;
    profileBtn.title = `${state.profile.full_name || state.user.email} — Click to sign out`;
    dashBtn.style.display = 'flex';
    if (state.profile.role === 'admin') adminBtn.style.display = 'flex';
    else adminBtn.style.display = 'none';
  } else {
    profileBtn.textContent = '?';
    profileBtn.title = 'Sign in';
    dashBtn.style.display = 'none';
    adminBtn.style.display = 'none';
  }
}

function handleProfileClick() {
  if (state.user) {
    window.location.hash = '#/profile';
  } else {
    openAuthModal();
  }
}

// ===================== AUTH =====================
function openAuthModal() {
  document.getElementById('auth-modal-overlay').classList.add('open');
  document.getElementById('login-email').focus();
}
function closeAuthModal() {
  document.getElementById('auth-modal-overlay').classList.remove('open');
  document.getElementById('login-error').textContent = '';
  document.getElementById('login-error').classList.remove('visible');
  document.getElementById('register-error').textContent = '';
  document.getElementById('register-error').classList.remove('visible');
}

function switchAuthTab(tab) {
  const isLogin = tab === 'login';
  document.getElementById('login-tab').classList.toggle('active', isLogin);
  document.getElementById('register-tab').classList.toggle('active', !isLogin);
  document.getElementById('login-form').style.display = isLogin ? 'block' : 'none';
  document.getElementById('register-form').style.display = !isLogin ? 'block' : 'none';
  document.getElementById('auth-modal-title').textContent = isLogin ? 'Welcome Back' : 'Create Account';
}

async function handleLogin(e) {
  e.preventDefault();
  const btn = document.getElementById('login-submit-btn');
  const err = document.getElementById('login-error');
  btn.disabled = true;
  btn.textContent = 'Signing in…';
  err.classList.remove('visible');

  const { error } = await db.auth.signInWithPassword({
    email: document.getElementById('login-email').value.trim(),
    password: document.getElementById('login-password').value,
  });

  if (error) {
    err.textContent = error.message;
    err.classList.add('visible');
    btn.disabled = false;
    btn.textContent = 'Log In';
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const btn = document.getElementById('register-submit-btn');
  const err = document.getElementById('register-error');
  btn.disabled = true;
  btn.textContent = 'Creating account…';
  err.classList.remove('visible');

  const name = document.getElementById('reg-name').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const phone = document.getElementById('reg-phone').value.trim();
  const password = document.getElementById('reg-password').value;

  // Pass full_name via metadata — the DB trigger reads it to create the profile
  const { data, error } = await db.auth.signUp({
    email,
    password,
    options: { data: { full_name: name, role: 'customer' } },
  });

  if (error) {
    err.textContent = error.message;
    err.classList.add('visible');
    btn.disabled = false;
    btn.textContent = 'Create Account';
    return;
  }

  // data.session is null when email confirmation is required
  if (data?.session) {
    // Logged in immediately (email confirmation disabled)
    state.user = data.user;
    // Patch phone if provided (trigger doesn't handle it)
    if (phone && data.user) {
      await db.from('profiles').update({ phone }).eq('id', data.user.id);
    }
    await loadProfile();
    updateNavUI();
    closeAuthModal();
    showToast('success', 'Account Created! 🎉', `Welcome to Texas Mart, ${name}!`);
  } else {
    // Email confirmation required
    closeAuthModal();
    showToast('success', 'Check Your Email 📧', 'Click the confirmation link to activate your account.');
  }

  btn.disabled = false;
  btn.textContent = 'Create Account';
}

// ===================== CATEGORIES =====================
async function loadCategories() {
  const { data, error } = await db.from('categories').select('*').order('name');
  if (error) return;
  state.categories = data;
  renderCategories();
}

function renderCategories() {
  const grid = document.getElementById('categories-grid');
  grid.innerHTML = `
    <div class="category-chip active" role="listitem" onclick="filterCategory('all', this)">
      <span class="chip-icon">🏪</span> All Products
    </div>
  ` + state.categories.map(c => `
    <div class="category-chip" role="listitem" onclick="filterCategory('${c.slug}', this)">
      <span class="chip-icon">${c.icon || '💊'}</span> ${c.name}
    </div>
  `).join('');
}

function filterCategory(slug, el) {
  state.activeCategory = slug;
  document.querySelectorAll('.category-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  applyFilters();
  document.getElementById('products-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ===================== PRODUCTS =====================
async function loadProducts() {
  const { data, error } = await db
    .from('products')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    document.getElementById('products-grid').innerHTML = `
      <div class="empty-state" style="grid-column:1/-1">
        <div class="empty-icon">⚠️</div>
        <h3>Failed to load products</h3>
        <p>Please refresh the page.</p>
      </div>`;
    return;
  }

  state.products = data || [];
  state.filteredProducts = [...state.products];
  renderProducts(state.filteredProducts);
  renderFeaturedProducts(state.products.slice(0, 3));
}

function applyFilters() {
  let filtered = [...state.products];

  // Category filter
  if (state.activeCategory !== 'all') {
    filtered = filtered.filter(p => p.category === state.activeCategory);
  }

  // Search filter
  const query = document.getElementById('search-input').value.trim().toLowerCase();
  if (query) {
    filtered = filtered.filter(p =>
      p.name.toLowerCase().includes(query) ||
      (p.description || '').toLowerCase().includes(query) ||
      (p.category || '').toLowerCase().includes(query)
    );
  }

  state.filteredProducts = filtered;
  applySort(true); // sort without re-reading select (just re-render)
}

function handleSearch() {
  if (state.currentPanel !== 'shop') {
    showPanel('shop');
  }
  applyFilters();
}

function applySort(skipRead = false) {
  const sort = document.getElementById('sort-select').value;
  const arr = [...state.filteredProducts];

  switch (sort) {
    case 'price-asc': arr.sort((a, b) => a.price - b.price); break;
    case 'price-desc': arr.sort((a, b) => b.price - a.price); break;
    case 'name-asc': arr.sort((a, b) => a.name.localeCompare(b.name)); break;
    case 'stock-desc': arr.sort((a, b) => b.stock - a.stock); break;
    default: break;
  }

  renderProducts(arr);
}

function renderProducts(products) {
  const grid = document.getElementById('products-grid');
  const count = document.getElementById('results-count');

  count.innerHTML = `Showing <strong>${products.length}</strong> product${products.length !== 1 ? 's' : ''}`;

  if (products.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1">
        <div class="empty-icon">🔍</div>
        <h3>No products found</h3>
        <p>Try a different category or search term.</p>
      </div>`;
    return;
  }

  grid.innerHTML = products.map((p, i) => renderProductCard(p, i)).join('');
}

function renderFeaturedProducts(products) {
  const grid = document.getElementById('featured-products-grid');
  if (!grid) return;

  if (products.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1">
        <div class="empty-icon">🔍</div>
        <h3>No featured products</h3>
        <p>Please check back later.</p>
      </div>`;
    return;
  }

  grid.innerHTML = products.map((p, i) => renderProductCard(p, i)).join('');
}

function getCategoryLabel(slug) {
  const cat = state.categories.find(c => c.slug === slug);
  return cat ? cat.name : slug;
}

function getBadge(p) {
  if (p.stock <= 10 && p.stock > 0) return `<span class="card-badge badge-limited">Low Stock</span>`;
  if (p.stock === 0) return `<span class="card-badge badge-limited">Out of Stock</span>`;
  const age = Date.now() - new Date(p.created_at).getTime();
  if (age < 7 * 24 * 3600 * 1000) return `<span class="card-badge badge-new">New</span>`;
  return '';
}

function renderProductCard(p, idx) {
  const stockPct = Math.min(100, (p.stock / 60) * 100);
  const badge = getBadge(p);
  const catLabel = getCategoryLabel(p.category);
  const imageUrl = p.image_url || 'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=400&q=80';

  return `
    <article class="product-card animate-in" role="listitem"
      style="animation-delay:${idx * 60}ms"
      onclick="openProductModal('${p.id}')"
      tabindex="0"
      onkeydown="if(event.key==='Enter')openProductModal('${p.id}')"
      aria-label="${p.name}">
      <div class="card-image-wrap">
        <img src="${imageUrl}" alt="${p.name}" loading="lazy" onerror="this.src='https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=400&q=80'" />
        ${badge}
        <div class="card-stock-bar">
          <div class="card-stock-fill" style="width:${stockPct}%"></div>
        </div>
      </div>
      <div class="card-body">
        <p class="card-category">${catLabel}</p>
        <h3 class="card-name">${p.name}</h3>
        <p class="card-desc">${p.description || ''}</p>
        <div class="card-footer">
          <div>
            <div class="card-price">$${parseFloat(p.price).toFixed(2)}</div>
            <p class="card-stock-text ${p.stock <= 10 ? 'low' : ''}">
              ${p.stock === 0 ? 'Out of stock' : p.stock <= 10 ? `Only ${p.stock} left!` : `${p.stock} in stock`}
            </p>
          </div>
          <button class="add-to-cart-btn" ${p.stock === 0 ? 'disabled' : ''}
            onclick="event.stopPropagation();addToCart('${p.id}')"
            aria-label="Add ${p.name} to cart">
            🛒
          </button>
        </div>
      </div>
    </article>`;
}

// ===================== PRODUCT MODAL =====================
// ===================== DEDICATED PRODUCT DETAIL PAGE & ROUTING =====================
async function handleRouting() {
  const hash = window.location.hash;
  if (hash.startsWith('#/product/')) {
    const productId = hash.replace('#/product/', '');
    showProductDetailPage(productId, false);
  } else if (hash.startsWith('#/admin/order/')) {
    const orderId = hash.replace('#/admin/order/', '');
    if (state.user && !state.profile) {
      await loadProfile();
    }
    if (state.profile?.role === 'admin') {
      showAdminOrderDetail(orderId, false);
    } else {
      window.location.hash = '#/shop';
    }
  } else if (hash === '#/profile') {
    if (state.user && !state.profile) {
      await loadProfile();
    }
    if (state.user) {
      showProfilePage(false);
    } else {
      window.location.hash = '#/shop';
    }
  } else {
    let panel = 'home';
    if (hash === '#/shop') panel = 'shop';
    else if (hash === '#/dashboard') panel = 'dashboard';
    else if (hash === '#/admin') panel = 'admin';
    showPanel(panel, false);
  }
}

async function showProductDetailPage(productId, updateHash = true) {
  if (state.products.length === 0) {
    await loadProducts();
  }

  const p = state.products.find(pr => pr.id === productId);
  if (!p) {
    showToast('error', 'Product Not Found', 'The product you are looking for does not exist.');
    showPanel('shop', updateHash);
    return;
  }

  state.currentProductDetail = p;

  // Hide all panels
  document.querySelectorAll('.panel').forEach(panel => panel.classList.remove('active'));
  const detailPanel = document.getElementById('panel-product-detail');
  if (detailPanel) detailPanel.classList.add('active');
  state.currentPanel = 'product-detail';

  // Update nav active states (deactivate all)
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

  if (updateHash) {
    window.location.hash = `#/product/${productId}`;
  }

  // Populate data
  const imageUrl = p.image_url || 'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=400&q=80';
  document.getElementById('detail-page-image').src = imageUrl;
  document.getElementById('detail-page-image').alt = p.name;
  document.getElementById('detail-page-category').textContent = getCategoryLabel(p.category);
  document.getElementById('detail-page-name').textContent = p.name;
  document.getElementById('detail-page-price').textContent = `$${parseFloat(p.price).toFixed(2)}`;
  document.getElementById('detail-page-desc').textContent = p.description || '';

  // Benefits
  const benefitsEl = document.getElementById('detail-page-benefits');
  const benefits = Array.isArray(p.benefits) ? p.benefits : [];
  benefitsEl.innerHTML = benefits.length > 0 ? `
    <h4 class="benefits-title" style="font-family:'Outfit',sans-serif; font-size:15px; font-weight:700; margin-bottom:10px;">Key Benefits</h4>
    ${benefits.map(b => `
      <div class="benefit-item" style="display:flex; gap:10px; padding:10px 0; border-bottom:1px solid var(--border); font-size:14px; color:var(--text-secondary);">
        <span class="benefit-icon" style="color:var(--accent-primary);">✅</span>
        <span>${b}</span>
      </div>
    `).join('')}
  ` : '';

  // Nutrition facts
  const nf = p.nutrition_facts || {};
  document.getElementById('detail-nutrition-serving').textContent =
    `Serving Size: ${nf.serving_size || '—'} | Servings Per Container: ${nf.servings_per_container || '—'} | Calories: ${nf.calories || 0}`;

  const facts = Array.isArray(nf.facts) ? nf.facts : [];
  document.getElementById('detail-nutrition-tbody').innerHTML = facts.map(f => `
    <tr>
      <td>${f.name}</td>
      <td>${f.amount}</td>
      <td>${f.dv}</td>
    </tr>
  `).join('') || `<tr><td colspan="3" style="color:var(--text-muted)">No nutrition data</td></tr>`;

  // Usage
  const ui = p.usage_instructions || {};
  const timings = Array.isArray(ui.timings) ? ui.timings : [];
  document.getElementById('detail-usage-timings').innerHTML = timings.map(t => `
    <div class="usage-timing" style="display:flex; gap:8px; padding:10px 12px; background:var(--bg-card); border-radius:var(--radius-sm); margin-bottom:8px; font-size:13px; color:var(--text-secondary); align-items:flex-start;">
      <span class="timing-icon" style="color:var(--accent-cyan);">⏰</span>
      <span>${t}</span>
    </div>
  `).join('');
  document.getElementById('detail-usage-directions').textContent = ui.directions || 'See packaging for instructions.';

  // Add to cart btn
  const addBtn = document.getElementById('detail-page-add-btn');
  addBtn.disabled = p.stock === 0;
  addBtn.textContent = p.stock === 0 ? '⛔ Out of Stock' : '🛒 Add to Cart';

  // Reset tabs
  switchDetailPageTab('nutrition', document.querySelector('#panel-product-detail .tab-nav-btn'));

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchDetailPageTab(tabId, btn) {
  document.querySelectorAll('#panel-product-detail .tab-panel').forEach(panel => panel.classList.remove('active'));
  document.querySelectorAll('#panel-product-detail .tab-nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(`detail-tab-${tabId}`).classList.add('active');
  if (btn) btn.classList.add('active');
}

function addDetailPageProductToCart() {
  if (state.currentProductDetail) {
    addToCart(state.currentProductDetail.id);
  }
}

function shareProductLink() {
  if (state.currentProductDetail) {
    const url = `${window.location.origin}${window.location.pathname}#/product/${state.currentProductDetail.id}`;
    navigator.clipboard.writeText(url).then(() => {
      showToast('success', 'Link Copied! 📋', 'Product link copied to clipboard.');
      const btn = document.getElementById('detail-page-share-btn');
      btn.textContent = 'Copied!';
      setTimeout(() => btn.textContent = '📋 Copy Link', 2000);
    });
  }
}

// Redirect old modal calls to hash routing for compatibility
function openProductModal(productId) {
  window.location.hash = `#/product/${productId}`;
}
function closeProductModal() {
  window.location.hash = '#/shop';
}
function addCurrentProductToCart() {
  addDetailPageProductToCart();
}
function switchProductTab(tabId, btn) {
  switchDetailPageTab(tabId, btn);
}

// ===================== CART =====================
// ===================== CART =====================
function goToCartCheckoutStep() {
  document.getElementById('cart-items-list').style.display = 'none';
  document.getElementById('cart-checkout-form-section').style.display = 'flex';
  document.getElementById('cart-step1-actions').style.display = 'none';
  document.getElementById('cart-step2-actions').style.display = 'flex';
  document.getElementById('cart-drawer-title').textContent = '📦 Checkout Details';
  prefillCheckoutInfo();
}

function goToCartItemsStep() {
  document.getElementById('cart-items-list').style.display = 'flex';
  document.getElementById('cart-checkout-form-section').style.display = 'none';
  document.getElementById('cart-step1-actions').style.display = 'block';
  document.getElementById('cart-step2-actions').style.display = 'none';
  document.getElementById('cart-drawer-title').textContent = '🛒 Your Cart';
}

function toggleCart() {
  const drawer = document.getElementById('cart-drawer');
  const overlay = document.getElementById('cart-overlay');
  const isOpen = drawer.classList.contains('open');
  if (isOpen) closeCart();
  else {
    goToCartItemsStep();
    drawer.classList.add('open');
    overlay.classList.add('open');
  }
}

function prefillCheckoutInfo() {
  const phoneEl = document.getElementById('checkout-phone');
  const addressEl = document.getElementById('checkout-address');
  if (phoneEl && !phoneEl.value && state.profile?.phone) {
    phoneEl.value = state.profile.phone;
  }
  if (addressEl && !addressEl.value && state.profile?.address) {
    addressEl.value = state.profile.address;
  }
}
function closeCart() {
  document.getElementById('cart-drawer').classList.remove('open');
  document.getElementById('cart-overlay').classList.remove('open');
}

function addToCart(productId) {
  const product = state.products.find(p => p.id === productId);
  if (!product || product.stock === 0) return;

  const existing = state.cart.find(i => i.id === productId);
  if (existing) {
    if (existing.qty < product.stock) existing.qty++;
  } else {
    state.cart.push({ id: productId, qty: 1 });
  }

  saveCart();
  updateCartUI();
  showToast('success', 'Added to Cart 🛒', product.name);
  // Brief badge pulse
  document.getElementById('cart-btn').classList.add('pulse-anim');
  setTimeout(() => document.getElementById('cart-btn').classList.remove('pulse-anim'), 2000);
}

function removeFromCart(productId) {
  state.cart = state.cart.filter(i => i.id !== productId);
  saveCart();
  updateCartUI();
}

function changeQty(productId, delta) {
  const item = state.cart.find(i => i.id === productId);
  const product = state.products.find(p => p.id === productId);
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) { removeFromCart(productId); return; }
  if (product && item.qty > product.stock) item.qty = product.stock;
  saveCart();
  updateCartUI();
}

function saveCart() {
  localStorage.setItem('txm_cart', JSON.stringify(state.cart));
}

function getCartTotal() {
  return state.cart.reduce((sum, item) => {
    const product = state.products.find(p => p.id === item.id);
    return sum + (product ? parseFloat(product.price) * item.qty : 0);
  }, 0);
}

function updateCartUI() {
  const count = state.cart.reduce((s, i) => s + i.qty, 0);
  const countEl = document.getElementById('cart-count');
  countEl.textContent = count;
  countEl.classList.toggle('visible', count > 0);

  const listEl = document.getElementById('cart-items-list');
  const footerEl = document.getElementById('cart-footer');

  if (state.cart.length === 0) {
    goToCartItemsStep();
    listEl.innerHTML = `
      <div class="cart-empty" id="cart-empty-state">
        <span class="empty-icon">🛒</span>
        <p>Your cart is empty</p>
        <p style="font-size:13px;margin-top:4px;">Add some supplements to get started!</p>
      </div>`;
    footerEl.style.display = 'none';
    return;
  }

  footerEl.style.display = 'block';

  listEl.innerHTML = state.cart.map(item => {
    const product = state.products.find(p => p.id === item.id);
    if (!product) return '';
    const imageUrl = product.image_url || 'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=400&q=80';
    return `
      <div class="cart-item">
        <img class="cart-item-img" src="${imageUrl}" alt="${product.name}" loading="lazy"
          onerror="this.src='https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=400&q=80'" />
        <div class="cart-item-info">
          <div class="cart-item-name">${product.name}</div>
          <div class="cart-item-price">$${(parseFloat(product.price) * item.qty).toFixed(2)}</div>
          <div class="qty-controls">
            <button class="qty-btn" onclick="changeQty('${item.id}', -1)" aria-label="Decrease qty">−</button>
            <span class="qty-value">${item.qty}</span>
            <button class="qty-btn" onclick="changeQty('${item.id}', 1)" aria-label="Increase qty">＋</button>
          </div>
        </div>
        <button class="cart-item-remove" onclick="removeFromCart('${item.id}')" aria-label="Remove ${product.name}">🗑</button>
      </div>`;
  }).join('');

  const total = getCartTotal();
  document.getElementById('cart-subtotal-amount').textContent = `$${total.toFixed(2)}`;
  document.getElementById('cart-total-amount').textContent = `$${total.toFixed(2)}`;
}

// ===================== CHECKOUT =====================
async function handleCheckout() {
  if (state.cart.length === 0) return;

  const btn = document.getElementById('checkout-btn');
  btn.disabled = true;
  btn.textContent = 'Processing…';

  const phone = document.getElementById('checkout-phone').value.trim();
  const address = document.getElementById('checkout-address').value.trim();

  if (!phone || !address) {
    showToast('error', 'Missing Info', 'Phone and address are required for checkout.');
    btn.disabled = false;
    btn.textContent = 'Checkout 🚀';
    return;
  }

  const referralCode = document.getElementById('referral-code-input').value.trim() || null;

  // Validate referral code if provided
  let validReferral = null;
  if (referralCode) {
    let query = db
      .from('profiles')
      .select('id, referral_code')
      .eq('referral_code', referralCode);
      
    if (state.user) {
      query = query.neq('id', state.user.id);
    }
    
    const { data: refData } = await query.maybeSingle();
    if (refData) validReferral = referralCode;
    else {
      showToast('error', 'Invalid Referral Code', 'The code entered was not found.');
      btn.disabled = false;
      btn.textContent = 'Checkout 🚀';
      return;
    }
  }

  const total = getCartTotal();

  // Create order
  const { data: order, error: orderError } = await db
    .from('orders')
    .insert({
      user_id: state.user?.id || null,
      total_amount: total,
      status: 'pending',
      referral_code: validReferral,
      phone: phone,
      shipping_address: address,
    })
    .select()
    .single();

  if (orderError) {
    showToast('error', 'Checkout Failed', orderError.message);
    btn.disabled = false;
    btn.textContent = 'Checkout 🚀';
    return;
  }

  // Create order items
  const items = state.cart.map(i => {
    const product = state.products.find(p => p.id === i.id);
    return {
      order_id: order.id,
      product_id: i.id,
      quantity: i.qty,
      price: parseFloat(product.price),
    };
  });

  const { error: itemsError } = await db.from('order_items').insert(items);

  if (itemsError) {
    showToast('error', 'Order Items Failed', itemsError.message);
    btn.disabled = false;
    btn.textContent = 'Checkout 🚀';
    return;
  }

  // Decrement stock
  for (const item of state.cart) {
    const product = state.products.find(p => p.id === item.id);
    if (product) {
      await db
        .from('products')
        .update({ stock: Math.max(0, product.stock - item.qty) })
        .eq('id', item.id);
    }
  }

  // Update profile with phone/address if changed/new
  if (state.user) {
    const updates = {};
    if (phone && phone !== state.profile?.phone) updates.phone = phone;
    if (address && address !== state.profile?.address) updates.address = address;
    
    if (Object.keys(updates).length > 0) {
      await db.from('profiles').update(updates).eq('id', state.user.id);
      state.profile = { ...state.profile, ...updates };
    }
  }

  // Clear cart
  state.cart = [];
  saveCart();
  updateCartUI();
  closeCart();
  document.getElementById('referral-code-input').value = '';
  document.getElementById('checkout-phone').value = '';
  document.getElementById('checkout-address').value = '';

  // Reload products to reflect updated stock
  await loadProducts();

  showToast('success', 'Order Placed! 🎉', `Total: $${total.toFixed(2)} — We'll ship it soon!`);
  btn.disabled = false;
  btn.textContent = 'Checkout 🚀';
}

// ===================== CUSTOMER DASHBOARD =====================
async function loadCustomerDashboard() {
  if (!state.user) return;

  const name = state.profile?.full_name || state.user.email.split('@')[0];
  document.getElementById('dashboard-name').textContent = name;
  document.getElementById('my-referral-code').textContent = state.profile?.referral_code || '——';

  // Reset preset and dates
  document.getElementById('cust-start-date').value = '';
  document.getElementById('cust-end-date').value = '';
  state.custPreset = 'all';
  
  const buttons = document.querySelectorAll('#panel-dashboard .filter-preset-btn');
  buttons.forEach(btn => {
    const isActive = btn.id === 'cust-preset-all';
    btn.classList.toggle('active', isActive);
    btn.style.background = isActive ? 'var(--bg-secondary)' : 'var(--bg-card)';
    btn.style.color = isActive ? 'var(--text-primary)' : 'var(--text-secondary)';
    btn.style.borderColor = isActive ? 'var(--accent-primary)' : 'var(--border)';
  });
  document.getElementById('cust-custom-dates-wrap').style.display = 'none';

  // Fetch orders
  const { data: orders } = await db
    .from('orders')
    .select('*')
    .eq('user_id', state.user.id)
    .order('created_at', { ascending: false });

  state.customerOrders = orders || [];
  renderCustomerDashboardStatsAndTable();
}

function setCustPreset(preset) {
  state.custPreset = preset;
  
  const buttons = document.querySelectorAll('#panel-dashboard .filter-preset-btn');
  buttons.forEach(btn => {
    const isActive = btn.id === `cust-preset-${preset}`;
    btn.classList.toggle('active', isActive);
    btn.style.background = isActive ? 'var(--bg-secondary)' : 'var(--bg-card)';
    btn.style.color = isActive ? 'var(--text-primary)' : 'var(--text-secondary)';
    btn.style.borderColor = isActive ? 'var(--accent-primary)' : 'var(--border)';
  });

  const customWrap = document.getElementById('cust-custom-dates-wrap');
  customWrap.style.display = preset === 'custom' ? 'flex' : 'none';

  renderCustomerDashboardStatsAndTable();
}

function renderCustomerDashboardStatsAndTable() {
  let orders = state.customerOrders || [];
  const preset = state.custPreset || 'all';

  if (preset === 'today') {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    orders = orders.filter(o => {
      const d = new Date(o.created_at);
      return d >= start && d <= end;
    });
  } else if (preset === '7d') {
    const start = new Date();
    start.setDate(start.getDate() - 7);
    start.setHours(0, 0, 0, 0);
    orders = orders.filter(o => new Date(o.created_at) >= start);
  } else if (preset === '30d') {
    const start = new Date();
    start.setDate(start.getDate() - 30);
    start.setHours(0, 0, 0, 0);
    orders = orders.filter(o => new Date(o.created_at) >= start);
  } else if (preset === 'custom') {
    const startDateVal = document.getElementById('cust-start-date').value;
    const endDateVal = document.getElementById('cust-end-date').value;

    if (startDateVal) {
      const start = new Date(startDateVal);
      start.setHours(0, 0, 0, 0);
      orders = orders.filter(o => new Date(o.created_at) >= start);
    }
    if (endDateVal) {
      const end = new Date(endDateVal);
      end.setHours(23, 59, 59, 999);
      orders = orders.filter(o => new Date(o.created_at) <= end);
    }
  }

  const total = orders.length;
  const spent = orders.reduce((s, o) => s + parseFloat(o.total_amount), 0);
  const pending = orders.filter(o => o.status === 'pending').length;
  const completed = orders.filter(o => o.status === 'completed').length;

  document.getElementById('cust-total-orders').textContent = total;
  document.getElementById('cust-total-spent').textContent = `$${spent.toFixed(0)}`;
  document.getElementById('cust-pending-orders').textContent = pending;
  document.getElementById('cust-completed-orders').textContent = completed;

  // Render orders table
  const tbody = document.getElementById('customer-orders-tbody');
  if (orders.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:40px;">No orders found for this period.</td></tr>`;
    return;
  }

  tbody.innerHTML = orders.map(o => `
    <tr>
      <td style="font-family:'Outfit',sans-serif;font-size:12px;color:var(--text-muted);">${o.id.slice(0, 8)}…</td>
      <td>${new Date(o.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</td>
      <td style="font-weight:700;color:var(--accent-primary);">$${parseFloat(o.total_amount).toFixed(2)}</td>
      <td><span class="order-status status-${o.status}">${o.status}</span></td>
      <td>${o.phone || '—'}</td>
    </tr>
  `).join('');
}

function filterCustByDate() {
  renderCustomerDashboardStatsAndTable();
}

function resetCustDateFilter() {
  document.getElementById('cust-start-date').value = '';
  document.getElementById('cust-end-date').value = '';
  renderCustomerDashboardStatsAndTable();
}

function copyReferralCode() {
  const code = state.profile?.referral_code;
  if (!code) return;
  navigator.clipboard.writeText(code).then(() => {
    showToast('success', 'Copied! 📋', `Code "${code}" copied to clipboard.`);
    const btn = document.getElementById('copy-referral-btn');
    btn.textContent = 'Copied!';
    setTimeout(() => btn.textContent = 'Copy', 2000);
  });
}

// ===================== PROFILE PANEL =====================
async function showProfilePage(updateHash = true) {
  showPanel('profile', false);
  if (updateHash) {
    window.location.hash = '#/profile';
  }

  // Populate fields
  document.getElementById('profile-email').value = state.user.email || '';
  document.getElementById('profile-name').value = state.profile?.full_name || '';
  document.getElementById('profile-phone').value = state.profile?.phone || '';
  document.getElementById('profile-address').value = state.profile?.address || '';
  document.getElementById('profile-referral-code').textContent = state.profile?.referral_code || '——';

  // Load purchase history
  const ordersList = document.getElementById('profile-orders-list');
  ordersList.innerHTML = '<div style="color:var(--text-muted); text-align:center; padding:20px;">Loading purchases...</div>';

  const { data: orders, error } = await db
    .from('orders')
    .select('*')
    .eq('user_id', state.user.id)
    .order('created_at', { ascending: false });

  if (error) {
    ordersList.innerHTML = `<div style="color:var(--text-muted); text-align:center; padding:20px;">Error loading orders: ${error.message}</div>`;
    return;
  }

  if (!orders || orders.length === 0) {
    ordersList.innerHTML = '<div style="color:var(--text-muted); text-align:center; padding:20px;">No purchases yet. Start shopping! 🛒</div>';
    return;
  }

  ordersList.innerHTML = orders.map(o => {
    const dateStr = new Date(o.created_at).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
    return `
      <div class="profile-order-card" style="border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-secondary); overflow: hidden; transition: var(--transition);">
        <div onclick="toggleProfileOrderDetails('${o.id}')" style="padding: 16px; display: flex; justify-content: space-between; align-items: center; cursor: pointer; user-select: none;">
          <div>
            <div style="font-family:'Outfit',sans-serif; font-size:14px; font-weight:700; color:var(--text-primary);">Order #${o.id.slice(0, 8)}</div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">${dateStr}</div>
          </div>
          <div style="display:flex; align-items:center; gap:12px;">
            <span class="order-status status-${o.status}" style="font-size:11px; padding:4px 8px;">${o.status}</span>
            <span style="font-family:'Outfit',sans-serif; font-size:15px; font-weight:700; color:var(--accent-primary);">$${parseFloat(o.total_amount).toFixed(2)}</span>
            <span id="arrow-${o.id}" style="font-size:12px; color:var(--text-muted); transition: transform 0.2s;">▼</span>
          </div>
        </div>
        <div id="details-${o.id}" style="display: none; padding: 16px; border-top: 1px solid var(--border); background: var(--bg-card); font-size: 13px; color: var(--text-secondary);">
          <div style="margin-bottom: 12px;"><strong style="color:var(--text-primary);">Shipping Address:</strong> ${o.shipping_address || '—'}</div>
          <div style="margin-bottom: 12px;"><strong style="color:var(--text-primary);">Phone:</strong> ${o.phone || '—'}</div>
          <div style="font-weight:700; color:var(--text-primary); margin-bottom: 8px;">Items:</div>
          <div id="items-list-${o.id}" style="display:flex; flex-direction:column; gap:8px;">
            Loading items...
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function toggleProfileOrderDetails(orderId) {
  const detailsEl = document.getElementById(`details-${orderId}`);
  const arrowEl = document.getElementById(`arrow-${orderId}`);
  const isHidden = detailsEl.style.display === 'none';

  detailsEl.style.display = isHidden ? 'block' : 'none';
  arrowEl.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';

  if (isHidden) {
    const itemsListEl = document.getElementById(`items-list-${orderId}`);
    if (itemsListEl.textContent.trim() === 'Loading items...') {
      const { data: items, error } = await db
        .from('order_items')
        .select('*, products(name)')
        .eq('order_id', orderId);

      if (error || !items || items.length === 0) {
        itemsListEl.textContent = 'Failed to load items.';
        return;
      }

      itemsListEl.innerHTML = items.map(item => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding: 4px 0; border-bottom: 1px dashed var(--border);">
          <span>${item.products?.name || 'Unknown Product'} <span style="color:var(--text-muted);">x${item.quantity}</span></span>
          <span style="font-weight:600;">$${(parseFloat(item.price) * item.quantity).toFixed(2)}</span>
        </div>
      `).join('');
    }
  }
}

async function saveUserProfile(e) {
  e.preventDefault();
  const btn = document.getElementById('profile-save-btn');
  btn.disabled = true;
  btn.textContent = 'Saving...';

  const full_name = document.getElementById('profile-name').value.trim();
  const phone = document.getElementById('profile-phone').value.trim();
  const address = document.getElementById('profile-address').value.trim();

  const { error } = await db
    .from('profiles')
    .update({ full_name, phone, address })
    .eq('id', state.user.id);

  if (error) {
    showToast('error', 'Update Failed', error.message);
  } else {
    showToast('success', 'Profile Updated', 'Your changes have been saved.');
    if (state.profile) {
      state.profile.full_name = full_name;
      state.profile.phone = phone;
      state.profile.address = address;
    }
    updateNavUI();
  }
  btn.disabled = false;
  btn.textContent = 'Save Changes';
}

function handleSignOutClick() {
  if (confirm('Are you sure you want to sign out?')) {
    db.auth.signOut();
  }
}

function copyReferralCodeFromProfile() {
  const code = state.profile?.referral_code;
  if (!code) return;
  navigator.clipboard.writeText(code).then(() => {
    showToast('success', 'Copied! 📋', `Code "${code}" copied to clipboard.`);
    const btn = document.getElementById('profile-copy-ref-btn');
    btn.textContent = 'Copied!';
    setTimeout(() => btn.textContent = 'Copy', 2000);
  });
}

// ===================== ADMIN PANEL =====================
async function loadAdminPanel() {
  if (!state.profile || state.profile.role !== 'admin') {
    showPanel('shop');
    showToast('error', 'Access Denied', 'Admin access required.');
    return;
  }

  // Reset preset and dates
  document.getElementById('admin-start-date').value = '';
  document.getElementById('admin-end-date').value = '';
  state.adminPreset = 'all';
  
  const buttons = document.querySelectorAll('#panel-admin .filter-preset-btn');
  buttons.forEach(btn => {
    const isActive = btn.id === 'admin-preset-all';
    btn.classList.toggle('active', isActive);
    btn.style.background = isActive ? 'var(--bg-secondary)' : 'var(--bg-card)';
    btn.style.color = isActive ? 'var(--text-primary)' : 'var(--text-secondary)';
    btn.style.borderColor = isActive ? 'var(--accent-primary)' : 'var(--border)';
  });
  document.getElementById('admin-custom-dates-wrap').style.display = 'none';

  // Fetch orders
  const { data: orders } = await db.from('orders').select('*');
  state.adminOrders = orders || [];

  // Fetch profiles
  const { data: profiles } = await db.from('profiles').select('id');
  state.adminProfiles = profiles || [];

  // Fetch products
  const { data: products } = await db.from('products').select('id, name, category, price, stock');
  state.adminProducts = products || [];

  renderAdminDashboardStatsAndTable();
}

function setAdminPreset(preset) {
  state.adminPreset = preset;
  
  const buttons = document.querySelectorAll('#panel-admin .filter-preset-btn');
  buttons.forEach(btn => {
    const isActive = btn.id === `admin-preset-${preset}`;
    btn.classList.toggle('active', isActive);
    btn.style.background = isActive ? 'var(--bg-secondary)' : 'var(--bg-card)';
    btn.style.color = isActive ? 'var(--text-primary)' : 'var(--text-secondary)';
    btn.style.borderColor = isActive ? 'var(--accent-primary)' : 'var(--border)';
  });

  const customWrap = document.getElementById('admin-custom-dates-wrap');
  customWrap.style.display = preset === 'custom' ? 'flex' : 'none';

  renderAdminDashboardStatsAndTable();
}

function renderAdminDashboardStatsAndTable() {
  let orders = state.adminOrders || [];
  const profiles = state.adminProfiles || [];
  const products = state.adminProducts || [];
  const preset = state.adminPreset || 'all';

  if (preset === 'today') {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    orders = orders.filter(o => {
      const d = new Date(o.created_at);
      return d >= start && d <= end;
    });
  } else if (preset === '7d') {
    const start = new Date();
    start.setDate(start.getDate() - 7);
    start.setHours(0, 0, 0, 0);
    orders = orders.filter(o => new Date(o.created_at) >= start);
  } else if (preset === '30d') {
    const start = new Date();
    start.setDate(start.getDate() - 30);
    start.setHours(0, 0, 0, 0);
    orders = orders.filter(o => new Date(o.created_at) >= start);
  } else if (preset === 'custom') {
    const startDateVal = document.getElementById('admin-start-date').value;
    const endDateVal = document.getElementById('admin-end-date').value;

    if (startDateVal) {
      const start = new Date(startDateVal);
      start.setHours(0, 0, 0, 0);
      orders = orders.filter(o => new Date(o.created_at) >= start);
    }
    if (endDateVal) {
      const end = new Date(endDateVal);
      end.setHours(23, 59, 59, 999);
      orders = orders.filter(o => new Date(o.created_at) <= end);
    }
  }

  const revenue = orders.reduce((s, o) => s + parseFloat(o.total_amount || 0), 0);
  document.getElementById('admin-revenue').textContent = `$${revenue.toFixed(0)}`;
  document.getElementById('admin-orders').textContent = orders.length;
  document.getElementById('admin-customers').textContent = profiles.length;
  document.getElementById('admin-products-count').textContent = products.length;

  // Render product management table
  const ptbody = document.getElementById('admin-products-tbody');
  if (!products || products.length === 0) {
    ptbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:30px;">No products found.</td></tr>`;
  } else {
    ptbody.innerHTML = products.map(p => `
      <tr>
        <td style="font-weight:600;color:var(--text-primary);">${p.name}</td>
        <td><span class="order-status status-pending" style="text-transform:capitalize;">${p.category}</span></td>
        <td>$${parseFloat(p.price).toFixed(2)}</td>
        <td style="color:${p.stock <= 10 ? 'var(--accent-orange)' : 'var(--text-secondary)'};">${p.stock}</td>
        <td>
          <button style="padding:5px 12px;font-size:12px;font-weight:600;background:var(--bg-secondary);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-secondary);cursor:pointer;margin-right:6px;transition:var(--transition);"
            onmouseover="this.style.borderColor='var(--accent-primary)';this.style.color='var(--accent-primary)'"
            onmouseout="this.style.borderColor='var(--border)';this.style.color='var(--text-secondary)'"
            onclick="openProductEditModal('${p.id}')">Edit</button>
          <button style="padding:5px 12px;font-size:12px;font-weight:600;background:hsla(0,70%,60%,0.1);border:1px solid hsla(0,70%,60%,0.3);border-radius:var(--radius-sm);color:hsl(0,70%,60%);cursor:pointer;transition:var(--transition);"
            onmouseover="this.style.background='hsla(0,70%,60%,0.2)'"
            onmouseout="this.style.background='hsla(0,70%,60%,0.1)'"
            onclick="deleteProduct('${p.id}','${p.name}')">Delete</button>
        </td>
      </tr>
    `).join('');
  }

  // Render all orders table
  const otbody = document.getElementById('admin-orders-tbody');
  if (orders.length === 0) {
    otbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:30px;">No orders found for this period.</td></tr>`;
  } else {
    const profileMap = {};
    profiles.forEach(pr => profileMap[pr.id] = pr);

    const recentOrders = [...orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    otbody.innerHTML = recentOrders.map(o => `
      <tr>
        <td style="font-family:'Outfit',sans-serif;font-size:12px;">
          <button onclick="showAdminOrderDetail('${o.id}')" style="color:var(--accent-primary); font-weight:600; text-decoration:underline; cursor:pointer; padding:0; border:none; background:none; text-align:left;">
            ${o.id.slice(0, 8)}…
          </button>
        </td>
        <td style="font-size:12px;color:var(--text-muted);">${o.user_id ? o.user_id.slice(0, 8) + '…' : 'Guest'}</td>
        <td style="font-size:12px;color:var(--text-muted);">${o.phone || '—'}</td>
        <td style="font-size:12px;color:var(--text-muted); max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${o.shipping_address || ''}">${o.shipping_address || '—'}</td>
        <td style="font-weight:700;color:var(--accent-primary);">$${parseFloat(o.total_amount).toFixed(2)}</td>
        <td>${new Date(o.created_at).toLocaleDateString()}</td>
        <td>
          <select class="status-select" onchange="updateOrderStatus('${o.id}', this.value)" aria-label="Order status">
            <option value="pending" ${o.status === 'pending' ? 'selected' : ''}>Pending</option>
            <option value="completed" ${o.status === 'completed' ? 'selected' : ''}>Completed</option>
            <option value="cancelled" ${o.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
          </select>
        </td>
      </tr>
    `).join('');
  }
}

function filterAdminByDate() {
  renderAdminDashboardStatsAndTable();
}

function resetAdminDateFilter() {
  document.getElementById('admin-start-date').value = '';
  document.getElementById('admin-end-date').value = '';
  renderAdminDashboardStatsAndTable();
}

async function updateOrderStatus(orderId, newStatus) {
  const { error } = await db
    .from('orders')
    .update({ status: newStatus })
    .eq('id', orderId);

  if (error) showToast('error', 'Update Failed', error.message);
  else showToast('success', 'Status Updated', `Order set to "${newStatus}"`);
}

async function showAdminOrderDetail(orderId, updateHash = true) {
  if (updateHash) {
    window.location.hash = `#/admin/order/${orderId}`;
  }

  // Set loading state
  const tbody = document.getElementById('admin-order-items-tbody');
  tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:20px;">Loading items...</td></tr>`;

  // Fetch order
  const { data: order, error: orderErr } = await db
    .from('orders')
    .select('*')
    .eq('id', orderId)
    .single();

  if (orderErr || !order) {
    showToast('error', 'Error loading order', orderErr?.message || 'Order not found.');
    showPanel('admin');
    return;
  }

  // Save current order ID in state
  state.currentAdminOrderDetailId = orderId;

  // Fetch items
  const { data: items, error: itemsErr } = await db
    .from('order_items')
    .select('*, products(name, image_url)')
    .eq('order_id', orderId);

  if (itemsErr) {
    showToast('error', 'Error loading order items', itemsErr.message);
    return;
  }

  // Fetch customer profile
  let custName = 'Guest';
  if (order.user_id) {
    const { data: profile } = await db
      .from('profiles')
      .select('full_name')
      .eq('id', order.user_id)
      .single();
    if (profile && profile.full_name) {
      custName = profile.full_name;
    }
  }

  // Populate UI
  document.getElementById('admin-order-id-display').textContent = order.id;
  document.getElementById('admin-order-status-select').value = order.status;
  document.getElementById('admin-order-cust-name').textContent = custName;
  document.getElementById('admin-order-cust-phone').textContent = order.phone || '—';
  document.getElementById('admin-order-cust-address').textContent = order.shipping_address || '—';

  document.getElementById('admin-order-date').textContent = new Date(order.created_at).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
  document.getElementById('admin-order-referral').textContent = order.referral_code || 'None';
  document.getElementById('admin-order-total').textContent = `$${parseFloat(order.total_amount).toFixed(2)}`;

  // Render items
  if (!items || items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:20px;">No items in this order.</td></tr>`;
  } else {
    tbody.innerHTML = items.map(item => {
      const p = item.products || {};
      const name = p.name || 'Unknown Product';
      const imgUrl = p.image_url || 'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=400&q=80';
      const price = parseFloat(item.price);
      const qty = parseInt(item.quantity, 10);
      const subtotal = (price * qty).toFixed(2);
      return `
        <tr>
          <td>
            <div style="display:flex; align-items:center; gap:12px;">
              <img src="${imgUrl}" alt="${name}" style="width:40px; height:40px; object-fit:cover; border-radius:var(--radius-sm); border:1px solid var(--border);" onerror="this.src='https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?w=400&q=80'" />
              <span style="font-weight:600; color:var(--text-primary);">${name}</span>
            </div>
          </td>
          <td>$${price.toFixed(2)}</td>
          <td>${qty}</td>
          <td style="font-weight:700; color:var(--accent-primary);">$${subtotal}</td>
        </tr>
      `;
    }).join('');
  }

  showPanel('admin-order-detail', false);
}

async function updateDetailOrderStatus(newStatus) {
  const orderId = state.currentAdminOrderDetailId;
  if (!orderId) return;

  const { error } = await db
    .from('orders')
    .update({ status: newStatus })
    .eq('id', orderId);

  if (error) {
    showToast('error', 'Update Failed', error.message);
  } else {
    showToast('success', 'Status Updated', `Order set to "${newStatus}"`);
    // Sync main admin panel table
    loadAdminPanel();
  }
}

async function deleteProduct(productId, productName) {
  if (!confirm(`Delete "${productName}"? This cannot be undone.`)) return;

  const { error } = await db.from('products').delete().eq('id', productId);
  if (error) {
    showToast('error', 'Delete Failed', error.message);
  } else {
    showToast('success', 'Product Deleted', `"${productName}" removed.`);
    await loadProducts();
    await loadAdminPanel();
  }
}

// ===================== PRODUCT EDIT MODAL =====================
async function openProductEditModal(productId) {
  state.editingProductId = productId;
  const titleEl = document.getElementById('product-edit-modal-title');
  const saveBtnEl = document.getElementById('product-save-btn');

  if (productId) {
    titleEl.textContent = 'Edit Product';
    saveBtnEl.textContent = 'Save Changes';
    // Fetch product
    const product = state.products.find(p => p.id === productId);
    if (product) {
      document.getElementById('edit-name').value = product.name;
      document.getElementById('edit-category').value = product.category;
      document.getElementById('edit-price').value = product.price;
      document.getElementById('edit-stock').value = product.stock;
      document.getElementById('edit-image-url').value = product.image_url || '';
      document.getElementById('edit-description').value = product.description || '';
    }
  } else {
    titleEl.textContent = 'Add Product';
    saveBtnEl.textContent = 'Add Product';
    document.getElementById('product-edit-form').reset();
  }

  document.getElementById('product-edit-modal-overlay').classList.add('open');
}

function closeProductEditModal() {
  document.getElementById('product-edit-modal-overlay').classList.remove('open');
  state.editingProductId = null;
}

async function handleProductSave(e) {
  e.preventDefault();
  const btn = document.getElementById('product-save-btn');
  const err = document.getElementById('product-edit-error');
  btn.disabled = true;
  btn.textContent = 'Saving…';
  err.classList.remove('visible');

  const payload = {
    name: document.getElementById('edit-name').value.trim(),
    category: document.getElementById('edit-category').value,
    price: parseFloat(document.getElementById('edit-price').value),
    stock: parseInt(document.getElementById('edit-stock').value, 10),
    image_url: document.getElementById('edit-image-url').value.trim() || null,
    description: document.getElementById('edit-description').value.trim() || null,
  };

  let error;
  if (state.editingProductId) {
    ({ error } = await db.from('products').update(payload).eq('id', state.editingProductId));
  } else {
    ({ error } = await db.from('products').insert(payload));
  }

  if (error) {
    err.textContent = error.message;
    err.classList.add('visible');
  } else {
    showToast('success', state.editingProductId ? 'Product Updated' : 'Product Added', payload.name);
    closeProductEditModal();
    await loadProducts();
    await loadAdminPanel();
  }

  btn.disabled = false;
  btn.textContent = state.editingProductId ? 'Save Changes' : 'Add Product';
}

// ===================== TOAST =====================
function showToast(type, title, body) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <span class="toast-icon">${type === 'success' ? '✅' : '❌'}</span>
    <div class="toast-msg">
      <div class="toast-title">${title}</div>
      ${body ? `<div class="toast-body">${body}</div>` : ''}
    </div>
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('fadeout');
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

// ===================== UTILITIES =====================
function debounce(fn, delay) {
  let timer;
  return function(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

// Close modals on overlay click
document.getElementById('auth-modal-overlay').addEventListener('click', function(e) {
  if (e.target === this) closeAuthModal();
});
document.getElementById('product-modal-overlay').addEventListener('click', function(e) {
  if (e.target === this) closeProductModal();
});
document.getElementById('product-edit-modal-overlay').addEventListener('click', function(e) {
  if (e.target === this) closeProductEditModal();
});

// Keyboard escape to close modals
document.addEventListener('keydown', function(e) {
  if (e.key === 'Escape') {
    closeProductModal();
    closeAuthModal();
    closeProductEditModal();
    closeCart();
  }
});

// ===================== BOOT =====================
document.addEventListener('DOMContentLoaded', init);
