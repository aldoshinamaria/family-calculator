const STORAGE_KEY = 'familyBudgetData';

function createId(seed = '') {
  return 'item_' + Date.now() + '_' + Math.random().toString(16).slice(2) + '_' + seed;
}

const defaultData = {
  incomes: {
    wife: 0,
    husband: 0,
    additional: 0
  },
  requiredExpenses: {
    mortgage: [
      { id: createId('mortgage'), name: 'Ипотека', amount: 20650, dueDay: 15, paidForMonth: '' }
    ],
    utilities: [],
    credits: []
  },
  additionalExpenses: []
};

let state = null;

function formatCurrency(value) {
  const safeValue = Number.isFinite(value) && value >= 0 ? value : 0;
  return new Intl.NumberFormat('ru-RU').format(Math.round(safeValue)) + ' ₽';
}

function normalizeMoneyInput(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\s+/g, '')
    .replace(',', '.')
    .replace(/[^\d.]/g, '')
    .replace(/(\..*)\./g, '$1');
}

function sanitizeNumber(value) {
  const normalized = normalizeMoneyInput(value);
  if (!normalized) return 0;
  const num = parseFloat(normalized);
  if (!Number.isFinite(num) || num < 0) return 0;
  return num;
}

function sanitizeText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function sanitizeDay(value, fallback = 1) {
  const digits = String(value ?? '').replace(/[^\d]/g, '');
  if (!digits) return fallback;
  const num = parseInt(digits, 10);
  if (!Number.isInteger(num) || num < 1 || num > 31) return fallback;
  return num;
}

function sanitizePaidForMonth(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^\d{4}-\d{2}$/.test(text) ? text : '';
}

function cloneData(data) {
  return JSON.parse(JSON.stringify(data));
}

function normalizeGroup(value, fallbackItems = []) {
  if (!Array.isArray(value)) return cloneData(fallbackItems);
  return value.map((item, index) => ({
    id: item?.id || createId(index),
    name: sanitizeText(item?.name),
    amount: sanitizeNumber(item?.amount),
    dueDay: sanitizeDay(item?.dueDay, 1),
    paidForMonth: sanitizePaidForMonth(item?.paidForMonth)
  }));
}

function normalizeAdditionalExpenses(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item, index) => ({
    id: item?.id || createId(index),
    name: sanitizeText(item?.name),
    amount: sanitizeNumber(item?.amount)
  }));
}

function getData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneData(defaultData);

    const parsed = JSON.parse(raw);

    return {
      incomes: {
        wife: sanitizeNumber(parsed?.incomes?.wife),
        husband: sanitizeNumber(parsed?.incomes?.husband),
        additional: sanitizeNumber(parsed?.incomes?.additional)
      },
      requiredExpenses: {
        mortgage: normalizeGroup(parsed?.requiredExpenses?.mortgage, defaultData.requiredExpenses.mortgage),
        utilities: normalizeGroup(parsed?.requiredExpenses?.utilities, []),
        credits: normalizeGroup(parsed?.requiredExpenses?.credits, [])
      },
      additionalExpenses: normalizeAdditionalExpenses(parsed?.additionalExpenses)
    };
  } catch (error) {
    return cloneData(defaultData);
  }
}

