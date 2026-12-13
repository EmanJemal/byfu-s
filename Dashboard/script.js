// ===================================
// DOM Elements
// ===================================
const authLoading = document.getElementById("authLoading");
const dashboardContainer = document.getElementById("dashboardContainer");
const dashboardSidebar = document.getElementById("dashboardSidebar");
const userMenu = document.getElementById("userMenu");
const userMenuTrigger = document.getElementById("user-menu-trigger");
const themeToggle = document.getElementById("theme-toggle");
const dashboardViews = document.querySelectorAll(".dashboard-view");
const dashboardNavItems = document.querySelectorAll(".dashboard-nav-item");
const dashboardTitle = document.getElementById("dashboardTitle");
const dashboardSidebarOverlay = document.getElementById("dashboardSidebarOverlay");
const searchContainer = document.getElementById("searchContainer");
const searchInput = document.getElementById("searchInput");
const searchClose = document.getElementById("searchClose");
const mobileSearchBtn = document.getElementById("mobileSearchBtn");
const signOutBtn = document.getElementById("signOutBtn");
const userAvatar = document.getElementById("userAvatar");
const userEmail = document.getElementById("userEmail");
const NEW_CUSTOMER_WINDOW_DAYS = 90;
let salesBySellerChartInstance = null;
let stockByLocationChartInstance = null;
let lowStockChartInstance = null;
const notificationMenu = document.getElementById("notificationMenu");
const notificationTrigger = document.getElementById("notificationTrigger");
let modalChartInstance = null;
const chartFactories = {};
let revenueByDayChartInstance = null;
const LOW_STOCK_THRESHOLD = 3;


// State
let sidebarCollapsed = false;

// In-memory caches of the latest data from Firebase, keyed by push id
let productsCache = {};
let purchasesCache = {};
let transfersCache = {};

// Chart instances (need to be destroyed/rebuilt when data updates)
let topProductsChartInstance = null;
let paymentStatusChartInstance = null;
let bankUsageChartInstance = null;

// ===================================
// AUTH GUARD
// ===================================
// NOTE: adjust the redirect path below if your login page lives elsewhere
auth.onAuthStateChanged((user) => {
  if (!user) {
    window.location.href = "../loginpage.html";
    return;
  }

  // Signed in: reveal the dashboard and start loading data
  authLoading.style.display = "none";
  dashboardContainer.style.display = "flex";

  userEmail.textContent = user.email || "";
  if (user.photoURL) {
    userAvatar.innerHTML = `<img src="${user.photoURL}" alt="User Avatar" />`;
  } else {
    const initial = (user.email || "?").charAt(0).toUpperCase();
    userAvatar.innerHTML = `<span>${initial}</span>`;
  }

  initDashboard();
  attachFirebaseListeners();
});

signOutBtn?.addEventListener("click", (e) => {
  e.preventDefault();
  auth.signOut().then(() => {
    window.location.href = "../loginpage.html";
  });
});

// ===================================
// INITIALIZATION (UI only, runs once auth passes)
// ===================================
function initDashboard() {
  initTheme();
  initThemeToggle();
  initSidebar();
  initUserMenu();
  initNavigation();
  initSearch();
  initChartExpand();
  initNotifications();
}

// ===================================
// CHART EXPAND MODAL
// ===================================
function initChartExpand() {
  document.querySelectorAll(".chart-expand-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const chartId = btn.getAttribute("data-chart");
      const title = btn.getAttribute("data-title") || "Chart";
      openChartModal(chartId, title);
    });
  });

  document.getElementById("chartModalClose")?.addEventListener("click", closeChartModal);

  document.getElementById("chartModalOverlay")?.addEventListener("click", (e) => {
    if (e.target.id === "chartModalOverlay") closeChartModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeChartModal();
  });
}

function openChartModal(chartId, title) {
  const buildConfig = chartFactories[chartId];
  if (!buildConfig) return;

  const overlay = document.getElementById("chartModalOverlay");
  const canvas = document.getElementById("chartModalCanvas");
  document.getElementById("chartModalTitle").textContent = title;

  if (modalChartInstance) {
    modalChartInstance.destroy();
    modalChartInstance = null;
  }

  overlay.classList.add("active");
  // Fresh config computed at open-time, so the modal always shows current data
  modalChartInstance = new Chart(canvas, buildConfig());
}

// ---- Top Products ----
function buildTopProductsConfig() {
  const purchases = Object.values(purchasesCache);
  const revenueByProduct = {};

  purchases.forEach((purchase) => {
    const items = Array.isArray(purchase.products) ? purchase.products : Object.values(purchase.products || {});
    items.forEach((item) => {
      const name = item.name || "Unknown";
      const lineTotal = (Number(item.price) || 0) * (Number(item.qty) || 0);
      revenueByProduct[name] = (revenueByProduct[name] || 0) + lineTotal;
    });
  });

  const top = Object.entries(revenueByProduct)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  return {
    type: "bar",
    data: {
      labels: top.map(([name]) => name),
      datasets: [{ label: "Revenue", data: top.map(([, revenue]) => revenue), backgroundColor: "#8b5cf6", borderRadius: 6 }],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { x: { beginAtZero: true, ticks: { callback: (v) => v.toLocaleString() } } },
    },
  };
}

function renderTopProductsChart() {
  const ctx = document.getElementById("topProductsChart");
  if (!ctx) return;
  if (topProductsChartInstance) topProductsChartInstance.destroy();
  topProductsChartInstance = new Chart(ctx, buildTopProductsConfig());
}
chartFactories["topProductsChart"] = buildTopProductsConfig;

