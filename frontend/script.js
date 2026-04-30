const DEFAULT_API_URL = "https://expense-tracker-webapp1-3.onrender.com";
const isHttpPage = window.location.protocol === "http:" || window.location.protocol === "https:";
const API_URL = (() => {
  const configuredApiUrl =
    typeof window.EXPENSE_TRACKER_API_URL === "string"
      ? window.EXPENSE_TRACKER_API_URL.trim()
      : "";

  if (configuredApiUrl) {
    return configuredApiUrl.replace(/\/+$/, "");
  }

  if (isHttpPage && window.location.origin === DEFAULT_API_URL) {
    return "";
  }

  return DEFAULT_API_URL;
})();
let googleClientId = "";
const THEME_STORAGE_KEY = "expenseflow-theme";

const authOverlay = document.getElementById("auth-overlay");
const appWrapper = document.getElementById("app-wrapper");
const authMessage = document.getElementById("auth-message");
const loginTab = document.getElementById("login-tab");
const signupTab = document.getElementById("signup-tab");
const loginForm = document.getElementById("login-form");
const signupForm = document.getElementById("signup-form");
const googleLoginButton = document.getElementById("google-login-button");
const logoutButton = document.getElementById("logout-button");
const authStatus = document.getElementById("auth-status");
const currentUserDisplay = document.getElementById("current-user-display");
const profileUsername = document.getElementById("profile-username");
const profileEmail = document.getElementById("profile-email");
const profileViewUsername = document.getElementById("profile-view-username");
const profileViewEmail = document.getElementById("profile-view-email");
const profileViewStatus = document.getElementById("profile-view-status");
const navItems = document.querySelectorAll(".nav-item");
const dashboardViews = document.querySelectorAll(".dashboard-view");

const expenseForm = document.getElementById("expense-form");
const tableBody = document.getElementById("expenses-table-body");
const totalExpenseElement = document.getElementById("total-expense");
const historySection = document.getElementById("history-section");
const insightsCard = document.getElementById("insights-card");
const highestCategory = document.getElementById("highest-category");
const lowestCategory = document.getElementById("lowest-category");
const insightTotal = document.getElementById("insight-total");
const suggestionsList = document.getElementById("suggestions-list");
const messageBox = document.getElementById("message");
const loadingOverlay = document.getElementById("loading-overlay");
const appLogo = document.getElementById("app-logo");
const themeToggle = document.getElementById("theme-toggle");
const dailyExpenseChart = document.getElementById("daily-expense-chart");
const dailyChartEmpty = document.getElementById("daily-chart-empty");

