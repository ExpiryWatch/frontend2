const panel = document.querySelector('#stock-panel');
const form = document.querySelector('#stock-form');
const title = document.querySelector('#stock-title');
const description = document.querySelector('#stock-description');
const deleteDialog = document.querySelector('#stock-delete-dialog');
const deleteName = document.querySelector('#stock-delete-name');
const deleteError = document.querySelector('#stock-delete-error');
const deleteCancel = document.querySelector('#stock-delete-cancel');
const deleteConfirm = document.querySelector('#stock-delete-confirm');
const addButton = document.querySelector('#stock-add');
const saveButton = document.querySelector('#stock-save');
const closeButton = document.querySelector('#stock-close');
const cancelButton = document.querySelector('#stock-cancel');
const statusMessage = document.querySelector('#stock-status');
const pageError = document.querySelector('#stock-page-error');
const formError = document.querySelector('#stock-form-error');
const retryButton = document.querySelector('#stock-retry');
const loadingMessage = document.querySelector('#stock-loading');
const apiBase = (document.documentElement.dataset.apiBase ?? '').replace(/\/+$/, '');
const inventoryPath = '/inventory/';

const searchInput = document.querySelector('.products__search');
const statusFilter = document.querySelector('.products__filter');
const sortSelect = document.querySelector('.products__sort');
const locationFilter = document.querySelector('.products__location');
const categoryFilter = document.querySelector('.products__category');
const productList = document.querySelector('.products__list');
const count = document.querySelector('.products__count');
const emptyStock = document.querySelector('#empty-stock');
const emptySearch = document.querySelector('#empty-search');
const statValues = document.querySelectorAll('[data-stat]');

const fields = [
  'name', 'quantity', 'unit', 'category_id', 'storage_location_id',
  'purchase_date', 'expiry_date', 'comment'
];
const controls = Object.fromEntries(fields.map((name) => [name, form.elements.namedItem(name)]));
const fieldErrors = Object.fromEntries(fields.map((name) => [name, document.getElementById(`error-${name}`)]));
const expiryStyles = {
  fresh: 'good',
  expiring_soon: 'soon',
  expired: 'expired',
  no_date: 'none'
};

let products = [];
let storageLocations = new Map();
let editing = null;
let deleting = null;
let saving = false;
let removing = false;
let opening = false;

async function request(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method,
      cache: 'no-store',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new Error('Сервер недоступен. Проверь подключение и попробуй ещё раз.');
  }

  if (response.status === 204) return null;

  const contentType = response.headers.get('content-type') ?? '';
  const data = contentType.includes('json') ? await response.json() : null;
  if (response.ok) return data;

  const detail = data?.detail;
  const fallback = `Не удалось выполнить запрос (${response.status}).`;
  const error = new Error(typeof detail === 'string' ? detail : detail?.message || fallback);
  error.issues = Array.isArray(data?.errors) ? data.errors : Array.isArray(detail) ? detail : [];
  throw error;
}

function productPath(id) {
  return `${inventoryPath}${encodeURIComponent(id)}`;
}

function issueMessage(issue) {
  return typeof issue === 'string' ? issue : issue?.message || issue?.msg || 'Проверь введённое значение.';
}

function errorMessage(error) {
  return error.issues?.length ? error.issues.map(issueMessage).join('\n') : error.message;
}

function setFieldError(name, message) {
  fieldErrors[name].textContent = message;
  if (message) {
    controls[name].setAttribute('aria-invalid', 'true');
  } else {
    controls[name].removeAttribute('aria-invalid');
  }
}

function clearErrors() {
  formError.textContent = '';
  for (const name of fields) setFieldError(name, '');
}

function showSaveError(error) {
  if (!error.issues?.length) {
    formError.textContent = errorMessage(error);
    return;
  }

  const generalMessages = [];
  let firstField = null;
  for (const issue of error.issues) {
    const location = typeof issue?.field === 'string' ? issue.field.split('.') : issue?.loc;
    const [scope, field] = Array.isArray(location) ? location : [];
    const name = scope === 'body' ? field : scope;
    const message = issueMessage(issue);
    if (fields.includes(name)) {
      const previous = fieldErrors[name].textContent;
      setFieldError(name, previous ? `${previous}\n${message}` : message);
      firstField ??= name;
    } else {
      generalMessages.push(message);
    }
  }

  formError.textContent = generalMessages.join('\n');
  if (firstField) controls[firstField].focus();
}

function populateSelect(select, entries) {
  const initial = select.options[0];
  select.replaceChildren(initial, ...entries.map(({ id, name }) => new Option(name, id)));
}

async function loadInventory() {
  pageError.textContent = '';
  retryButton.hidden = true;
  loadingMessage.hidden = false;
  try {
    const [items, categories, locations] = await Promise.all([
      request(inventoryPath), request('/categories/'), request('/storage-locations/')
    ]);
    storageLocations = new Map(locations.map(({ id, name }) => [id, name]));
    populateSelect(controls.category_id, categories);
    populateSelect(controls.storage_location_id, locations);
    populateSelect(categoryFilter, categories);
    populateSelect(locationFilter, locations);
    products = items;
    renderProducts();
    addButton.disabled = false;
  } catch (error) {
    pageError.textContent = errorMessage(error);
    retryButton.hidden = false;
  } finally {
    loadingMessage.hidden = true;
  }
}

