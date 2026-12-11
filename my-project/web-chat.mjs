const contextForm = document.querySelector('#context-form');
const contextConfirmed = document.querySelector('#context-confirmed');
const contextSummary = document.querySelector('#context-summary');
const clientInput = document.querySelector('#context-client');
const projectInput = document.querySelector('#context-project');
const modelSelect = document.querySelector('#ai-model');
const chatInput = document.querySelector('#chat-input');
const chatSend = document.querySelector('#chat-send');
const chatCancel = document.querySelector('#chat-cancel');
const chatLog = document.querySelector('#chat-log');
const chatStatus = document.querySelector('#chat-status');
const useDraft = document.querySelector('#use-ai-draft');
let context = null;
let messages = [];
let lastAnswer = '';
let busy = false;
let modelsAvailable = false;
let contextVersion = 0;
let activeRequest = null;

function updateControls() {
  chatInput.disabled = !context || !modelsAvailable || busy;
  chatSend.disabled = chatInput.disabled;
  modelSelect.disabled = !modelsAvailable || busy;
  useDraft.disabled = !lastAnswer || busy || context?.mode !== 'project';
  chatSend.textContent = busy ? 'Generando…' : 'Enviar consulta';
  chatCancel.hidden = !busy;
}

chatCancel.addEventListener('click', () => activeRequest?.abort());

function selectView(view) {
  for (const name of ['assistant', 'converter', 'boards']) {
    const selected = name === view;
    document.querySelector(`#${name}-tab`).setAttribute('aria-selected', String(selected));
    document.querySelector(`#${name}-view`).hidden = !selected;
  }
}

document.querySelector('#assistant-tab').addEventListener('click', () => selectView('assistant'));
document.querySelector('#converter-tab').addEventListener('click', () => {
  if (!context || context.mode !== 'project') {
    chatStatus.textContent = 'Confirmá cliente y proyecto para trabajar con una historia.';
    contextForm.scrollIntoView({ block: 'start', behavior: 'smooth' });
    return;
  }
  selectView('converter');
});

const boardsStatus = document.querySelector('#boards-status');
const boardsTable = document.querySelector('#boards-table');
const boardsItems = document.querySelector('#boards-items');
const refreshBoardsButton = document.querySelector('#refresh-boards');
const boardsState = document.querySelector('#boards-state');
const boardsPriority = document.querySelector('#boards-priority');
const boardsSearch = document.querySelector('#boards-search');
const boardsKanban = document.querySelector('#boards-kanban');
const kanbanNotice = document.querySelector('#boards-kanban-notice');
const listViewButton = document.querySelector('#boards-list-button');
const kanbanViewButton = document.querySelector('#boards-kanban-button');
let boardsPresentation = 'list';
let loadingBoards = false;
let boardsListing = null;
const detailDialog = document.querySelector('#boards-detail');
const detailStatus = document.querySelector('#boards-detail-status');
const detailContent = document.querySelector('#boards-detail-content');
let detailRequest = null;
const editState = document.querySelector('#boards-edit-state');
const editPriority = document.querySelector('#boards-edit-priority');
const editAssignee = document.querySelector('#boards-edit-assignee');
const editTitle = document.querySelector('#boards-edit-title');
const editDescription = document.querySelector('#boards-edit-description');
const editStatus = document.querySelector('#boards-edit-status');
const saveBoardsButton = document.querySelector('#boards-save');
const reloadDetailButton = document.querySelector('#boards-reload-detail');
const closeDetailButton = document.querySelector('#close-boards-detail');
let currentDetail = null;
let editReady = false;
let savingDetail = false;
let originalDescriptionText = '';

function assigneeLabel(assignedTo) {
  if (assignedTo === undefined) return 'Responsable no disponible; reiniciá AFU';
  return assignedTo ? `${assignedTo.displayName} (${assignedTo.uniqueName})` : 'Sin responsable';
}

