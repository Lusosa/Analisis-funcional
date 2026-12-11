const fields = ['System.Title', 'System.State', 'Microsoft.VSTS.Common.Priority', 'System.AssignedTo'];
const limit = 100;

function failure(message, statusCode = 502) {
  return Object.assign(new Error(message), { statusCode });
}

function wiqlLiteral(value) {
  return `'${value.replace(/'/g, "''")}'`;
}

export function toAdoHtml(text) {
  const escaped = text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  return `<pre>${escaped}</pre>`;
}

function assignedIdentity(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'object'
    || typeof value.displayName !== 'string' || !value.displayName.trim()
    || typeof value.uniqueName !== 'string' || !value.uniqueName.trim()) {
    throw failure('Azure DevOps devolvió un responsable con datos inválidos.');
  }
  return { displayName: value.displayName, uniqueName: value.uniqueName };
}

function azureClient({ organization, project, pat }, fetchImpl) {
  if (!pat) {
    throw failure('Azure DevOps no está configurado. Definí AZDO_PAT en el entorno del servidor y reinicialo.', 503);
  }
  const base = new URL(
    `${encodeURIComponent(organization)}/${encodeURIComponent(project)}/`,
    'https://dev.azure.com/',
  );
  const signal = AbortSignal.timeout(30_000);
  const headers = {
    Authorization: `Basic ${Buffer.from(`:${pat}`).toString('base64')}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  async function request(path, body, method = body === undefined ? 'GET' : 'POST') {
    let response;
    try {
      response = await fetchImpl(new URL(path, base), {
        method,
        headers: { ...headers, 'Content-Type': method === 'PATCH' ? 'application/json-patch+json' : 'application/json' },
        body: JSON.stringify(body), signal,
      });
    } catch {
      throw failure(method === 'PATCH'
        ? 'No se pudo confirmar el guardado. Recargá el detalle para comprobar los valores en Azure antes de reintentar.'
        : 'No se pudo consultar Azure DevOps. Revisá la conexión; la consulta tiene un límite de 30 segundos.');
    }
    if (!response.ok) {
      const guidance = response.status === 401
        ? 'Revisá si el PAT está vencido o fue revocado.'
        : response.status === 403
          ? `Revisá los permisos de ${method === 'PATCH' ? 'escritura' : 'lectura'} de Work Items y el acceso al proyecto.`
          : method === 'PATCH' && response.status === 400
            ? 'Revisá las reglas del proceso y el correo del responsable; debe ser una cuenta válida en Azure DevOps.'
            : 'Revisá la organización, el proyecto y el tipo de elemento configurados.';
      if (method === 'PATCH' && [409, 412].includes(response.status)) {
        throw failure('La historia cambió en Azure. Recargá el detalle antes de guardar nuevamente.', 409);
      }
      throw failure(`Azure DevOps rechazó ${method === 'PATCH' ? 'el guardado' : 'la consulta'} (HTTP ${response.status}). ${guidance}`);
    }
    try {
      return await response.json();
    } catch {
      throw failure(method === 'PATCH'
        ? 'No se pudo confirmar el guardado: Azure devolvió una respuesta inválida. Recargá el detalle antes de reintentar.'
        : 'Azure DevOps devolvió una respuesta que no es JSON válido.');
    }
  }
  return { base, request };
}

export async function listAzureWorkItems(config, fetchImpl = fetch) {
  const { organization, project, workItemType } = config;
  const { base, request } = azureClient(config, fetchImpl);
  const query = await request(`_apis/wit/wiql?$top=${limit + 1}&api-version=7.1`, {
    query: `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = ${wiqlLiteral(project)} AND [System.WorkItemType] = ${wiqlLiteral(workItemType)} ORDER BY [System.ChangedDate] DESC, [System.Id] DESC`,
  });
  if (!Array.isArray(query.workItems)
    || query.workItems.some((item) => !Number.isSafeInteger(item?.id) || item.id <= 0)
    || (query.workItems.length && typeof query.asOf !== 'string')) {
    throw failure('Azure DevOps devolvió un listado de identificadores inválido.');
  }
  const ids = query.workItems.slice(0, limit).map((item) => item.id);
  let items = [];
  if (ids.length) {
    const batch = await request('_apis/wit/workitemsbatch?api-version=7.1', {
      ids, fields, asOf: query.asOf, errorPolicy: 'Fail',
    });
    if (!Array.isArray(batch.value) || batch.value.length !== ids.length) {
      throw failure('Azure DevOps devolvió un listado incompleto.');
    }
    const byId = new Map();
    for (const item of batch.value) {
      const priority = item?.fields?.['Microsoft.VSTS.Common.Priority'];
      if (!ids.includes(item?.id) || byId.has(item.id)
        || typeof item.fields?.['System.Title'] !== 'string'
        || typeof item.fields?.['System.State'] !== 'string'
        || (priority != null && ![1, 2, 3, 4].includes(priority))) {
        throw failure('Azure DevOps devolvió una historia con datos inválidos.');
      }
      byId.set(item.id, {
        id: item.id,
        title: item.fields['System.Title'],
        state: item.fields['System.State'],
        priority: priority ?? null,
        assignedTo: assignedIdentity(item.fields['System.AssignedTo']),
        url: new URL(`_workitems/edit/${item.id}`, base).toString(),
      });
    }
    items = ids.map((id) => byId.get(id));
  }
  return {
    organization, project, workItemType, items, limit,
    truncated: query.workItems.length > limit,
  };
}

export async function getAzureWorkItem(config, id, fetchImpl = fetch) {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw failure('El ID de la historia debe ser un entero positivo válido.', 400);
  }
  return readWorkItem(config, id, azureClient(config, fetchImpl));
}

async function readWorkItem(config, id, client) {
  const detailFields = [
    ...fields, 'System.TeamProject', 'System.WorkItemType',
    'System.Description', 'Microsoft.VSTS.Common.AcceptanceCriteria',
  ];
  const item = await client.request(`_apis/wit/workitems/${id}?fields=${detailFields.join(',')}&api-version=7.1`);
  return workItemDetail(config, id, item, client.base);
}

function workItemDetail(config, id, item, base) {
  const data = item?.fields;
  if (item?.id !== id || !Number.isSafeInteger(item.rev) || item.rev <= 0 || !data
    || typeof data['System.Title'] !== 'string'
    || typeof data['System.State'] !== 'string'
    || typeof data['System.TeamProject'] !== 'string'
    || typeof data['System.WorkItemType'] !== 'string'
    || (data['Microsoft.VSTS.Common.Priority'] != null && ![1, 2, 3, 4].includes(data['Microsoft.VSTS.Common.Priority']))
    || ['System.Description', 'Microsoft.VSTS.Common.AcceptanceCriteria'].some((field) =>
      data[field] != null && typeof data[field] !== 'string')) {
    throw failure('Azure DevOps devolvió una historia con datos inválidos.');
  }
  if (data['System.TeamProject'].toLowerCase() !== config.project.toLowerCase()
    || data['System.WorkItemType'] !== config.workItemType) {
    throw failure('La historia no pertenece al proyecto y tipo de elemento configurados.', 404);
  }
  return {
    id, revision: item.rev, title: data['System.Title'], state: data['System.State'],
    priority: data['Microsoft.VSTS.Common.Priority'] ?? null,
    assignedTo: assignedIdentity(data['System.AssignedTo']),
    description: data['System.Description'] ?? '',
    acceptanceCriteria: data['Microsoft.VSTS.Common.AcceptanceCriteria'] ?? '',
    url: new URL(`_workitems/edit/${id}`, base).toString(),
  };
}

async function readStates(config, client) {
  const result = await client.request(`_apis/wit/workitemtypes/${encodeURIComponent(config.workItemType)}/states?api-version=7.1`);
  if (!Array.isArray(result.value) || !result.value.length
    || result.value.some((state) => typeof state?.name !== 'string' || !state.name.trim())) {
    throw failure('Azure DevOps devolvió estados inválidos. No se habilitó la edición.');
  }
  return [...new Set(result.value.map((state) => state.name))];
}

export async function getAzureWorkItemStates(config, fetchImpl = fetch) {
  return readStates(config, azureClient(config, fetchImpl));
}

export async function updateAzureWorkItem(config, id, changes, fetchImpl = fetch) {
  if (!Number.isSafeInteger(id) || id <= 0
    || !changes || !Number.isSafeInteger(changes.revision) || changes.revision <= 0
    || typeof changes.state !== 'string' || !changes.state.trim()
    || (changes.priority !== null && ![1, 2, 3, 4].includes(changes.priority))
    || (changes.assignedTo != null && (typeof changes.assignedTo !== 'string'
      || changes.assignedTo.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(changes.assignedTo.trim())))) {
    throw failure('Indicá ID, revisión, estado, prioridad y correo del responsable válidos para guardar la historia.', 400);
  }
  if (changes.title !== undefined && (typeof changes.title !== 'string'
    || !changes.title.trim() || changes.title.trim().length > 255)) {
    throw failure('El título debe contener entre 1 y 255 caracteres, sin contar espacios al inicio y al final.', 400);
  }
  if (changes.description !== undefined && typeof changes.description !== 'string') {
    throw failure('La descripción debe ser texto válido; puede quedar vacía.', 400);
  }
  const client = azureClient(config, fetchImpl);
  const current = await readWorkItem(config, id, client);
  if (current.revision !== changes.revision) {
    throw failure('La historia cambió en Azure. Recargá el detalle antes de guardar nuevamente.', 409);
  }
  const patch = [{ op: 'test', path: '/rev', value: changes.revision }];
  const requestedTitle = changes.title === undefined ? current.title : changes.title.trim();
  const requestedDescription = changes.description === undefined
    ? current.description : !changes.description.trim() ? '' : toAdoHtml(changes.description);
  if (current.title !== requestedTitle) {
    patch.push({ op: 'add', path: '/fields/System.Title', value: requestedTitle });
  }
  if (current.description !== requestedDescription) {
    patch.push({ op: 'add', path: '/fields/System.Description', value: requestedDescription });
  }
  if (current.state !== changes.state) {
    const states = await readStates(config, client);
    if (!states.includes(changes.state)) throw failure('El estado elegido no está permitido para este tipo de historia.', 422);
    patch.push({ op: 'add', path: '/fields/System.State', value: changes.state });
  }
  if (current.priority !== changes.priority) {
    patch.push(changes.priority === null
      ? { op: 'remove', path: '/fields/Microsoft.VSTS.Common.Priority' }
      : { op: 'add', path: '/fields/Microsoft.VSTS.Common.Priority', value: changes.priority });
  }
  const currentAssignee = current.assignedTo?.uniqueName.toLowerCase() ?? null;
  const requestedAssignee = changes.assignedTo === undefined
    ? currentAssignee : changes.assignedTo?.trim().toLowerCase() ?? null;
  if (currentAssignee !== requestedAssignee) {
    patch.push(requestedAssignee === null
      ? { op: 'remove', path: '/fields/System.AssignedTo' }
      : { op: 'add', path: '/fields/System.AssignedTo', value: changes.assignedTo.trim() });
  }
  if (patch.length === 1) throw failure('No hay cambios para guardar.', 400);
  const saved = await client.request(`_apis/wit/workitems/${id}?api-version=7.1`, patch, 'PATCH');
  const updated = workItemDetail(config, id, saved, client.base);
  if (updated.revision <= current.revision || updated.state !== changes.state || updated.priority !== changes.priority
    || (updated.assignedTo?.uniqueName.toLowerCase() ?? null) !== requestedAssignee
    || updated.title !== requestedTitle || updated.description !== requestedDescription) {
    throw failure('Azure no confirmó los valores solicitados. Recargá el detalle para revisar el resultado antes de reintentar.');
  }
  return updated;
}