// ---- Bank Usage ----
function buildBankUsageConfig() {
  const newCustomerNames = getNewCustomerNames();
  const purchases = Object.values(purchasesCache).filter((p) => newCustomerNames.has((p.customerName || "Unknown").trim()));

  const amountByBank = {};
  purchases.forEach((p) => {
    if (Array.isArray(p.banks)) {
      p.banks.forEach((entry) => {
        const label = bankLabel(entry.bank);
        amountByBank[label] = (amountByBank[label] || 0) + (Number(entry.amount) || 0);
      });
    } else if (Number(p.mobilebankamt) > 0) {
      amountByBank["Unspecified"] = (amountByBank["Unspecified"] || 0) + Number(p.mobilebankamt);
    }
  });

  const entries = Object.entries(amountByBank).sort((a, b) => b[1] - a[1]);
  const palette = ["#8b5cf6", "#10b981", "#f59e0b", "#3b82f6", "#ef4444", "#14b8a6", "#eab308"];

  if (entries.length === 0) {
    return {
      type: "pie",
      data: { labels: ["No bank payments yet"], datasets: [{ data: [1], backgroundColor: ["#e2e8f0"] }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" }, tooltip: { enabled: false } } },
    };
  }

  return {
    type: "pie",
    data: {
      labels: entries.map(([bank]) => bank),
      datasets: [{ data: entries.map(([, amount]) => amount), backgroundColor: entries.map((_, i) => palette[i % palette.length]), borderWidth: 0 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { padding: 20, usePointStyle: true } },
        tooltip: { callbacks: { label: (item) => `${item.label}: ${formatCurrency(item.raw)}` } },
      },
    },
  };
}

function renderBankUsageChart() {
  const ctx = document.getElementById("bankUsageChart");
  if (!ctx) return;
  if (bankUsageChartInstance) bankUsageChartInstance.destroy();
  bankUsageChartInstance = new Chart(ctx, buildBankUsageConfig());
}
chartFactories["bankUsageChart"] = buildBankUsageConfig;

// ---- Revenue by Day ----
function buildRevenueByDayConfig() {
  const purchases = Object.values(purchasesCache);
  const revenueByDay = {};

  purchases.forEach((p) => {
    const ts = Number(p.timestamp);
    if (!ts) return;
    const dayKey = new Date(ts).toISOString().slice(0, 10);
    revenueByDay[dayKey] = (revenueByDay[dayKey] || 0) + purchaseTotal(p);
  });

  const sortedDays = Object.keys(revenueByDay).sort();

  if (sortedDays.length === 0) {
    return { type: "line", data: { labels: [], datasets: [{ data: [] }] }, options: { responsive: true, maintainAspectRatio: false } };
  }

  return {
    type: "line",
    data: {
      labels: sortedDays.map((d) => new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" })),
      datasets: [
        {
          label: "Revenue",
          data: sortedDays.map((d) => revenueByDay[d]),
          borderColor: "#8b5cf6",
          backgroundColor: "rgba(139, 92, 246, 0.15)",
          fill: true,
          tension: 0.3,
          pointRadius: 3,
          pointBackgroundColor: "#8b5cf6",
          pointHoverRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (item) => formatCurrency(item.raw) } } },
      scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { callback: (v) => v.toLocaleString() } } },
    },
  };
}

function renderRevenueByDayChart() {
  const ctx = document.getElementById("revenueByDayChart");
  if (!ctx) return;
  if (revenueByDayChartInstance) revenueByDayChartInstance.destroy();
  revenueByDayChartInstance = new Chart(ctx, buildRevenueByDayConfig());
}
chartFactories["revenueByDayChart"] = buildRevenueByDayConfig;

// ---- Sales by Seller ----
function buildSalesBySellerConfig() {
  const purchases = Object.values(purchasesCache);
  const revenueBySeller = {};

  purchases.forEach((p) => {
    const seller = (p.nameofseller || "Unknown").trim();
    revenueBySeller[seller] = (revenueBySeller[seller] || 0) + purchaseTotal(p);
  });

  const sorted = Object.entries(revenueBySeller).sort((a, b) => b[1] - a[1]);

  if (sorted.length === 0) {
    return { type: "bar", data: { labels: [], datasets: [{ data: [] }] }, options: { responsive: true, maintainAspectRatio: false } };
  }

  const palette = ["#8b5cf6", "#10b981", "#f59e0b", "#3b82f6", "#ef4444", "#14b8a6", "#eab308"];

  return {
    type: "bar",
    data: {
      labels: sorted.map(([name]) => name),
      datasets: [{ label: "Revenue", data: sorted.map(([, revenue]) => revenue), backgroundColor: sorted.map((_, i) => palette[i % palette.length]), borderRadius: 6 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (item) => formatCurrency(item.raw) } } },
      scales: { y: { beginAtZero: true, ticks: { callback: (v) => v.toLocaleString() } } },
    },
  };
}

function renderSalesBySellerChart() {
  const ctx = document.getElementById("salesBySellerChart");
  if (!ctx) return;
  if (salesBySellerChartInstance) salesBySellerChartInstance.destroy();
  salesBySellerChartInstance = new Chart(ctx, buildSalesBySellerConfig());
}
chartFactories["salesBySellerChart"] = buildSalesBySellerConfig;