function updateEditControls() {
  editState.disabled = !editReady || savingDetail;
  editPriority.disabled = !editReady || savingDetail;
  editAssignee.disabled = !editReady || savingDetail;
  editTitle.disabled = !editReady || savingDetail;
  editDescription.disabled = !editReady || savingDetail;
  saveBoardsButton.disabled = !editReady || savingDetail || !currentDetail
    || (editState.value === currentDetail.state
      && (editPriority.value === 'none' ? null : Number(editPriority.value)) === currentDetail.priority
      && editAssignee.value.trim().toLowerCase() === (currentDetail.assignedTo?.uniqueName.toLowerCase() ?? '')
      && editTitle.value.trim() === currentDetail.title
      && editDescription.value === originalDescriptionText);
  reloadDetailButton.disabled = savingDetail;
  closeDetailButton.disabled = savingDetail;
}

function renderDetail(item) {
  currentDetail = item;
  document.querySelector('#boards-detail-title').textContent = `#${item.id} · ${item.title}`;
  document.querySelector('#boards-detail-meta').textContent =
    `Estado: ${item.state} · Prioridad: ${item.priority == null ? 'Sin prioridad' : `P${item.priority}`} · Responsable: ${assigneeLabel(item.assignedTo)}`;
  document.querySelector('#boards-detail-description').textContent = azureHtmlText(item.description) || 'Sin descripción.';
  document.querySelector('#boards-detail-criteria').textContent = azureHtmlText(item.acceptanceCriteria) || 'Sin criterios de aceptación.';
  document.querySelector('#boards-detail-link').href = item.url;
  editPriority.value = item.priority == null ? 'none' : String(item.priority);
  editState.value = item.state;
  editAssignee.value = item.assignedTo?.uniqueName ?? '';
  editTitle.value = item.title;
  editTitle.setCustomValidity('');
  originalDescriptionText = azureHtmlText(item.description);
  editDescription.value = originalDescriptionText;
  detailContent.hidden = false;
}

function azureHtmlText(html) {
  // El HTML se analiza en un template inerte; sus nodos nunca se insertan en la página.
  const template = document.createElement('template');
  template.innerHTML = html;
  function text(node, preserveWhitespace = false) {
    if (node.nodeType === Node.TEXT_NODE) return preserveWhitespace ? node.textContent : node.textContent.replace(/\s+/g, ' ');
    if (['SCRIPT', 'STYLE', 'TEMPLATE'].includes(node.nodeName)) return '';
    if (node.nodeName === 'BR') return '\n';
    const content = [...node.childNodes].map((child) => text(child, preserveWhitespace || node.nodeName === 'PRE')).join('');
    if (node.nodeName === 'LI') return `\n• ${content}\n`;
    if (['P', 'DIV', 'UL', 'OL', 'TR', 'H1', 'H2', 'H3', 'H4', 'PRE', 'BLOCKQUOTE'].includes(node.nodeName)) {
      return `\n${content}\n`;
    }
    if (['TD', 'TH'].includes(node.nodeName)) return `${content}\t`;
    return content;
  }
  const content = text(template.content, !template.content.childElementCount);
  return !template.content.childElementCount || template.content.querySelector('pre')
    ? content.trim()
    : content.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function showBoardsDetail(id) {
  if (savingDetail) return;
  detailRequest?.abort();
  const controller = new AbortController();
  detailRequest = controller;
  detailContent.hidden = true;
  currentDetail = null;
  editReady = false;
  updateEditControls();
  editStatus.className = 'message';
  editStatus.textContent = 'Consultando estados disponibles para editar…';
  document.querySelector('#boards-detail-title').textContent = `Historia #${id}`;
  detailStatus.className = 'message';
  detailStatus.textContent = 'Consultando detalle en Azure DevOps…';
  detailDialog.setAttribute('aria-busy', 'true');
  if (!detailDialog.open) detailDialog.showModal();
  try {
    const response = await fetch(`/api/ado/work-items/${id}`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35_000)]),
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error(`El servidor no devolvió el detalle esperado (HTTP ${response.status}). Reiniciá AFU y abrí la URL que imprime la terminal.`);
    }
    const item = await response.json();
    if (!response.ok) throw new Error(item.error ?? 'No se pudo consultar el detalle.');
    if (detailRequest !== controller) return;
    renderDetail(item);
    detailStatus.textContent = 'Detalle consultado en Azure DevOps.';
    try {
      const statesResponse = await fetch('/api/ado/work-item-states', {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35_000)]),
      });
      if (!statesResponse.headers.get('content-type')?.includes('application/json')) {
        throw new Error('Reiniciá AFU para cargar la edición de historias.');
      }
      const options = await statesResponse.json();
      if (!statesResponse.ok) throw new Error(options.error ?? 'No se pudieron consultar los estados disponibles.');
      if (detailRequest !== controller) return;
      if (!Number.isSafeInteger(item.revision) || item.assignedTo === undefined
        || !Array.isArray(options.states) || !options.states.length) {
        throw new Error('La edición no está disponible: reiniciá AFU para obtener estados, responsable y revisión válidos.');
      }
      editState.replaceChildren();
      for (const state of new Set([item.state, ...options.states])) editState.add(new Option(state, state));
      editState.value = item.state;
      editReady = true;
      editStatus.textContent = 'Elegí estado, prioridad y responsable. Azure validará las reglas del proceso al guardar.';
    } catch (error) {
      if (controller.signal.aborted || detailRequest !== controller) return;
      editStatus.className = 'message error';
      editStatus.textContent = `No se habilitó la edición. ${error.message}`;
    }
  } catch (error) {
    if (controller.signal.aborted || detailRequest !== controller) return;
    detailContent.hidden = true;
    detailStatus.className = 'message error';
    detailStatus.textContent = error instanceof TypeError || error.name === 'TimeoutError'
      ? 'No se pudo contactar al servidor local o se agotó el tiempo de espera. Cerrá el detalle y volvé a intentar.'
      : error instanceof SyntaxError
        ? 'El servidor devolvió una respuesta JSON inválida. Reiniciá AFU y volvé a intentar.'
        : error.message;
  } finally {
    if (detailRequest === controller) {
      detailDialog.setAttribute('aria-busy', 'false');
      updateEditControls();
    }
  }
}