function getPreferredTheme() {
  const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
  if (savedTheme === "light" || savedTheme === "dark") {
    return savedTheme;
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function updateThemeToggleLabel(theme) {
  if (!themeToggle) {
    return;
  }
  const nextTheme = theme === "light" ? "dark" : "light";
  themeToggle.setAttribute("aria-label", `Switch to ${nextTheme} mode`);
  themeToggle.setAttribute("title", `Switch to ${nextTheme} mode`);
}

function applyTheme(theme) {
  const isLight = theme === "light";
  document.body.classList.toggle("light-mode", isLight);
  updateThemeToggleLabel(isLight ? "light" : "dark");
}

function toggleTheme() {
  const nextTheme = document.body.classList.contains("light-mode") ? "dark" : "light";
  localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
  applyTheme(nextTheme);
}

function showMessage(text, type = "success") {
  messageBox.textContent = text;
  messageBox.className = `message ${type}`;
  messageBox.classList.remove("hidden");
  setTimeout(() => {
    messageBox.classList.add("hidden");
  }, 3200);
}

function showAuthMessage(text, type = "error") {
  authMessage.textContent = text;
  authMessage.className = `message ${type}`;
  authMessage.classList.remove("hidden");
  setTimeout(() => {
    authMessage.classList.add("hidden");
  }, 3200);
}

function setLoading(isLoading) {
  if (isLoading) {
    loadingOverlay.classList.remove("hidden");
  } else {
    loadingOverlay.classList.add("hidden");
  }
}

function apiRequest(path, options = {}) {
  const token = localStorage.getItem("authToken");
  const headers = options.headers ? { ...options.headers } : {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });
}

function formatChartDate(dateString) {
  const [year, month, day] = String(dateString).split("-");
  if (!year || !month || !day) {
    return dateString;
  }
  return `${day}/${month}`;
}

function formatChartAmount(amount) {
  return `$${Math.round(Number(amount) || 0)}`;
}

function getDailySummary(expenses) {
  const totals = new Map();

  (expenses || []).forEach((expense) => {
    const date = typeof expense.date === "string" ? expense.date : "";
    if (!date) {
      return;
    }
    const amount = Number(expense.amount) || 0;
    totals.set(date, (totals.get(date) || 0) + amount);
  });

  return [...totals.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-7)
    .map(([date, amount]) => ({ date, amount }));
}

function renderDailyExpenseChart(expenses) {
  if (!dailyExpenseChart || !dailyChartEmpty) {
    return;
  }

  const summary = getDailySummary(expenses);
  dailyExpenseChart.innerHTML = "";

  if (summary.length === 0) {
    dailyExpenseChart.classList.add("hidden");
    dailyChartEmpty.classList.remove("hidden");
    return;
  }

  dailyExpenseChart.classList.remove("hidden");
  dailyChartEmpty.classList.add("hidden");

  const width = 360;
  const height = 220;
  const padding = { top: 16, right: 18, bottom: 42, left: 30 };
  const maxAmount = Math.max(...summary.map((item) => item.amount), 1);
  const usableWidth = width - padding.left - padding.right;
  const usableHeight = height - padding.top - padding.bottom;
  const chartBottom = height - padding.bottom;
  const chartRight = width - padding.right;
  const xStep = summary.length === 1 ? 0 : usableWidth / (summary.length - 1);
  const ySteps = 5;

  for (let step = 0; step <= ySteps; step += 1) {
    const y = padding.top + (usableHeight / ySteps) * step;
    const amount = Math.round(maxAmount - (maxAmount / ySteps) * step);

    const gridLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
    gridLine.setAttribute("x1", String(padding.left));
    gridLine.setAttribute("x2", String(chartRight));
    gridLine.setAttribute("y1", String(y));
    gridLine.setAttribute("y2", String(y));
    gridLine.setAttribute("class", "chart-grid-line");
    dailyExpenseChart.appendChild(gridLine);

    const yLabel = document.createElementNS("http://www.w3.org/2000/svg", "text");
    yLabel.setAttribute("x", String(padding.left - 8));
    yLabel.setAttribute("y", String(y + 4));
    yLabel.setAttribute("text-anchor", "end");
    yLabel.setAttribute("class", "chart-axis-label");
    yLabel.textContent = String(amount);
    dailyExpenseChart.appendChild(yLabel);
  }

  summary.forEach((item, index) => {
    const x = padding.left + xStep * index;
    const gridLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
    gridLine.setAttribute("x1", String(x));
    gridLine.setAttribute("x2", String(x));
    gridLine.setAttribute("y1", String(padding.top));
    gridLine.setAttribute("y2", String(chartBottom));
    gridLine.setAttribute("class", "chart-grid-line");
    dailyExpenseChart.appendChild(gridLine);

    const dateLabel = document.createElementNS("http://www.w3.org/2000/svg", "text");
    dateLabel.setAttribute("x", String(x));
    dateLabel.setAttribute("y", String(height - 16));
    dateLabel.setAttribute("text-anchor", summary.length === 1 ? "middle" : "end");
    if (summary.length > 1) {
      dateLabel.setAttribute("transform", `rotate(-42 ${x} ${height - 16})`);
    }
    dateLabel.setAttribute("class", "chart-label");
    dateLabel.textContent = formatChartDate(item.date);
    dailyExpenseChart.appendChild(dateLabel);
  });

  const axisX = document.createElementNS("http://www.w3.org/2000/svg", "line");
  axisX.setAttribute("x1", String(padding.left));
  axisX.setAttribute("x2", String(chartRight + 12));
  axisX.setAttribute("y1", String(chartBottom));
  axisX.setAttribute("y2", String(chartBottom));
  axisX.setAttribute("class", "chart-axis");
  dailyExpenseChart.appendChild(axisX);

  const axisY = document.createElementNS("http://www.w3.org/2000/svg", "line");
  axisY.setAttribute("x1", String(padding.left));
  axisY.setAttribute("x2", String(padding.left));
  axisY.setAttribute("y1", String(chartBottom));
  axisY.setAttribute("y2", String(padding.top - 12));
  axisY.setAttribute("class", "chart-axis");
  dailyExpenseChart.appendChild(axisY);

  const axisXArrow = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
  axisXArrow.setAttribute(
    "points",
    `${chartRight + 12},${chartBottom} ${chartRight + 2},${chartBottom - 5} ${chartRight + 2},${chartBottom + 5}`
  );
  axisXArrow.setAttribute("class", "chart-axis-arrow");
  dailyExpenseChart.appendChild(axisXArrow);

  const axisYArrow = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
  axisYArrow.setAttribute(
    "points",
    `${padding.left},${padding.top - 12} ${padding.left - 5},${padding.top - 2} ${padding.left + 5},${padding.top - 2}`
  );
  axisYArrow.setAttribute("class", "chart-axis-arrow");
  dailyExpenseChart.appendChild(axisYArrow);

  const points = summary.map((item, index) => {
    const x = padding.left + xStep * index;
    const y = chartBottom - (item.amount / maxAmount) * usableHeight;
    return { x, y, amount: item.amount, date: item.date };
  });

  const areaPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  const areaData = [
    `M ${points[0].x} ${chartBottom}`,
    ...points.map((point, index) => `${index === 0 ? "L" : "L"} ${point.x} ${point.y}`),
    `L ${points[points.length - 1].x} ${chartBottom}`,
    "Z",
  ].join(" ");
  areaPath.setAttribute("d", areaData);
  areaPath.setAttribute("fill", "url(#dailyAreaGradient)");
  dailyExpenseChart.appendChild(areaPath);

  const linePath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  linePath.setAttribute(
    "d",
    points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ")
  );
  linePath.setAttribute("class", "chart-line");
  dailyExpenseChart.appendChild(linePath);

  points.forEach((point) => {
    const marker = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    marker.setAttribute("cx", String(point.x));
    marker.setAttribute("cy", String(point.y));
    marker.setAttribute("r", "4.5");
    marker.setAttribute("class", "chart-marker");
    dailyExpenseChart.appendChild(marker);

    const amountLabel = document.createElementNS("http://www.w3.org/2000/svg", "text");
    amountLabel.setAttribute("x", String(point.x));
    amountLabel.setAttribute("y", String(Math.max(point.y - 10, padding.top - 2)));
    amountLabel.setAttribute("text-anchor", "middle");
    amountLabel.setAttribute("class", "chart-value");
    amountLabel.textContent = formatChartAmount(point.amount);
    dailyExpenseChart.appendChild(amountLabel);
  });

  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  const areaGradient = document.createElementNS("http://www.w3.org/2000/svg", "linearGradient");
  areaGradient.setAttribute("id", "dailyAreaGradient");
  areaGradient.setAttribute("x1", "0%");
  areaGradient.setAttribute("y1", "0%");
  areaGradient.setAttribute("x2", "0%");
  areaGradient.setAttribute("y2", "100%");

  const stopOne = document.createElementNS("http://www.w3.org/2000/svg", "stop");
  stopOne.setAttribute("offset", "0%");
  stopOne.setAttribute("stop-color", "#53b9c3");
  stopOne.setAttribute("stop-opacity", "0.35");

  const stopTwo = document.createElementNS("http://www.w3.org/2000/svg", "stop");
  stopTwo.setAttribute("offset", "100%");
  stopTwo.setAttribute("stop-color", "#53b9c3");
  stopTwo.setAttribute("stop-opacity", "0.05");

  areaGradient.append(stopOne, stopTwo);
  defs.appendChild(areaGradient);
  dailyExpenseChart.prepend(defs);
}

function ensureHttpProtocol() {
  if (!isHttpPage) {
    showAuthMessage("Email and password login will work here, but Google sign-in needs the app opened from an http or https address.", "error");
  }
  return true;
}

async function authenticateUser(path, payload) {
  const response = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let errorMessage = "Authentication failed.";
    try {
      const body = JSON.parse(text);
      errorMessage = body.detail || body.message || errorMessage;
    } catch (error) {
      if (text) {
        errorMessage = text;
      }
    }
    throw new Error(`${errorMessage} (${response.status})`);
  }

  return response.json();
}