// ---- Stock by Location ----
function buildStockByLocationConfig() {
  const products = Object.values(productsCache)
    .map((p) => ({
      name: p.name || "Unnamed",
      store: Number(p.amount_store) || 0,
      suq: Number(p.amount_suq) || 0,
      phoenix: Number(p.amount_phoenix_suq) || 0,
    }))
    .sort((a, b) => b.store + b.suq + b.phoenix - (a.store + a.suq + a.phoenix))
    .slice(0, 10);

  if (products.length === 0) {
    return { type: "bar", data: { labels: [], datasets: [{ data: [] }] }, options: { responsive: true, maintainAspectRatio: false } };
  }

  return {
    type: "bar",
    data: {
      labels: products.map((p) => p.name),
      datasets: [
        { label: "Store", data: products.map((p) => p.store), backgroundColor: "#8b5cf6", borderRadius: 4 },
        { label: "Suq", data: products.map((p) => p.suq), backgroundColor: "#10b981", borderRadius: 4 },
        { label: "Phoenix Suq", data: products.map((p) => p.phoenix), backgroundColor: "#f59e0b", borderRadius: 4 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "bottom", labels: { padding: 20, usePointStyle: true } } },
      scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true } },
    },
  };
}

function renderStockByLocationChart() {
  const ctx = document.getElementById("stockByLocationChart");
  if (!ctx) return;
  if (stockByLocationChartInstance) stockByLocationChartInstance.destroy();
  stockByLocationChartInstance = new Chart(ctx, buildStockByLocationConfig());
}
chartFactories["stockByLocationChart"] = buildStockByLocationConfig;

// ---- Low Stock ----
function buildLowStockConfig() {
  const LOW_STOCK_THRESHOLD = 3;

  const lowStockProducts = Object.values(productsCache)
    .map((p) => ({ name: p.name || "Unnamed", total: productTotalStock(p) }))
    .filter((p) => p.total <= LOW_STOCK_THRESHOLD)
    .filter((p) => !isLowStockIgnored(p.code))
    .sort((a, b) => a.total - b.total);

  if (lowStockProducts.length === 0) {
    return {
      type: "bar",
      data: { labels: ["All products well stocked"], datasets: [{ data: [0], backgroundColor: ["#10b981"] }] },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: { x: { display: false }, y: { grid: { display: false } } },
      },
    };
  }

  const colorFor = (total) => (total === 0 ? "#ef4444" : total <= 2 ? "#f59e0b" : "#eab308");

  return {
    type: "bar",
    data: {
      labels: lowStockProducts.map((p) => p.name),
      datasets: [{ label: "Units left", data: lowStockProducts.map((p) => p.total), backgroundColor: lowStockProducts.map((p) => colorFor(p.total)), borderRadius: 4 }],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (item) => `${item.raw} unit(s) remaining` } } },
      scales: { x: { beginAtZero: true, ticks: { stepSize: 1 } } },
    },
  };
}

function renderLowStockChart() {
  const ctx = document.getElementById("lowStockChart");
  if (!ctx) return;
  if (lowStockChartInstance) lowStockChartInstance.destroy();
  lowStockChartInstance = new Chart(ctx, buildLowStockConfig());
}
chartFactories["lowStockChart"] = buildLowStockConfig;


function closeChartModal() {
  document.getElementById("chartModalOverlay")?.classList.remove("active");
  if (modalChartInstance) {
    modalChartInstance.destroy();
    modalChartInstance = null;
  }
}
// ===================================
// SIDEBAR FUNCTIONALITY
// ===================================
function initSidebar() {
  sidebarCollapsed = localStorage.getItem("dashboard-sidebar-collapsed") === "true";
  dashboardSidebar.classList.toggle("collapsed", sidebarCollapsed);

  document.querySelectorAll(".dashboard-sidebar-toggle").forEach((toggle) => {
    toggle.addEventListener("click", toggleSidebar);
  });

  dashboardSidebarOverlay?.addEventListener("click", closeSidebar);
}

function toggleSidebar() {
  sidebarCollapsed = !sidebarCollapsed;
  const isMobile = window.innerWidth <= 1024;

  if (isMobile) {
    const isOpen = dashboardSidebar.classList.contains("collapsed");
    dashboardSidebar.classList.toggle("collapsed", !isOpen);
    dashboardSidebarOverlay?.classList.toggle("active", !isOpen);
  } else {
    dashboardSidebar.classList.toggle("collapsed", sidebarCollapsed);
  }

  localStorage.setItem("dashboard-sidebar-collapsed", sidebarCollapsed.toString());
}

function closeSidebar() {
  if (window.innerWidth <= 1024) {
    dashboardSidebar.classList.remove("collapsed");
    dashboardSidebarOverlay?.classList.remove("active");
  }
}




// ===================================
// USER MENU FUNCTIONALITY
// ===================================
function initUserMenu() {
  if (!userMenuTrigger || !userMenu) return;

  userMenuTrigger.addEventListener("click", (e) => {
    e.stopPropagation();
    userMenu.classList.toggle("active");
  });

  document.addEventListener("click", (e) => {
    if (!userMenu.contains(e.target)) {
      userMenu.classList.remove("active");
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && userMenu.classList.contains("active")) {
      userMenu.classList.remove("active");
    }
  });
}

// ===================================
// NAVIGATION FUNCTIONALITY
// ===================================
function initNavigation() {
  dashboardNavItems.forEach((item) => {
    item.addEventListener("click", (e) => {
      e.preventDefault();
      const viewId = item.getAttribute("data-view");
      if (viewId) switchView(viewId);
    });
  });

  // "View All" link on the Recent Orders card
  document.querySelectorAll("[data-view-link]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      switchView(link.getAttribute("data-view-link"));
    });
  });
}