closeDetailButton.addEventListener('click', () => detailDialog.close());
detailDialog.addEventListener('cancel', (event) => {
  if (savingDetail) event.preventDefault();
});
detailDialog.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    if (!savingDetail) detailDialog.close();
  }
});
detailDialog.addEventListener('close', () => {
  if (detailDialog.open) return;
  detailRequest?.abort();
  detailRequest = null;
  currentDetail = null;
  editReady = false;
  detailContent.hidden = true;
  detailDialog.setAttribute('aria-busy', 'false');
});
editState.addEventListener('change', updateEditControls);
editPriority.addEventListener('change', updateEditControls);
editAssignee.addEventListener('input', updateEditControls);
editTitle.addEventListener('input', () => {
  editTitle.setCustomValidity('');
  updateEditControls();
});
editDescription.addEventListener('input', updateEditControls);
reloadDetailButton.addEventListener('click', () => {
  if (currentDetail) showBoardsDetail(currentDetail.id);
});

document.querySelector('#boards-edit-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saveBoardsButton.disabled) return;
  const item = currentDetail;
  if (!editTitle.value.trim()) {
    editTitle.setCustomValidity('Completá el título de la historia; no puede contener solo espacios.');
    editTitle.reportValidity();
    return;
  }
  const changes = {
    revision: item.revision, state: editState.value,
    priority: editPriority.value === 'none' ? null : Number(editPriority.value),
    assignedTo: editAssignee.value.trim() || null,
  };
  if (editTitle.value.trim() !== item.title) changes.title = editTitle.value.trim();
  if (editDescription.value !== originalDescriptionText) changes.description = editDescription.value;
  const label = (priority) => priority == null ? 'Sin prioridad' : `P${priority}`;
  const storyNotice = `${changes.title !== undefined ? `\nTítulo: ${item.title} → ${changes.title}` : ''}${changes.description !== undefined
    ? changes.description.trim() ? '\nSe reemplazará la descripción con el texto editado.' : '\nSe borrará el contenido de la descripción.'
    : ''}`;
  if (!confirm(`Guardar cambios en Azure para #${item.id} (${item.title})?${storyNotice}\nEstado: ${item.state} → ${changes.state}\nPrioridad: ${label(item.priority)} → ${label(changes.priority)}\nResponsable: ${assigneeLabel(item.assignedTo)} → ${changes.assignedTo ?? 'Sin responsable'}`)) return;
  savingDetail = true;
  updateEditControls();
  editStatus.className = 'message';
  editStatus.textContent = 'Guardando cambios en Azure DevOps…';
  try {
    const response = await fetch(`/api/ado/work-items/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
      signal: AbortSignal.timeout(35_000),
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error(`El servidor devolvió una respuesta inesperada (HTTP ${response.status}). Reiniciá AFU y recargá el detalle.`);
    }
    const saved = await response.json();
    if (!response.ok) throw new Error(saved.error ?? 'Azure rechazó el guardado.');
    if (saved.assignedTo === undefined
      || (saved.assignedTo?.uniqueName.toLowerCase() ?? null) !== (changes.assignedTo?.toLowerCase() ?? null)) {
      throw new Error('El servidor no confirmó el responsable solicitado. Reiniciá AFU y recargá el detalle.');
    }
    if ((changes.title !== undefined && saved.title !== changes.title)
      || (changes.description !== undefined && azureHtmlText(saved.description) !== changes.description.trim())) {
      throw new Error('El servidor no confirmó el título o la descripción solicitados. Reiniciá AFU y recargá el detalle.');
    }
    renderDetail(saved);
    if (boardsListing) {
      boardsListing.items = boardsListing.items.map((row) => row.id === saved.id ? { ...row, title: saved.title, state: saved.state, priority: saved.priority, assignedTo: saved.assignedTo } : row);
      if (![...boardsState.options].some((option) => option.value === saved.state)) boardsState.add(new Option(saved.state, saved.state));
      renderBoards();
    }
    editStatus.className = 'message success';
    editStatus.textContent = 'Cambios guardados y confirmados por Azure DevOps.';
  } catch (error) {
    editReady = false;
    editStatus.className = 'message error';
    editStatus.textContent = `${error.name === 'TimeoutError' || error instanceof TypeError
      ? 'No se pudo confirmar el guardado; los cambios podrían haberse aplicado en Azure.'
      : error.message} Recargá el detalle para comprobar los valores antes de reintentar.`;
  } finally {
    savingDetail = false;
    updateEditControls();
  }
});

function storyActions(item) {
  const actions = document.createDocumentFragment();
  const detailButton = document.createElement('button');
  detailButton.type = 'button';
  detailButton.className = 'button';
  detailButton.textContent = 'Ver detalle';
  detailButton.setAttribute('aria-label', `Ver detalle de historia #${item.id}`);
  detailButton.addEventListener('click', () => showBoardsDetail(item.id));
  const link = document.createElement('a');
  link.href = item.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = `Abrir #${item.id}`;
  actions.append(detailButton, document.createTextNode(' '), link);
  return actions;
}

function renderBoards() {
  if (!boardsListing) return;
  const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const query = normalize(boardsSearch.value.trim());
  const items = boardsListing.items.filter((item) =>
    (!query || normalize(item.title).includes(query) || String(item.id) === query.replace(/^#/, ''))
    && (!boardsState.value || item.state === boardsState.value)
    && (!boardsPriority.value || (boardsPriority.value === 'none'
      ? item.priority == null
      : item.priority === Number(boardsPriority.value))));
  boardsItems.replaceChildren();
  boardsKanban.replaceChildren();
  if (boardsPresentation === 'list') {
    for (const item of items) {
      const row = document.createElement('tr');
      for (const value of [item.id, item.title, item.state, item.priority == null ? 'Sin prioridad' : `P${item.priority}`, assigneeLabel(item.assignedTo)]) {
        const cell = document.createElement('td');
        cell.textContent = String(value);
        row.append(cell);
      }
      const cell = document.createElement('td');
      cell.append(storyActions(item));
      row.append(cell);
      boardsItems.append(row);
    }
  } else {
    const columns = new Map();
    for (const item of items) {
      if (!columns.has(item.state)) columns.set(item.state, []);
      columns.get(item.state).push(item);
    }
    for (const [state, stories] of [...columns].sort(([a], [b]) => a.localeCompare(b, 'es'))) {
      const column = document.createElement('section');
      column.className = 'boards-column';
      column.setAttribute('aria-label', `${state}: ${stories.length} historias`);
      const heading = document.createElement('h3');
      heading.textContent = `${state} (${stories.length})`;
      column.append(heading);
      for (const item of stories) {
        const card = document.createElement('article');
        card.className = 'boards-card';
        card.setAttribute('aria-label', `Historia #${item.id}: ${item.title}`);
        const title = document.createElement('h4');
        title.textContent = `#${item.id} · ${item.title}`;
        const priority = document.createElement('p');
        priority.textContent = item.priority == null ? 'Sin prioridad' : `Prioridad: P${item.priority}`;
        const assignee = document.createElement('p');
        assignee.textContent = `Responsable: ${assigneeLabel(item.assignedTo)}`;
        const actions = document.createElement('div');
        actions.className = 'boards-card-actions';
        actions.append(storyActions(item));
        card.append(title, priority, assignee, actions);
        column.append(card);
      }
      boardsKanban.append(column);
    }
  }
  boardsTable.hidden = !items.length || boardsPresentation !== 'list';
  boardsKanban.hidden = !items.length || boardsPresentation !== 'kanban';
  kanbanNotice.hidden = boardsPresentation !== 'kanban';
  boardsStatus.className = 'message';
  const count = `Mostrando ${items.length} de ${boardsListing.items.length} historias cargadas.`;
  boardsStatus.textContent = !boardsListing.items.length
    ? 'No hay historias del tipo configurado en este proyecto.'
    : items.length
      ? count
      : `No hay historias que coincidan con la búsqueda y los filtros. ${count}`;
  if (boardsListing.truncated) {
    boardsStatus.textContent += ` El listado está limitado a las ${boardsListing.limit} historias modificadas más recientemente; hay más en Azure DevOps.`;
  }
}

async function refreshBoards() {
  if (loadingBoards) return;
  loadingBoards = true;
  boardsListing = null;
  refreshBoardsButton.disabled = true;
  boardsState.disabled = true;
  boardsPriority.disabled = true;
  boardsSearch.disabled = true;
  listViewButton.disabled = true;
  kanbanViewButton.disabled = true;
  boardsTable.hidden = true;
  boardsKanban.hidden = true;
  boardsItems.replaceChildren();
  boardsKanban.replaceChildren();
  kanbanNotice.hidden = true;
  boardsStatus.className = 'message';
  boardsStatus.textContent = 'Consultando historias en Azure DevOps…';
  document.querySelector('#boards-view').setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/api/ado/work-items', { signal: AbortSignal.timeout(35_000) });
    if (response.status === 404) {
      throw new Error('Este servidor no tiene la consulta de Azure Boards. Detené AFU, volvé a iniciarlo y abrí la URL que imprime la terminal; después recargá la página.');
    }
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error(`El servidor devolvió una respuesta inesperada (HTTP ${response.status}). Reiniciá AFU y abrí la URL que imprime la terminal.`);
    }
    const listing = await response.json();
    if (!response.ok) throw new Error(listing.error ?? 'No se pudo consultar Azure DevOps.');
    document.querySelector('#boards-destination').textContent =
      `${listing.organization} / ${listing.project} / ${listing.workItemType}. Solo lectura; independiente del contexto del chat.`;
    const selectedState = boardsState.value;
    const states = new Set(listing.items.map((item) => item.state));
    if (selectedState) states.add(selectedState);
    boardsState.replaceChildren(new Option('Todos los estados', ''));
    for (const state of [...states].sort((a, b) => a.localeCompare(b, 'es'))) {
      boardsState.add(new Option(state, state));
    }
    boardsState.value = selectedState;
    boardsListing = listing;
    renderBoards();
  } catch (error) {
    boardsListing = null;
    boardsItems.replaceChildren();
    boardsKanban.replaceChildren();
    boardsTable.hidden = true;
    boardsKanban.hidden = true;
    kanbanNotice.hidden = true;
    boardsStatus.className = 'message error';
    boardsStatus.textContent = error instanceof TypeError || error.name === 'TimeoutError'
      ? 'No se pudo contactar al servidor local o se agotó el tiempo de espera. Revisá que AFU esté iniciado y volvé a intentar.'
      : error instanceof SyntaxError
        ? 'El servidor devolvió una respuesta JSON inválida. Reiniciá AFU y volvé a intentar.'
      : error.message;
  } finally {
    loadingBoards = false;
    refreshBoardsButton.disabled = false;
    boardsState.disabled = !boardsListing;
    boardsPriority.disabled = !boardsListing;
    boardsSearch.disabled = !boardsListing;
    listViewButton.disabled = !boardsListing;
    kanbanViewButton.disabled = !boardsListing;
    document.querySelector('#boards-view').setAttribute('aria-busy', 'false');
  }
}

document.querySelector('#boards-tab').addEventListener('click', () => {
  selectView('boards');
  refreshBoards();
});
refreshBoardsButton.addEventListener('click', refreshBoards);
boardsState.addEventListener('change', renderBoards);
boardsPriority.addEventListener('change', renderBoards);
boardsSearch.addEventListener('input', renderBoards);
for (const [button, presentation] of [[listViewButton, 'list'], [kanbanViewButton, 'kanban']]) {
  button.addEventListener('click', () => {
    boardsPresentation = presentation;
    listViewButton.setAttribute('aria-pressed', String(presentation === 'list'));
    kanbanViewButton.setAttribute('aria-pressed', String(presentation === 'kanban'));
    renderBoards();
  });
}

contextForm.addEventListener('change', () => {
  const general = contextForm.elements['context-mode'].value === 'general';
  document.querySelector('#project-fields').hidden = general;
  clientInput.required = !general;
  projectInput.required = !general;
});

function appendMessage(role, text) {
  const article = document.createElement('article');
  article.className = 'chat-message';
  article.dataset.role = role;
  const label = document.createElement('strong');
  label.textContent = role === 'user' ? 'Analista' : 'AFU · Borrador';
  const content = document.createElement('p');
  content.textContent = text;
  article.append(label, content);
  chatLog.append(article);
  chatLog.scrollTop = chatLog.scrollHeight;
}

contextForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const mode = contextForm.elements['context-mode'].value;
  context = {
    mode,
    client: mode === 'project' ? clientInput.value.trim() : '',
    project: mode === 'project' ? projectInput.value.trim() : '',
    newProject: document.querySelector('#new-project').checked,
  };
  if (mode === 'project' && (!context.client || !context.project)) return;
  contextSummary.textContent = mode === 'general'
    ? 'Contexto confirmado: consulta general, sin documentación de clientes.'
    : `Contexto confirmado: ${context.client} / ${context.project}${context.newProject ? ' · Proyecto nuevo' : ''}.`;
  contextForm.hidden = true;
  contextConfirmed.hidden = false;
  appendMessage('assistant', mode === 'general'
    ? 'Podemos trabajar con metodología general. ¿Qué necesitás analizar?'
    : context.newProject
      ? 'Comencemos el relevamiento. ¿Qué problema debe resolver el proyecto y quiénes participarán?'
      : '¿Qué solicitud querés trabajar y qué fuentes tenés disponibles?');
  updateControls();
});