function saveData(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function getCurrentMonthKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function isPaidThisMonth(item) {
  return sanitizePaidForMonth(item?.paidForMonth) === getCurrentMonthKey();
}

function getDaysUntilDueDay(dueDay) {
  const day = sanitizeDay(dueDay, 1);
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();
  const currentDay = today.getDate();

  const currentMonthLastDay = new Date(year, month + 1, 0).getDate();
  const currentMonthDueDay = Math.min(day, currentMonthLastDay);

  let targetDate;
  if (currentDay <= currentMonthDueDay) {
    targetDate = new Date(year, month, currentMonthDueDay);
  } else {
    const nextMonthLastDay = new Date(year, month + 2, 0).getDate();
    const nextMonthDueDay = Math.min(day, nextMonthLastDay);
    targetDate = new Date(year, month + 1, nextMonthDueDay);
  }

  const todayStart = new Date(year, month, currentDay);
  const diffMs = targetDate.getTime() - todayStart.getTime();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

function getPaymentStatus(item) {
  if (isPaidThisMonth(item)) {
    return {
      type: 'paid',
      text: 'Платёж отмечен как оплаченный за текущий месяц'
    };
  }

  const day = sanitizeDay(item.dueDay, 1);
  const days = getDaysUntilDueDay(day);

  if (days === 0) {
    return {
      type: 'critical',
      text: 'Оплатить сегодня · до ' + day + ' числа'
    };
  }

  if (days <= 3) {
    return {
      type: 'critical',
      text: 'До оплаты осталось ' + days + ' дн. · до ' + day + ' числа'
    };
  }

  return {
    type: 'normal',
    text: 'До оплаты осталось ' + days + ' дн. · до ' + day + ' числа'
  };
}

function createRequiredItemMarkup(item, type) {
  const status = getPaymentStatus(item);
  const canDelete = type !== 'mortgage';
  const paidThisMonth = isPaidThisMonth(item);

  return `
    <div class="dynamic-item ${status.type === 'critical' ? 'critical' : ''} ${paidThisMonth ? 'paid' : ''}" data-id="${item.id}" data-type="${type}">
      <div class="dynamic-grid required-grid">
        <div class="field">
          <label>${type === 'credits' ? 'Название кредита' : 'Название платежа'}</label>
          <input
            type="text"
            class="required-name"
            placeholder="${type === 'credits' ? 'Например: Автокредит' : 'Например: Газ'}"
            value="${escapeHtml(item.name)}"
          />
        </div>
        <div class="field">
          <label>Сумма</label>
          <input
            type="text"
            class="required-amount"
            inputmode="decimal"
            placeholder="Введите сумму"
            value="${formatInputMoney(item.amount)}"
          />
        </div>
        <div class="field">
          <label>Оплатить до числа</label>
          <input
            type="tel"
            class="required-day"
            inputmode="numeric"
            placeholder="1–31"
            value="${item.dueDay}"
          />
        </div>
        <button type="button" class="btn-paid ${paidThisMonth ? 'is-paid' : ''} toggle-paid-btn">
          ${paidThisMonth ? 'Оплачено ✓' : 'Отметить оплачено'}
        </button>
        ${canDelete ? '<button type="button" class="btn-danger remove-required-btn">Удалить</button>' : '<div></div>'}
      </div>
      <div class="payment-status ${status.type}">${status.text}</div>
    </div>
  `;
}

function createAdditionalItemMarkup(item) {
  return `
    <div class="dynamic-item" data-id="${item.id}">
      <div class="dynamic-grid additional-grid">
        <div class="field">
          <label>Название категории</label>
          <input
            type="text"
            class="additional-name"
            placeholder="Например: Отдых"
            value="${escapeHtml(item.name)}"
          />
        </div>
        <div class="field">
          <label>Сумма</label>
          <input
            type="text"
            class="additional-amount"
            inputmode="decimal"
            placeholder="Введите сумму"
            value="${formatInputMoney(item.amount)}"
          />
        </div>
        <button type="button" class="btn-danger remove-additional-btn">Удалить</button>
      </div>
    </div>
  `;
}

function renderRequiredExpenses() {
  renderRequiredGroup('mortgageList', state.requiredExpenses.mortgage, 'mortgage', 'Ипотека пока не добавлена.');
  renderRequiredGroup('utilitiesList', state.requiredExpenses.utilities, 'utilities', 'Коммунальные платежи пока не добавлены.');
  renderRequiredGroup('creditsList', state.requiredExpenses.credits, 'credits', 'Кредиты пока не добавлены.');
}

function renderRequiredGroup(containerId, items, type, emptyText) {
  const container = document.getElementById(containerId);

  if (!items.length) {
    container.innerHTML = `<div class="muted">${emptyText}</div>`;
    return;
  }

  container.innerHTML = items.map((item) => createRequiredItemMarkup(item, type)).join('');
  bindRequiredGroupEvents(container, type);
}

function renderAdditionalExpenses() {
  const container = document.getElementById('additionalExpensesList');

  if (!state.additionalExpenses.length) {
    container.innerHTML = '<div class="muted">Дополнительные категории пока не добавлены.</div>';
    return;
  }

  container.innerHTML = state.additionalExpenses.map(createAdditionalItemMarkup).join('');
  bindAdditionalEvents(container);
}

function calculateBudget() {
  const totalIncome =
    sanitizeNumber(state.incomes.wife) +
    sanitizeNumber(state.incomes.husband) +
    sanitizeNumber(state.incomes.additional);

  const allRequired = [
    ...state.requiredExpenses.mortgage,
    ...state.requiredExpenses.utilities,
    ...state.requiredExpenses.credits
  ];

  const totalRequiredExpenses = allRequired.reduce((sum, item) => sum + sanitizeNumber(item.amount), 0);
  const totalAdditionalExpenses = state.additionalExpenses.reduce((sum, item) => sum + sanitizeNumber(item.amount), 0);
  const totalExpenses = totalRequiredExpenses + totalAdditionalExpenses;
  const balance = totalIncome - totalExpenses;

  document.getElementById('totalIncome').textContent = formatCurrency(totalIncome);
  document.getElementById('summaryIncome').textContent = formatCurrency(totalIncome);
  document.getElementById('summaryRequiredExpenses').textContent = formatCurrency(totalRequiredExpenses);
  document.getElementById('summaryAdditionalExpenses').textContent = formatCurrency(totalAdditionalExpenses);
  document.getElementById('summaryTotalExpenses').textContent = formatCurrency(totalExpenses);
  document.getElementById('summaryBalance').textContent =
    (balance < 0 ? '−' : '') + formatCurrency(Math.abs(balance));

  const statusBox = document.getElementById('budgetStatus');
  if (balance >= 0) {
    statusBox.className = 'status-box status-success';
    statusBox.textContent = 'Бюджет в норме';
  } else {
    statusBox.className = 'status-box status-warning';
    statusBox.textContent = 'Внимание: расходов больше, чем доходов';
  }
}

function formatInputMoney(value) {
  const num = sanitizeNumber(value);
  return num === 0 ? '' : String(Math.round(num));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function bindIncomeEvents() {
  const map = [
    ['incomeWife', 'wife'],
    ['incomeHusband', 'husband'],
    ['incomeAdditional', 'additional']
  ];

  map.forEach(([id, key]) => {
    const input = document.getElementById(id);
    input.value = formatInputMoney(state.incomes[key]);

    input.addEventListener('input', () => {
      state.incomes[key] = sanitizeNumber(input.value);
      saveData(state);
      calculateBudget();
    });

    input.addEventListener('blur', () => {
      input.value = formatInputMoney(state.incomes[key]);
    });
  });
}

function bindRequiredGroupEvents(container, type) {
  container.querySelectorAll('.dynamic-item').forEach((itemElement) => {
    const itemId = itemElement.dataset.id;
    const nameInput = itemElement.querySelector('.required-name');
    const amountInput = itemElement.querySelector('.required-amount');
    const dayInput = itemElement.querySelector('.required-day');
    const removeBtn = itemElement.querySelector('.remove-required-btn');
    const togglePaidBtn = itemElement.querySelector('.toggle-paid-btn');

    nameInput.addEventListener('input', () => {
      const item = findRequiredItem(type, itemId);
      if (!item) return;
      item.name = sanitizeText(nameInput.value);
      saveData(state);
      calculateBudget();
    });

    amountInput.addEventListener('input', () => {
      const item = findRequiredItem(type, itemId);
      if (!item) return;
      item.amount = sanitizeNumber(amountInput.value);
      saveData(state);
      calculateBudget();
    });

    amountInput.addEventListener('blur', () => {
      const item = findRequiredItem(type, itemId);
      if (!item) return;
      amountInput.value = formatInputMoney(item.amount);
    });

    dayInput.addEventListener('input', () => {
      dayInput.value = dayInput.value.replace(/[^\d]/g, '').slice(0, 2);
      updateRequiredItemDay(type, itemId, dayInput.value, itemElement);
    });

    dayInput.addEventListener('blur', () => {
      const item = findRequiredItem(type, itemId);
      if (!item) return;
      dayInput.value = String(item.dueDay);
      updateRequiredVisual(itemElement, item);
    });

    togglePaidBtn.addEventListener('click', () => {
      const item = findRequiredItem(type, itemId);
      if (!item) return;

      if (isPaidThisMonth(item)) {
        item.paidForMonth = '';
      } else {
        item.paidForMonth = getCurrentMonthKey();
      }

      saveData(state);
      updateRequiredVisual(itemElement, item);
      updatePaidButton(togglePaidBtn, item);
      calculateBudget();
    });

    if (removeBtn) {
      removeBtn.addEventListener('click', () => {
        state.requiredExpenses[type] = state.requiredExpenses[type].filter((item) => item.id !== itemId);
        saveData(state);
        renderRequiredExpenses();
        calculateBudget();
      });
    }
  });
}

function bindAdditionalEvents(container) {
  container.querySelectorAll('.dynamic-item').forEach((itemElement) => {
    const itemId = itemElement.dataset.id;
    const nameInput = itemElement.querySelector('.additional-name');
    const amountInput = itemElement.querySelector('.additional-amount');
    const removeBtn = itemElement.querySelector('.remove-additional-btn');

    nameInput.addEventListener('input', () => {
      const item = state.additionalExpenses.find((entry) => entry.id === itemId);
      if (!item) return;
      item.name = sanitizeText(nameInput.value);
      saveData(state);
      calculateBudget();
    });

    amountInput.addEventListener('input', () => {
      const item = state.additionalExpenses.find((entry) => entry.id === itemId);
      if (!item) return;
      item.amount = sanitizeNumber(amountInput.value);
      saveData(state);
      calculateBudget();
    });

    amountInput.addEventListener('blur', () => {
      const item = state.additionalExpenses.find((entry) => entry.id === itemId);
      if (!item) return;
      amountInput.value = formatInputMoney(item.amount);
    });

    removeBtn.addEventListener('click', () => {
      state.additionalExpenses = state.additionalExpenses.filter((entry) => entry.id !== itemId);
      saveData(state);
      renderAdditionalExpenses();
      calculateBudget();
    });
  });
}

function findRequiredItem(type, itemId) {
  const list = state.requiredExpenses[type] || [];
  return list.find((item) => item.id === itemId) || null;
}

function updateRequiredItemDay(type, itemId, rawValue, itemElement) {
  const item = findRequiredItem(type, itemId);
  if (!item) return;

  const digits = String(rawValue || '').replace(/[^\d]/g, '');
  if (!digits) {
    item.dueDay = 1;
  } else {
    let parsed = parseInt(digits, 10);
    if (parsed < 1) parsed = 1;
    if (parsed > 31) parsed = 31;
    item.dueDay = parsed;
  }

  updateRequiredVisual(itemElement, item);
  saveData(state);
  calculateBudget();
}

function updatePaidButton(button, item) {
  const paid = isPaidThisMonth(item);
  button.className = 'btn-paid toggle-paid-btn' + (paid ? ' is-paid' : '');
  button.textContent = paid ? 'Оплачено ✓' : 'Отметить оплачено';
}

function updateRequiredVisual(itemElement, item) {
  const status = getPaymentStatus(item);
  const statusBox = itemElement.querySelector('.payment-status');
  const paid = isPaidThisMonth(item);

  itemElement.classList.toggle('critical', status.type === 'critical');
  itemElement.classList.toggle('paid', paid);

  statusBox.className = 'payment-status ' + status.type;
  statusBox.textContent = status.text;
}

function addUtilityPayment() {
  state.requiredExpenses.utilities.push({
    id: createId('utility'),
    name: '',
    amount: 0,
    dueDay: 10,
    paidForMonth: ''
  });
  saveData(state);
  renderRequiredExpenses();
  calculateBudget();
}

function addCreditPayment() {
  state.requiredExpenses.credits.push({
    id: createId('credit'),
    name: '',
    amount: 0,
    dueDay: 10,
    paidForMonth: ''
  });
  saveData(state);
  renderRequiredExpenses();
  calculateBudget();
}

function addAdditionalCategory() {
  state.additionalExpenses.push({
    id: createId('additional'),
    name: '',
    amount: 0
  });
  saveData(state);
  renderAdditionalExpenses();
  calculateBudget();
}

function resetAll() {
  const confirmed = confirm('Вы уверены, что хотите сбросить все данные?');
  if (!confirmed) return;

  localStorage.removeItem(STORAGE_KEY);
  state = cloneData(defaultData);

  document.getElementById('incomeWife').value = '';
  document.getElementById('incomeHusband').value = '';
  document.getElementById('incomeAdditional').value = '';

  renderRequiredExpenses();
  renderAdditionalExpenses();
  saveData(state);
  calculateBudget();
}

function setView(mode) {
  const body = document.body;
  body.classList.remove('view-landing', 'view-app');
  if (mode === 'app') {
    body.classList.add('view-app');
    requestAnimationFrame(() => {
      document.getElementById('app')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  } else {
    body.classList.add('view-landing');
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
}

function fillDemo() {
  state = {
    incomes: { wife: 80000, husband: 40000, additional: 0 },
    requiredExpenses: {
      mortgage: [{ id: createId('mortgage'), name: 'Ипотека', amount: 20650, dueDay: 15, paidForMonth: '' }],
      utilities: [{ id: createId('util'), name: 'Коммунальные', amount: 12450, dueDay: 10, paidForMonth: '' }],
      credits: [{ id: createId('cr'), name: 'Автокредит', amount: 12000, dueDay: 5, paidForMonth: '' }]
    },
    additionalExpenses: [
      { id: createId('ad1'), name: 'Продукты', amount: 20000 },
      { id: createId('ad2'), name: 'Здоровье', amount: 5000 }
    ]
  };
  saveData(state);
  document.getElementById('incomeWife').value = formatInputMoney(state.incomes.wife);
  document.getElementById('incomeHusband').value = formatInputMoney(state.incomes.husband);
  document.getElementById('incomeAdditional').value = formatInputMoney(state.incomes.additional);
  renderRequiredExpenses();
  renderAdditionalExpenses();
  calculateBudget();
  setView('app');
}

function initShell() {
  const y = document.getElementById('year');
  if (y) y.textContent = String(new Date().getFullYear());
  setView('landing');
  const goApp = () => setView('app');
  document.getElementById('navToLanding')?.addEventListener('click', () => setView('landing'));
  document.getElementById('navToApp')?.addEventListener('click', goApp);
  document.getElementById('ctaOpenApp')?.addEventListener('click', goApp);
  document.getElementById('ctaDemoFill')?.addEventListener('click', fillDemo);
  document.getElementById('clearStorageBtn')?.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  });
}

function initApp() {
  state = getData();

  bindIncomeEvents();
  renderRequiredExpenses();
  renderAdditionalExpenses();
  calculateBudget();

  document.getElementById('addUtilityBtn').addEventListener('click', addUtilityPayment);
  document.getElementById('addCreditBtn').addEventListener('click', addCreditPayment);
  document.getElementById('addCategoryBtn').addEventListener('click', addAdditionalCategory);
  document.getElementById('resetBtn').addEventListener('click', resetAll);
}

document.addEventListener('DOMContentLoaded', () => {
  initShell();
  initApp();
});