function switchView(viewId) {
  dashboardNavItems.forEach((item) => {
    item.classList.toggle("active", item.getAttribute("data-view") === viewId);
  });

  dashboardViews.forEach((view) => view.classList.remove("active"));

  const targetView = document.getElementById(viewId);
  if (targetView) {
    targetView.classList.add("active");
    updatePageTitle(viewId);
  }

  if (window.innerWidth <= 1024) closeSidebar();
}

function updatePageTitle(viewId) {
  const titles = {
    overview: "Overview",
    products: "Products",
    purchases: "Purchases",
    customers: "Customers",
    transfers: "Stock Transfers",
    settings: "Settings",
  };
  if (dashboardTitle) {
    dashboardTitle.textContent = titles[viewId] || "Dashboard";
  }
}

// ===================================
// THEME FUNCTIONALITY
// ===================================
function initTheme() {
  const savedTheme = localStorage.getItem("dashboard-theme") || "light";
  document.documentElement.setAttribute("data-theme", savedTheme);
  updateThemeToggleUI(savedTheme);
}

function initThemeToggle() {
  if (!themeToggle) return;
  themeToggle.querySelectorAll(".theme-option").forEach((option) => {
    option.addEventListener("click", (e) => {
      e.stopPropagation();
      setTheme(option.getAttribute("data-theme"));
    });
  });
}

function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("dashboard-theme", theme);
  updateThemeToggleUI(theme);
}

function updateThemeToggleUI(theme) {
  if (!themeToggle) return;
  themeToggle.querySelectorAll(".theme-option").forEach((option) => {
    option.classList.toggle("active", option.getAttribute("data-theme") === theme);
  });
}

// ===================================
// SEARCH FUNCTIONALITY
// ===================================
function initSearch() {
  mobileSearchBtn?.addEventListener("click", () => {
    searchContainer.classList.add("mobile-active");
    searchInput.focus();
  });

  searchClose?.addEventListener("click", () => {
    searchContainer.classList.remove("mobile-active");
    searchInput.value = "";
  });

  searchInput?.addEventListener("input", (e) => {
    const term = e.target.value.trim().toLowerCase();
    filterVisibleTable(term);
  });
}

// Simple client-side filter over whichever table is currently on screen
function filterVisibleTable(term) {
  const activeView = document.querySelector(".dashboard-view.active");
  if (!activeView) return;
  const rows = activeView.querySelectorAll("tbody tr");
  rows.forEach((row) => {
    const text = row.textContent.toLowerCase();
    row.style.display = !term || text.includes(term) ? "" : "none";
  });
}

// ===================================
// FIREBASE DATA WIRING
// ===================================
// Actual Realtime Database structure (confirmed from the live DB):
//
// /products/{id}: {
//   name, code, selling (price, string),
//   amount_store, amount_suq, amount_phoenix_suq (stock per location),
//   createdAt (ms timestamp), createdBy, image (Telegram file id, not a URL)
// }
//
// /purchases/{id}: {
//   customerName, nameofseller, date (free-text, not parseable reliably),
//   fullPayment (bool), cash, mobileBank (bool), mobilebankamt,
//   products: [{ name, code, price, qty, choice, id, screenshotIds }]
// }
//   There's no numeric "total" field — it's computed from the products array.
//   There's no separate /customers node — customer info only lives inline
//   on each purchase, so the Customers view is built by aggregating those.
//
// /stock_transfers/{id}: {
//   product_name, product_code, from, to, type ("incoming"/"outgoing"),
//   amount, before_amount, after_amount, timestamp (ms), date_added (ISO)
// }

function attachFirebaseListeners() {
  db.ref("products").on(
    "value",
    (snapshot) => {
      productsCache = snapshot.val() || {};
      renderProducts();
      renderOverviewStats();
      renderCharts();
    },
    (err) => console.error("Failed to read /products:", err)
  );

  db.ref("purchases").on(
    "value",
    (snapshot) => {
      purchasesCache = snapshot.val() || {};
      renderPurchases();
      renderRecentPurchases();
      renderCustomers();
      renderOverviewStats();
      renderCharts();
      
    },
    (err) => console.error("Failed to read /purchases:", err)
  );

  db.ref("stock_transfers").on(
    "value",
    (snapshot) => {
      transfersCache = snapshot.val() || {};
      renderTransfers();
    },
    (err) => console.error("Failed to read /stock_transfers:", err)
  );
}

function formatCurrency(amount) {
  const value = Number(amount) || 0;
  return value.toLocaleString(undefined, { maximumFractionDigits: 0 }) + " Birr";
}