document.querySelector('#change-context').addEventListener('click', () => {
  if (!confirm('Cambiar contexto borrará la conversación y el borrador de esta página. ¿Continuar?')) return;
  contextVersion += 1;
  activeRequest?.abort();
  context = null;
  messages = [];
  lastAnswer = '';
  chatLog.replaceChildren();
  chatInput.value = '';
  chatStatus.textContent = '';
  for (const selector of ['#source', '#hu-id', '#hu-title']) {
    const input = document.querySelector(selector);
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  document.querySelector('#result').textContent = '';
  document.querySelector('#result-meta').textContent = 'Esperando conversión';
  document.querySelector('#result-message').textContent = '';
  contextForm.hidden = false;
  contextConfirmed.hidden = true;
  selectView('assistant');
  updateControls();
});

async function refreshModels() {
  document.querySelector('#ai-status').textContent = 'Comprobando GitHub Copilot…';
  try {
    const response = await fetch('/api/copilot/status');
    if (!response.ok) throw new Error('server');
    const status = await response.json();
    const rawModels = Array.isArray(status.models) ? status.models : [];
    const options = rawModels.map((model) => typeof model === 'string'
      ? { id: model, name: model }
      : model);
    modelsAvailable = status.available && status.authenticated && options.length > 0;
    modelSelect.replaceChildren();
    for (const model of options) modelSelect.add(new Option(model.name, model.id));
    if (rawModels.includes(status.defaultModel)) modelSelect.value = status.defaultModel;
    if (options.some((model) => model.id === status.defaultModel)) modelSelect.value = status.defaultModel;
    if (!modelsAvailable) modelSelect.add(new Option('Sin modelos disponibles', ''));
    document.querySelector('#ai-status').textContent = !status.available ? 'Copilot CLI no está disponible'
      : !status.authenticated ? `Falta iniciar sesión. Ejecutá: ${status.loginCommand ?? 'copilot login --device-code'}`
        : status.status ?? 'GitHub Copilot conectado';
  } catch {
    modelsAvailable = false;
    document.querySelector('#ai-status').textContent = 'Servidor local no disponible';
  }
  updateControls();
}

document.querySelector('#refresh-models').addEventListener('click', refreshModels);

document.querySelector('#chat-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const content = chatInput.value.trim();
  if (!content || !context || busy || !modelsAvailable) return;
  if (messages.length >= 20) {
    chatStatus.textContent = 'Llegaste al límite de esta conversación. Cambiá el contexto para iniciar una nueva.';
    return;
  }
  const version = contextVersion;
  const requestMessages = [...messages, { role: 'user', content }];
  const controller = new AbortController();
  activeRequest = controller;
  let timedOut = false;
  const started = Date.now();
  const progressTimer = setInterval(() => {
    if (version === contextVersion) {
      chatStatus.textContent = `Generando con Copilot… ${Math.floor((Date.now() - started) / 1000)} s. Podés cancelar la generación.`;
    }
  }, 1000);
  const deadline = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 100000);
  busy = true;
  updateControls();
  chatStatus.textContent = 'Enviando al servicio de Copilot. Usá solo información autorizada; no incluyas secretos.';
  try {
    const response = await fetch('/api/copilot/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ context, messages: requestMessages, model: modelSelect.value }),
    });
    const result = await response.json();
    if (version !== contextVersion) return;
    if (!response.ok) throw new Error(result.error || 'No se pudo generar el borrador.');
    appendMessage('user', content);
    appendMessage('assistant', result.content);
    messages = [...requestMessages, { role: 'assistant', content: result.content }];
    lastAnswer = result.content;
    chatInput.value = '';
    chatStatus.textContent = 'Borrador generado. Verificá reglas, IDs y supuestos antes de utilizarlo.';
  } catch (error) {
    if (version === contextVersion) {
      chatStatus.textContent = controller.signal.aborted
        ? timedOut ? 'Se agotó el tiempo de espera. Probá una consulta más breve y liberá memoria.' : 'Generación cancelada. La consulta se conserva para que puedas editarla.'
        : error.message;
    }
  } finally {
    clearInterval(progressTimer);
    clearTimeout(deadline);
    activeRequest = null;
    busy = false;
    updateControls();
  }
});

useDraft.addEventListener('click', () => {
  if (!lastAnswer || context?.mode !== 'project') return;
  const source = document.querySelector('#source');
  if (source.value.trim() && !confirm('¿Reemplazar el texto del conversor por este borrador?')) return;
  source.value = lastAnswer;
  source.dispatchEvent(new Event('input', { bubbles: true }));
  selectView('converter');
});

await refreshModels();