function createCard(product) {
  const card = document.createElement('article');
  card.className = 'product-card';

  const name = document.createElement('h3');
  name.textContent = product.name;
  const quantity = document.createElement('p');
  quantity.className = 'product-card__quantity';
  quantity.textContent = [product.quantity.toLocaleString('ru-RU'), product.unit].filter(Boolean).join(' ');

  const location = document.createElement('p');
  location.textContent = storageLocations.get(product.storage_location_id) ?? 'Место не указано';
  const date = document.createElement('p');
  if (product.expiry_date) {
    const time = document.createElement('time');
    time.dateTime = product.expiry_date;
    time.textContent = product.expiry_date.split('-').reverse().join('.');
    date.append(time);
  } else {
    date.textContent = 'Срок не указан';
  }

  const footer = document.createElement('div');
  footer.className = 'product-card__footer';
  const status = document.createElement('span');
  const style = expiryStyles[product.status] ?? 'none';
  status.className = `product-card__status product-card__status--${style}`;
  status.textContent = product.status_label;

  const actions = document.createElement('div');
  actions.className = 'product-card__actions';
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'product-card__edit';
  edit.textContent = 'Редактировать';
  edit.addEventListener('click', () => editProduct(product.id, edit));
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'product-card__delete';
  remove.textContent = 'Удалить';
  remove.addEventListener('click', () => openDeleteDialog(product));

  actions.append(edit, remove);
  footer.append(status, actions);
  card.append(name, quantity, location, date, footer);
  return card;
}

function renderProducts() {
  const normalize = (value) => value.trim().toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
  const query = normalize(searchInput.value);
  const visible = products.filter((product) =>
    normalize(product.name).includes(query) &&
    (statusFilter.value === 'all' || product.status === statusFilter.value) &&
    (categoryFilter.value === 'all' || String(product.category_id) === categoryFilter.value) &&
    (locationFilter.value === 'all' || String(product.storage_location_id) === locationFilter.value)
  );

  visible.sort((first, second) => {
    if (sortSelect.value === 'expiry') {
      const firstDate = first.expiry_date ?? '9999-12-31';
      const secondDate = second.expiry_date ?? '9999-12-31';
      if (firstDate !== secondDate) return firstDate.localeCompare(secondDate);
    }
    return first.name.localeCompare(second.name, 'ru');
  });

  const totals = { total: products.length, fresh: 0, expiring_soon: 0, expired: 0, no_date: 0 };
  for (const product of products) totals[product.status] += 1;
  for (const stat of statValues) stat.textContent = totals[stat.dataset.stat];

  productList.replaceChildren(...visible.map(createCard));
  count.textContent = `${visible.length} из ${products.length}`;
  emptyStock.hidden = products.length !== 0;
  emptySearch.hidden = products.length === 0 || visible.length !== 0;
}

function fillField(name, value) {
  const input = controls[name];
  const text = value == null ? '' : String(value);
  if (input instanceof HTMLSelectElement && !Array.from(input.options).some((option) => option.value === text)) {
    const option = new Option(text || 'Не указана', text);
    option.dataset.savedValue = '';
    input.add(option);
  }
  input.value = text;
}

function readForm() {
  return Object.fromEntries(new FormData(form));
}

function isWholeUnit(unit) {
  return unit === 'шт' || unit === 'уп';
}

function updateQuantityInput() {
  const whole = isWholeUnit(controls.unit.value);
  controls.quantity.min = whole ? '1' : '0.01';
  controls.quantity.max = whole ? '99999999' : '99999999.99';
  controls.quantity.step = controls.quantity.min;
  controls.quantity.inputMode = whole ? 'numeric' : 'decimal';
}

function openForm(product = null) {
  statusMessage.textContent = '';
  for (const option of form.querySelectorAll('[data-saved-value]')) option.remove();
  form.reset();
  // После изменения списка вариантов возвращаем единицу измерения по умолчанию.
  controls.unit.value = 'шт';
  clearErrors();

  title.textContent = product ? 'Редактировать продукт' : 'Добавить продукт';
  description.firstChild.textContent = product
    ? 'Измени информацию о продукте '
    : 'Заполни информацию о новом продукте ';

  if (product) {
    for (const name of fields) fillField(name, product[name]);
  }
  updateQuantityInput();
  editing = product ? { id: product.id, initial: readProduct(readForm()) } : null;
  setSaving(false);
  panel.showModal();
  panel.scrollTop = 0;
}

async function editProduct(id, button) {
  if (opening || saving || removing) return;

  opening = true;
  pageError.textContent = '';
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Загрузка…';
  try {
    const product = await request(productPath(id));
    if (!panel.open && !deleteDialog.open) {
      button.disabled = false;
      button.focus();
      openForm(product);
    }
  } catch (error) {
    pageError.textContent = errorMessage(error);
  } finally {
    button.disabled = false;
    button.textContent = label;
    opening = false;
  }
}