// Purchase "date" is free text in an unknown/inconsistent format, so it's
// shown as-is rather than parsed. Stock transfers do have real timestamps.
function formatTimestamp(value) {
  if (!value) return "--";
  const date = new Date(value);
  if (isNaN(date.getTime())) return "--";
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

// Sums price * qty across a purchase's products array
// Sums a purchase's actual payment amount: bank transfer(s) + cash + overallQabd (owed/credit adjustment)
function purchaseTotal(purchase) {
  let bankTotal = 0;

  // New system: multiple banks
  if (Array.isArray(purchase.banks) && purchase.banks.length > 0) {
    purchase.banks.forEach((b) => {
      bankTotal += Number(b.amount || 0);
    });
  }

  // Old system fallback: single mobilebankamt field
  const oldBankAmount = Number(purchase.mobilebankamt || 0);
  const finalBankAmount = bankTotal > 0 ? bankTotal : oldBankAmount;

  return finalBankAmount + Number(purchase.cash || 0) + Number(purchase.overallQabd || 0);
}
function purchaseItemCount(purchase) {
  const items = Array.isArray(purchase.products) ? purchase.products : Object.values(purchase.products || {});
  return items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
}

function productTotalStock(product) {
  return (Number(product.amount_store) || 0) + (Number(product.amount_suq) || 0) + (Number(product.amount_phoenix_suq) || 0);
}

// ---- Overview stats + badges ----
function renderOverviewStats() {
  const products = Object.values(productsCache);
  const purchases = Object.values(purchasesCache);

  const totalProducts = products.length;
  const totalStock = products.reduce((sum, p) => sum + productTotalStock(p), 0);
  const lowStockCount = products.filter((p) => productTotalStock(p) <= 3).length;

  const totalPurchases = purchases.length;
  const pendingPayment = purchases.filter((p) => !p.fullPayment).length;

  const totalRevenue = purchases.reduce((sum, p) => sum + purchaseTotal(p), 0);
  const uniqueCustomers = new Set(purchases.map((p) => (p.customerName || "Unknown").trim().toLowerCase())).size;

  setText("statTotalProducts", totalProducts);
  setText("statLowStock", lowStockCount > 0 ? `${lowStockCount} low stock` : "All well stocked");
  setText("statTotalStock", totalStock.toLocaleString());
  setText("statTotalPurchases", totalPurchases);
  setText("statPendingPayment", pendingPayment > 0 ? `${pendingPayment} awaiting payment` : "All paid up");
  setText("statRevenue", formatCurrency(totalRevenue));
  setText("statCustomers", `${uniqueCustomers} customers`);

  const badge = document.getElementById("pendingOrdersBadge");
  if (badge) badge.textContent = pendingPayment;
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

// Push IDs sort lexicographically in chronological order, so the natural
// key order from Firebase (ascending) doubles as "oldest to newest".
function purchasesNewestFirst() {
  return Object.entries(purchasesCache)
    .map(([id, p]) => ({ id, ...p }))
    .reverse();
}

// Newer purchase records include a real `timestamp` (ms). Older ones only
// have a free-text `date` field that can't be reliably parsed, so we fall
// back to showing that text as-is.
function purchaseDisplayDate(purchase) {
  const ts = Number(purchase.timestamp);
  if (ts) return formatTimestamp(ts);
  return purchase.date || "--";
}

// How far back (in days) counts as a "newer" customer for the bank chart.
// Change this single number to adjust the window.
// A customer's "first purchase" is found using push-key order (always
// chronological, even for records that predate the `timestamp` field).
// A customer only counts as "new" if that first purchase itself has a
// timestamp falling inside the window — purchases without a timestamp
// are treated as too old to qualify.
function getNewCustomerNames() {
  const ascending = Object.entries(purchasesCache).map(([id, p]) => ({ id, ...p }));
  const firstPurchaseByCustomer = {};

  ascending.forEach((p) => {
    const name = (p.customerName || "Unknown").trim();
    if (!(name in firstPurchaseByCustomer)) {
      firstPurchaseByCustomer[name] = p;
    }
  });

  const cutoff = Date.now() - NEW_CUSTOMER_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const newNames = new Set();
  Object.entries(firstPurchaseByCustomer).forEach(([name, p]) => {
    const ts = Number(p.timestamp);
    if (ts && ts >= cutoff) newNames.add(name);
  });
  return newNames;
}

// Turns a bank code like "cbe" into a display label like "CBE"
function bankLabel(code) {
  if (!code) return "Unspecified";
  const trimmed = String(code).trim();
  if (trimmed.length <= 4) return trimmed.toUpperCase();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function paymentBadge(purchase) {
  return purchase.fullPayment
    ? `<span class="status-badge success">Paid</span>`
    : `<span class="status-badge warning">Pending</span>`;
}

// ---- Recent Purchases (Overview) ----
function renderRecentPurchases() {
  const body = document.getElementById("recentPurchasesBody");
  if (!body) return;

  const purchases = purchasesNewestFirst().slice(0, 5);

  if (purchases.length === 0) {
    body.innerHTML = `<tr><td colspan="5" class="table-loading">No purchases yet</td></tr>`;
    return;
  }

  body.innerHTML = purchases
    .map(
      (p) => `
    <tr>
      <td>${escapeHtml(p.customerName || "Unknown")}</td>
      <td>${formatCurrency(purchaseTotal(p))}</td>
      <td>${paymentBadge(p)}</td>
      <td>${escapeHtml(p.nameofseller || "--")}</td>
      <td>${escapeHtml(purchaseDisplayDate(p))}</td>
    </tr>`
    )
    .join("");
}

// ---- Purchases view (full table) ----
function renderPurchases() {
  const body = document.getElementById("purchasesBody");
  if (!body) return;

  const purchases = purchasesNewestFirst();

  if (purchases.length === 0) {
    body.innerHTML = `<tr><td colspan="6" class="table-loading">No purchases yet</td></tr>`;
    return;
  }

  body.innerHTML = purchases
    .map(
      (p) => `
    <tr>
      <td>${escapeHtml(p.customerName || "Unknown")}</td>
      <td>${purchaseItemCount(p)} item(s)</td>
      <td>${formatCurrency(purchaseTotal(p))}</td>
      <td>${paymentBadge(p)}</td>
      <td>${escapeHtml(p.nameofseller || "--")}</td>
      <td>${escapeHtml(purchaseDisplayDate(p))}</td>
    </tr>`
    )
    .join("");
}

// ---- Stock Transfers view ----
function renderTransfers() {
  const body = document.getElementById("transfersBody");
  if (!body) return;

  const transfers = Object.entries(transfersCache)
    .map(([id, t]) => ({ id, ...t }))
    .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));

  if (transfers.length === 0) {
    body.innerHTML = `<tr><td colspan="6" class="table-loading">No stock transfers yet</td></tr>`;
    return;
  }

  body.innerHTML = transfers
    .map(
      (t) => `
    <tr>
      <td>${escapeHtml(t.product_name || "Unknown")}</td>
      <td><span class="status-badge ${t.type === "incoming" ? "success" : "error"}">${escapeHtml(t.type || "--")}</span></td>
      <td>${escapeHtml(t.from || "--")}</td>
      <td>${escapeHtml(t.to || "--")}</td>
      <td>${t.amount ?? "--"}</td>
      <td>${formatTimestamp(t.timestamp)}</td>
    </tr>`
    )
    .join("");
}

// ---- Products view ----
function renderProducts() {
  const body = document.getElementById("productsBody");
  if (!body) return;

  const products = Object.entries(productsCache).map(([id, p]) => ({ id, ...p }));

  if (products.length === 0) {
    body.innerHTML = `<tr><td colspan="7" class="table-loading">No products yet</td></tr>`;
    return;
  }

  body.innerHTML = products
    .map((p) => {
      const store = Number(p.amount_store) || 0;
      const suq = Number(p.amount_suq) || 0;
      const phoenix = Number(p.amount_phoenix_suq) || 0;
      const total = store + suq + phoenix;
      return `
    <tr>
      <td>
        <div class="project-title-cell">
          <div class="project-icon"><span class="material-symbols-rounded">chair</span></div>
          <div class="project-info">
            <div class="project-title-text">${escapeHtml(p.name || "Unnamed")}</div>
          </div>
        </div>
      </td>
      <td>${escapeHtml(p.code || "--")}</td>
      <td>${formatCurrency(p.selling)}</td>
      <td>${store}</td>
      <td>${suq}</td>
      <td>${phoenix}</td>
      <td>${total <= 3 ? `<span class="status-badge warning">${total} left</span>` : total}</td>
    </tr>`;
    })
    .join("");
}

// ---- Customers view (aggregated from /purchases — there's no dedicated node) ----
function renderCustomers() {
  const body = document.getElementById("customersBody");
  if (!body) return;

  const purchases = Object.values(purchasesCache);
  const byCustomer = {};

  purchases.forEach((p) => {
    const name = (p.customerName || "Unknown").trim();
    if (!byCustomer[name]) byCustomer[name] = { name, orders: 0, spent: 0 };
    byCustomer[name].orders += 1;
    byCustomer[name].spent += purchaseTotal(p);
  });

  const customers = Object.values(byCustomer).sort((a, b) => b.spent - a.spent);

  if (customers.length === 0) {
    body.innerHTML = `<tr><td colspan="3" class="table-loading">No customers yet</td></tr>`;
    return;
  }

  body.innerHTML = customers
    .map(
      (c) => `
    <tr>
      <td>${escapeHtml(c.name)}</td>
      <td>${c.orders}</td>
      <td>${formatCurrency(c.spent)}</td>
    </tr>`
    )
    .join("");
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = String(str);
  return div.innerHTML;
}

// ===================================
// CHARTS
// ===================================
function renderCharts() {
  renderTopProductsChart();
  renderPaymentStatusChart();
  renderBankUsageChart();
  renderRevenueByDayChart();
  renderSalesBySellerChart();
  renderStockByLocationChart();
  renderLowStockChart();
}
function renderTopProductsChart() {
  const ctx = document.getElementById("topProductsChart");
  if (!ctx) return;

  const purchases = Object.values(purchasesCache);
  const revenueByProduct = {};

  purchases.forEach((purchase) => {
    const items = Array.isArray(purchase.products) ? purchase.products : Object.values(purchase.products || {});
    items.forEach((item) => {
      const name = item.name || "Unknown";
      const lineTotal = (Number(item.price) || 0) * (Number(item.qty) || 0);
      revenueByProduct[name] = (revenueByProduct[name] || 0) + lineTotal;
    });
  });

  const top = Object.entries(revenueByProduct)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  if (topProductsChartInstance) topProductsChartInstance.destroy();
  topProductsChartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels: top.map(([name]) => name),
      datasets: [
        {
          label: "Revenue",
          data: top.map(([, revenue]) => revenue),
          backgroundColor: "#8b5cf6",
          borderRadius: 6,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          beginAtZero: true,
          ticks: { callback: (value) => value.toLocaleString() },
        },
      },
    },
  });
}