async function loadPublicConfig() {
  try {
    const response = await fetch(`${API_URL}/config`);
    if (!response.ok) {
      return;
    }
    const config = await response.json();
    googleClientId = typeof config.google_client_id === "string" ? config.google_client_id.trim() : "";
  } catch (error) {
    googleClientId = "";
  }
}

function showAppScreen() {
  authOverlay.classList.add("hidden");
  appWrapper.classList.remove("hidden");
  authStatus.classList.remove("hidden");
}

function showAuthScreen() {
  authOverlay.classList.remove("hidden");
  appWrapper.classList.add("hidden");
  authStatus.classList.add("hidden");
}

function updateProfileCard(user) {
  if (!profileUsername || !profileEmail) {
    return;
  }
  profileUsername.textContent = user?.username || "Guest";
  profileEmail.textContent = user?.email || "Sign in to see your email";
  if (profileViewUsername) {
    profileViewUsername.textContent = user?.username || "Guest";
  }
  if (profileViewEmail) {
    profileViewEmail.textContent = user?.email || "Sign in to see your email";
  }
  if (profileViewStatus) {
    profileViewStatus.textContent = user ? "Signed in" : "Signed out";
  }
}

function activateNav(viewId) {
  navItems.forEach((item) => {
    item.classList.toggle("active", item.dataset.view === viewId);
  });
}