function readProduct(values) {
  return {
    name: values.name.trim(),
    quantity: values.quantity === '' ? null : Number(values.quantity),
    unit: values.unit,
    category_id: values.category_id ? Number(values.category_id) : null,
    storage_location_id: values.storage_location_id ? Number(values.storage_location_id) : null,
    purchase_date: values.purchase_date || null,
    expiry_date: values.expiry_date || null,
    comment: values.comment.trim() || null
  };
}

function validateProduct(product) {
  const errors = {};
  if (!product.name) errors.name = 'Укажи наименование продукта';

  const quantityChanged = !editing ||
    product.quantity !== editing.initial.quantity || product.unit !== editing.initial.unit;
  if (controls.quantity.validity.badInput) {
    errors.quantity = 'Укажи число';
  } else if (product.quantity === null) {
    errors.quantity = 'Укажи количество';
  } else if (!Number.isFinite(product.quantity) || product.quantity <= 0) {
    errors.quantity = 'Количество должно быть больше нуля.';
  } else if (quantityChanged && isWholeUnit(product.unit) && !Number.isInteger(product.quantity)) {
    errors.quantity = 'Для штук и упаковок укажи целое количество.';
  }

  if (controls.purchase_date.validity.badInput) {
    errors.purchase_date = 'Укажи корректную дату приобретения.';
  }
  if (controls.expiry_date.validity.badInput) {
    errors.expiry_date = 'Укажи корректный срок годности.';
  }

  for (const [name, message] of Object.entries(errors)) setFieldError(name, message);
  const firstField = Object.keys(errors)[0];
  if (firstField) controls[firstField].focus();
  return !firstField;
}

function setSaving(value) {
  saving = value;
  form.setAttribute('aria-busy', String(value));
  const label = editing ? 'Сохранить изменения' : 'Сохранить продукт';
  saveButton.textContent = value ? 'Сохранение…' : label;
  for (const control of [...Object.values(controls), saveButton, closeButton, cancelButton]) {
    control.disabled = value;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saving) return;

  clearErrors();
  const product = readProduct(readForm());
  if (!validateProduct(product)) return;

  const current = editing;
  const body = current
    ? Object.fromEntries(Object.entries(product).filter(([name, value]) => value !== current.initial[name]))
    : product;

  setSaving(true);
  try {
    const saved = await request(current ? productPath(current.id) : inventoryPath, {
      method: current ? 'PATCH' : 'POST',
      body
    });
    products = current
      ? products.map((item) => item.id === current.id ? saved : item)
      : [...products, saved];
    renderProducts();
    panel.close();
    addButton.focus();
    statusMessage.textContent = current ? 'Изменения сохранены.' : 'Продукт добавлен.';
  } catch (error) {
    setSaving(false);
    showSaveError(error);
  } finally {
    if (saving) setSaving(false);
  }
});

function addProduct() {
  if (!addButton.disabled && !opening && !saving && !removing) openForm();
}

addButton.addEventListener('click', addProduct);
document.querySelector('#stock-add-empty').addEventListener('click', addProduct);
controls.unit.addEventListener('change', () => {
  updateQuantityInput();
  setFieldError('quantity', '');
});
controls.quantity.addEventListener('input', () => setFieldError('quantity', ''));
closeButton.addEventListener('click', () => panel.close());
cancelButton.addEventListener('click', () => panel.close());
panel.addEventListener('cancel', (event) => {
  if (saving) event.preventDefault();
});

function openDeleteDialog(product) {
  if (opening || saving || removing) return;
  deleting = product;
  statusMessage.textContent = '';
  deleteError.textContent = '';
  deleteName.textContent = product.name;
  deleteDialog.showModal();
}

deleteCancel.addEventListener('click', () => deleteDialog.close());
deleteDialog.addEventListener('cancel', (event) => {
  if (removing) event.preventDefault();
});

deleteConfirm.addEventListener('click', async () => {
  if (removing || !deleting) return;

  removing = true;
  deleteConfirm.disabled = true;
  deleteConfirm.textContent = 'Удаление…';
  deleteCancel.disabled = true;
  deleteError.textContent = '';
  try {
    await request(productPath(deleting.id), { method: 'DELETE' });
    products = products.filter((product) => product.id !== deleting.id);
    renderProducts();
    deleteDialog.close();
    addButton.focus();
    statusMessage.textContent = 'Продукт удалён.';
  } catch (error) {
    deleteError.textContent = errorMessage(error);
  } finally {
    removing = false;
    deleteConfirm.disabled = false;
    deleteConfirm.textContent = 'Удалить';
    deleteCancel.disabled = false;
  }
});

searchInput.addEventListener('input', () => {
  if (!addButton.disabled) renderProducts();
});
for (const filter of [statusFilter, sortSelect, locationFilter, categoryFilter]) {
  filter.addEventListener('change', () => {
    if (!addButton.disabled) renderProducts();
  });
}
retryButton.addEventListener('click', loadInventory);

loadInventory();