function renderPaymentStatusChart() {
  const ctx = document.getElementById("paymentStatusChart");
  if (!ctx) return;

  const purchases = Object.values(purchasesCache);
  const paid = purchases.filter((p) => p.fullPayment).length;
  const pending = purchases.length - paid;

  if (paymentStatusChartInstance) paymentStatusChartInstance.destroy();
  paymentStatusChartInstance = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: ["Paid", "Pending"],
      datasets: [
        {
          data: [paid, pending],
          backgroundColor: ["#10b981", "#f59e0b"],
          borderWidth: 0,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "bottom",
          labels: { padding: 20, usePointStyle: true },
        },
      },
    },
  });
}

function renderBankUsageChart() {
  const ctx = document.getElementById("bankUsageChart");
  if (!ctx) return;

  const newCustomerNames = getNewCustomerNames();
  const purchases = Object.values(purchasesCache).filter((p) => newCustomerNames.has((p.customerName || "Unknown").trim()));

  const amountByBank = {};
  purchases.forEach((p) => {
    if (Array.isArray(p.banks)) {
      p.banks.forEach((entry) => {
        const label = bankLabel(entry.bank);
        amountByBank[label] = (amountByBank[label] || 0) + (Number(entry.amount) || 0);
      });
    } else if (Number(p.mobilebankamt) > 0) {
      // Older records only have a lump mobile-bank amount with no bank name
      amountByBank["Unspecified"] = (amountByBank["Unspecified"] || 0) + Number(p.mobilebankamt);
    }
  });

  const entries = Object.entries(amountByBank).sort((a, b) => b[1] - a[1]);
  const palette = ["#8b5cf6", "#10b981", "#f59e0b", "#3b82f6", "#ef4444", "#14b8a6", "#eab308"];

  if (bankUsageChartInstance) bankUsageChartInstance.destroy();

  if (entries.length === 0) {
    // Chart.js needs at least one slice to avoid rendering a blank canvas oddly
    bankUsageChartInstance = new Chart(ctx, {
      type: "pie",
      data: { labels: ["No bank payments yet"], datasets: [{ data: [1], backgroundColor: ["#e2e8f0"] }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" }, tooltip: { enabled: false } } },
    });
    return;
  }

  bankUsageChartInstance = new Chart(ctx, {
    type: "pie",
    data: {
      labels: entries.map(([bank]) => bank),
      datasets: [
        {
          data: entries.map(([, amount]) => amount),
          backgroundColor: entries.map((_, i) => palette[i % palette.length]),
          borderWidth: 0,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "bottom",
          labels: { padding: 20, usePointStyle: true },
        },
        tooltip: {
          callbacks: {
            label: (item) => `${item.label}: ${formatCurrency(item.raw)}`,
          },
        },
      },
    },
  });
}


function renderRevenueByDayChart() {
  const ctx = document.getElementById("revenueByDayChart");
  if (!ctx) return;

  const purchases = Object.values(purchasesCache);
  const revenueByDay = {};

  purchases.forEach((p) => {
    const ts = Number(p.timestamp);
    if (!ts) return; // older records without a real timestamp are skipped
    const dayKey = new Date(ts).toISOString().slice(0, 10); // YYYY-MM-DD
    revenueByDay[dayKey] = (revenueByDay[dayKey] || 0) + purchaseTotal(p);
  });

  const sortedDays = Object.keys(revenueByDay).sort();

  if (revenueByDayChartInstance) revenueByDayChartInstance.destroy();

  if (sortedDays.length === 0) {
    revenueByDayChartInstance = new Chart(ctx, {
      type: "line",
      data: { labels: [], datasets: [{ data: [] }] },
      options: { responsive: true, maintainAspectRatio: false },
    });
    return;
  }

  revenueByDayChartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels: sortedDays.map((d) =>
        new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" })
      ),
      datasets: [
        {
          label: "Revenue",
          data: sortedDays.map((d) => revenueByDay[d]),
          borderColor: "#8b5cf6",
          backgroundColor: "rgba(139, 92, 246, 0.15)",
          fill: true,
          tension: 0.3,
          pointRadius: 3,
          pointBackgroundColor: "#8b5cf6",
          pointHoverRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (item) => formatCurrency(item.raw),
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          ticks: { callback: (value) => value.toLocaleString() },
        },
      },
    },
  });
}