function showDashboardView(viewId) {
  dashboardViews.forEach((view) => {
    view.classList.toggle("hidden", view.id !== viewId);
  });
  activateNav(viewId);
}

function setActiveTab(tab) {
  if (tab === "login") {
    loginTab.classList.add("active");
    signupTab.classList.remove("active");
    loginForm.classList.remove("hidden");
    signupForm.classList.add("hidden");
  } else {
    signupTab.classList.add("active");
    loginTab.classList.remove("active");
    signupForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
  }
}

async function loginUser(identifier, password) {
  if (!identifier || !password) {
    throw new Error("Please enter username/email and password.");
  }
  return authenticateUser("/login", { username_or_email: identifier, password });
}

async function signupUser(username, email, password, confirmPassword) {
  if (!username || !email || !password || !confirmPassword) {
    throw new Error("Please complete all sign up fields.");
  }
  if (password !== confirmPassword) {
    throw new Error("Passwords do not match.");
  }
  return authenticateUser("/signup", { username, email, password });
}

async function googleLoginToken(idToken) {
  if (!idToken) {
    throw new Error("Google sign-in failed.");
  }
  const response = await fetch(`${API_URL}/google-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id_token: idToken }),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || "Google login failed.");
  }

  return response.json();
}

window.handleGoogleCredentialResponse = async (credentialResponse) => {
  try {
    const result = await googleLoginToken(credentialResponse.credential);
    localStorage.setItem("authToken", result.token);
    currentUserDisplay.textContent = `Signed in as ${result.username}`;
    showAppScreen();
    await fetchExpenses();
  } catch (error) {
    showAuthMessage(error.message || "Google login failed.");
  }
};

function initializeGoogleLogin() {
  if (!isHttpPage) {
    googleLoginButton.innerHTML = "";
    googleLoginButton.textContent = "Google sign-in requires http or https";
    googleLoginButton.disabled = true;
    return;
  }

  if (!googleClientId || !window.google?.accounts?.id) {
    return;
  }

  google.accounts.id.initialize({
    client_id: googleClientId,
    callback: window.handleGoogleCredentialResponse,
  });
  google.accounts.id.renderButton(googleLoginButton, {
    theme: "outline",
    size: "large",
    text: "continue_with",
    width: "100%",
  });
}

function tryInitializeGoogleLogin() {
  if (window.google?.accounts?.id) {
    initializeGoogleLogin();
  } else if (googleClientId) {
    setTimeout(tryInitializeGoogleLogin, 200);
  }
}

async function checkSession() {
  const token = localStorage.getItem("authToken");
  if (!token) {
    updateProfileCard(null);
    showAuthScreen();
    return;
  }

  try {
    const response = await apiRequest("/me");
    if (!response.ok) {
      throw new Error("Not signed in");
    }
    const user = await response.json();
    currentUserDisplay.textContent = `Signed in as ${user.username}`;
    updateProfileCard(user);
    showAppScreen();
    await fetchExpenses();
  } catch (error) {
    localStorage.removeItem("authToken");
    updateProfileCard(null);
    showAuthScreen();
  }
}

async function fetchExpenses() {
  setLoading(true);
  try {
    const [expenseResponse, totalResponse] = await Promise.all([
      apiRequest("/expenses"),
      apiRequest("/total"),
    ]);

    if (!expenseResponse.ok || !totalResponse.ok) {
      if (expenseResponse.status === 401 || totalResponse.status === 401) {
        localStorage.removeItem("authToken");
        showAuthScreen();
        throw new Error("Please sign in to load your expenses.");
      }
      throw new Error("Unable to load expense data.");
    }

    const [expenses, totalData] = await Promise.all([
      expenseResponse.json(),
      totalResponse.json(),
    ]);

    updateExpenseTable(expenses);
    renderDailyExpenseChart(expenses);
    totalExpenseElement.textContent = totalData.total || 0;
  } catch (error) {
    updateExpenseTable([]);
    renderDailyExpenseChart([]);
    totalExpenseElement.textContent = 0;
    showMessage(error.message || "Failed to load expenses.", "error");
  } finally {
    setLoading(false);
  }
}

function updateExpenseTable(expenses) {
  if (!expenses || expenses.length === 0) {
    tableBody.replaceChildren(createEmptyStateRow("No expenses found. Add your first expense now."));
    return;
  }

  const rows = expenses.map((expense) => {
    const row = document.createElement("tr");
    const nameCell = document.createElement("td");
    const amountCell = document.createElement("td");
    const categoryCell = document.createElement("td");
    const dateCell = document.createElement("td");
    const actionCell = document.createElement("td");
    const deleteButton = document.createElement("button");

    nameCell.textContent = expense.name ?? "";
    amountCell.textContent = `$${Number(expense.amount) || 0}`;
    categoryCell.textContent = expense.category ?? "";
    dateCell.textContent = expense.date ?? "";

    deleteButton.type = "button";
    deleteButton.className = "delete-btn";
    deleteButton.textContent = "Delete";
    deleteButton.dataset.id = String(expense.id ?? "");
    deleteButton.addEventListener("click", () => handleDeleteExpense(deleteButton.dataset.id));

    actionCell.appendChild(deleteButton);
    row.append(nameCell, amountCell, categoryCell, dateCell, actionCell);
    return row;
  });

  tableBody.replaceChildren(...rows);
}

function createEmptyStateRow(text) {
  const row = document.createElement("tr");
  const cell = document.createElement("td");
  cell.colSpan = 5;
  cell.className = "empty-state";
  cell.textContent = text;
  row.appendChild(cell);
  return row;
}

async function handleDeleteExpense(expenseId) {
  if (!expenseId) return;
  setLoading(true);
  try {
    const response = await apiRequest(`/delete/${expenseId}`, { method: "DELETE" });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.detail || "Could not delete expense.");
    }
    showMessage("Expense deleted successfully.", "success");
    await fetchExpenses();
  } catch (error) {
    showMessage(error.message || "Error deleting expense.", "error");
  } finally {
    setLoading(false);
  }
}

expenseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = document.getElementById("name").value.trim();
  const amount = Number(document.getElementById("amount").value);
  const category = document.getElementById("category").value.trim();
  const date = document.getElementById("date").value;

  if (!name || !category || !date || Number.isNaN(amount) || amount < 0) {
    showMessage("Please enter valid expense details.", "error");
    return;
  }

  setLoading(true);
  try {
    const response = await apiRequest("/add-expense", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, amount, category, date }),
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.detail || "Unable to add expense.");
    }

    showMessage("Expense added successfully.", "success");
    expenseForm.reset();
    await fetchExpenses();
    insightsCard.classList.add("hidden");
  } catch (error) {
    showMessage(error.message || "Failed to add expense.", "error");
  } finally {
    setLoading(false);
  }
});

async function loadInsightsView() {
  setLoading(true);
  try {
    const response = await apiRequest("/insights");
    if (!response.ok) {
      if (response.status === 401) {
        localStorage.removeItem("authToken");
        showAuthScreen();
        throw new Error("Please sign in to see insights.");
      }
      throw new Error("Unable to load insights.");
    }
    const insights = await response.json();
    displayInsights(insights);
    showDashboardView("insights-view");
  } catch (error) {
    showMessage(error.message || "Failed to fetch insights.", "error");
  } finally {
    setLoading(false);
  }
}

function displayInsights(data) {
  if (insightsCard) {
    insightsCard.classList.remove("hidden");
  }

  const categoryTotals = data?.category_totals ?? {};
  const highest = data?.highest_spending_category ?? null;
  const lowest = data?.lowest_spending_category ?? null;
  const total = typeof data?.total_expense === "number" ? data.total_expense : 0;

  const categoryMetrics = Object.entries(categoryTotals).map(([category, amount]) => ({
    category,
    amount: Number(amount) || 0,
  }));

  const sortedMetrics = [...categoryMetrics].sort((a, b) => {
    if (b.amount !== a.amount) {
      return b.amount - a.amount;
    }
    return a.category.localeCompare(b.category);
  });

  const fallbackHighest = sortedMetrics[0] ?? { category: "-", amount: 0 };
  const fallbackLowest = sortedMetrics[sortedMetrics.length - 1] ?? { category: "-", amount: 0 };

  const displayHighest = highest ?? fallbackHighest;
  const displayLowest = lowest ?? fallbackLowest;
  const displayTotal = total > 0 ? total : categoryMetrics.reduce((sum, item) => sum + item.amount, 0);

  highestCategory.textContent = `${displayHighest.category || "-"} ($${displayHighest.amount ?? 0})`;
  lowestCategory.textContent = `${displayLowest.category || "-"} ($${displayLowest.amount ?? 0})`;
  insightTotal.textContent = `$${displayTotal}`;

  if (suggestionsList) {
    suggestionsList.innerHTML = "";
  }

  const suggestions = Array.isArray(data?.suggestions) && data.suggestions.length > 0
    ? data.suggestions
    : ["No suggestions available yet."];

  suggestions.forEach((suggestion) => {
    const li = document.createElement("li");
    li.textContent = suggestion || "Suggestion not available.";
    if (suggestionsList) {
      suggestionsList.appendChild(li);
    }
  });
}

loginTab.addEventListener("click", () => setActiveTab("login"));
signupTab.addEventListener("click", () => setActiveTab("signup"));

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const identifier = document.getElementById("login-identifier").value.trim();
  const password = document.getElementById("login-password").value;

  try {
    const result = await loginUser(identifier, password);
    localStorage.setItem("authToken", result.token);
    currentUserDisplay.textContent = `Signed in as ${result.username}`;
    updateProfileCard(result);
    showAppScreen();
    await fetchExpenses();
  } catch (error) {
    showAuthMessage(error.message || "Login failed.");
  }
});

signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = document.getElementById("signup-username").value.trim();
  const email = document.getElementById("signup-email").value.trim();
  const password = document.getElementById("signup-password").value;
  const confirmPassword = document.getElementById("signup-confirm-password").value;

  try {
    const result = await signupUser(username, email, password, confirmPassword);
    localStorage.setItem("authToken", result.token);
    currentUserDisplay.textContent = `Signed in as ${result.username}`;
    updateProfileCard(result);
    showAppScreen();
    await fetchExpenses();
  } catch (error) {
    showAuthMessage(error.message || "Sign up failed.");
  }
});

googleLoginButton.addEventListener("click", () => {
  if (!googleClientId) {
    showAuthMessage("Google login is not configured. Set GOOGLE_CLIENT_ID to enable Gmail login.");
  }
});

logoutButton.addEventListener("click", async () => {
  const token = localStorage.getItem("authToken");
  if (token) {
    await apiRequest("/logout", { method: "POST" }).catch(() => null);
  }
  localStorage.removeItem("authToken");
  updateProfileCard(null);
  showDashboardView("home-view");
  showAuthScreen();
});

window.addEventListener("DOMContentLoaded", async () => {
  applyTheme(getPreferredTheme());
  updateProfileCard(null);
  setActiveTab("login");
  if (!ensureHttpProtocol()) {
    return;
  }
  navItems.forEach((item) => {
    item.addEventListener("click", async () => {
      const viewId = item.dataset.view;
      if (viewId === "insights-view") {
        await loadInsightsView();
        return;
      }
      if (viewId === "history-view") {
        await fetchExpenses();
      }
      showDashboardView(viewId);
    });
  });
  showDashboardView("home-view");
  if (themeToggle) {
    themeToggle.addEventListener("click", toggleTheme);
  }
  if (appLogo) {
    appLogo.addEventListener("error", () => {
      if (!appLogo.src.endsWith("/logo.png")) {
        appLogo.src = "logo.png";
        return;
      }
      if (!appLogo.src.endsWith("/logo.svg")) {
        appLogo.src = "logo.svg";
        return;
      }
      appLogo.classList.add("hidden");
    });
  }
  await loadPublicConfig();
  tryInitializeGoogleLogin();
  await checkSession();
});