function renderSalesBySellerChart() {
  const ctx = document.getElementById("salesBySellerChart");
  if (!ctx) return;

  const purchases = Object.values(purchasesCache);
  const revenueBySeller = {};

  purchases.forEach((p) => {
    const seller = (p.nameofseller || "Unknown").trim();
    revenueBySeller[seller] = (revenueBySeller[seller] || 0) + purchaseTotal(p);
  });

  const sorted = Object.entries(revenueBySeller).sort((a, b) => b[1] - a[1]);

  if (salesBySellerChartInstance) salesBySellerChartInstance.destroy();

  if (sorted.length === 0) {
    salesBySellerChartInstance = new Chart(ctx, {
      type: "bar",
      data: { labels: [], datasets: [{ data: [] }] },
      options: { responsive: true, maintainAspectRatio: false },
    });
    return;
  }

  const palette = ["#8b5cf6", "#10b981", "#f59e0b", "#3b82f6", "#ef4444", "#14b8a6", "#eab308"];

  salesBySellerChartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels: sorted.map(([name]) => name),
      datasets: [
        {
          label: "Revenue",
          data: sorted.map(([, revenue]) => revenue),
          backgroundColor: sorted.map((_, i) => palette[i % palette.length]),
          borderRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (item) => formatCurrency(item.raw),
          },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { callback: (value) => value.toLocaleString() },
        },
      },
    },
  });
}



function renderStockByLocationChart() {
  const ctx = document.getElementById("stockByLocationChart");
  if (!ctx) return;

  const products = Object.values(productsCache)
    .map((p) => ({
      name: p.name || "Unnamed",
      store: Number(p.amount_store) || 0,
      suq: Number(p.amount_suq) || 0,
      phoenix: Number(p.amount_phoenix_suq) || 0,
    }))
    .sort((a, b) => (b.store + b.suq + b.phoenix) - (a.store + a.suq + a.phoenix))
    .slice(0, 10);

  if (stockByLocationChartInstance) stockByLocationChartInstance.destroy();

  if (products.length === 0) {
    stockByLocationChartInstance = new Chart(ctx, {
      type: "bar",
      data: { labels: [], datasets: [{ data: [] }] },
      options: { responsive: true, maintainAspectRatio: false },
    });
    return;
  }

  stockByLocationChartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels: products.map((p) => p.name),
      datasets: [
        {
          label: "Store",
          data: products.map((p) => p.store),
          backgroundColor: "#8b5cf6",
          borderRadius: 4,
        },
        {
          label: "Suq",
          data: products.map((p) => p.suq),
          backgroundColor: "#10b981",
          borderRadius: 4,
        },
        {
          label: "Phoenix Suq",
          data: products.map((p) => p.phoenix),
          backgroundColor: "#f59e0b",
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "bottom",
          labels: { padding: 20, usePointStyle: true },
        },
      },
      scales: {
        x: {
          stacked: true,
          grid: { display: false },
        },
        y: {
          stacked: true,
          beginAtZero: true,
        },
      },
    },
  });
}





// Product code prefixes to exclude from the Low Stock alert entirely
// (e.g. "40" covers all codes like 0406... wait — codes starting with "40")
const LOW_STOCK_IGNORE_PREFIXES = ["40", "06", "08", "10"];

function isLowStockIgnored(code) {
  return LOW_STOCK_IGNORE_PREFIXES.some((prefix) => String(code || "").startsWith(prefix));
}

function renderLowStockChart() {
  const ctx = document.getElementById("lowStockChart");
  if (!ctx) return;

  const lowStockProducts = Object.values(productsCache)
    .map((p) => ({
      name: p.name || "Unnamed",
      code: p.code || "",
      total: productTotalStock(p),
    }))
    .filter((p) => p.total <= LOW_STOCK_THRESHOLD)
    .filter((p) => !isLowStockIgnored(p.code))
    .sort((a, b) => a.total - b.total);

  if (lowStockChartInstance) lowStockChartInstance.destroy();

  if (lowStockProducts.length === 0) {
    lowStockChartInstance = new Chart(ctx, {
      type: "bar",
      data: { labels: ["All products well stocked"], datasets: [{ data: [0], backgroundColor: ["#10b981"] }] },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: { x: { display: false }, y: { grid: { display: false } } },
      },
    });
    return;
  }

  const colorFor = (total) => (total === 0 ? "#ef4444" : total <= 2 ? "#f59e0b" : "#eab308");

  lowStockChartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels: lowStockProducts.map((p) => p.name),
      datasets: [
        {
          label: "Units left",
          data: lowStockProducts.map((p) => p.total),
          backgroundColor: lowStockProducts.map((p) => colorFor(p.total)),
          borderRadius: 4,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (item) => `${item.raw} unit(s) remaining`,
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          ticks: { stepSize: 1 },
        },
      },
    },
  });
}



// ===================================
// NOTIFICATIONS (problem solver)
// ===================================
function initNotifications() {
  if (!notificationTrigger || !notificationMenu) return;

  notificationTrigger.addEventListener("click", (e) => {
    e.stopPropagation();
    notificationMenu.classList.toggle("active");
  });

  document.addEventListener("click", (e) => {
    if (!notificationMenu.contains(e.target)) {
      notificationMenu.classList.remove("active");
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && notificationMenu.classList.contains("active")) {
      notificationMenu.classList.remove("active");
    }
  });
}

const LOW_STOCK_THRESHOLD_NOTIF = 3;

function renderNotifications() {
  const list = document.getElementById("notificationList");
  const badge = document.getElementById("pendingOrdersBadge");
  if (!list || !badge) return;

  // Problem 1: purchases awaiting payment
  const pendingPurchases = Object.entries(purchasesCache)
    .map(([id, p]) => ({ id, ...p }))
    .filter((p) => !p.fullPayment)
    .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));

  // Problem 2: out-of-stock / low-stock products
  const stockProblems = Object.entries(productsCache)
    .map(([id, p]) => ({ id, ...p, total: productTotalStock(p) }))
    .filter((p) => p.total <= LOW_STOCK_THRESHOLD_NOTIF)
    .sort((a, b) => a.total - b.total);

  const totalProblems = pendingPurchases.length + stockProblems.length;

  badge.textContent = totalProblems;
  badge.classList.toggle("hidden", totalProblems === 0);

  if (totalProblems === 0) {
    list.innerHTML = `<div class="notification-empty">All caught up — no issues right now.</div>`;
    return;
  }

  const pendingHtml = pendingPurchases
    .map(
      (p) => `
    <div class="notification-item" data-jump="purchases" data-term="${escapeHtml(p.customerName || "Unknown")}">
      <div class="notification-item-icon warning"><span class="material-symbols-rounded">payments</span></div>
      <div class="notification-item-text">
        <div class="notification-item-title">${escapeHtml(p.customerName || "Unknown")} — payment pending</div>
        <div class="notification-item-subtitle">${escapeHtml(purchaseDisplayDate(p))} · Seller: ${escapeHtml(p.nameofseller || "--")}</div>
      </div>
    </div>`
    )
    .join("");

  const stockHtml = stockProblems
    .map(
      (p) => `
    <div class="notification-item" data-jump="products" data-term="${escapeHtml(p.name || "Unnamed")}">
      <div class="notification-item-icon ${p.total === 0 ? "error" : "warning"}"><span class="material-symbols-rounded">inventory_2</span></div>
      <div class="notification-item-text">
        <div class="notification-item-title">${escapeHtml(p.name || "Unnamed")}</div>
        <div class="notification-item-subtitle">${p.total === 0 ? "Out of stock" : `Only ${p.total} unit(s) left`}</div>
      </div>
    </div>`
    )
    .join("");

  list.innerHTML = pendingHtml + stockHtml;

  list.querySelectorAll(".notification-item").forEach((item) => {
    item.addEventListener("click", () => {
      const view = item.getAttribute("data-jump");
      const term = item.getAttribute("data-term") || "";
      switchView(view);
      notificationMenu.classList.remove("active");

      // Prefill and trigger the table search filter so the clicked item is easy to find
      if (searchInput) {
        searchInput.value = term;
        filterVisibleTable(term.toLowerCase());
      }
    });
  });
}