import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getAzureWorkItem, getAzureWorkItemStates, listAzureWorkItems, updateAzureWorkItem } from './azure-boards.mjs';

const config = {
  organization: 'Org Sintetica',
  project: "Proyecto 'prueba'",
  workItemType: 'Product Backlog Item',
  pat: 'synthetic-test-token',
};
const asOf = '2026-12-02T12:00:00Z';
const json = (body) => new Response(JSON.stringify(body), {
  headers: { 'Content-Type': 'application/json' },
});
const item = (id, priority) => ({
  id,
  fields: { 'System.Title': `Historia ${id}`, 'System.State': 'New', 'Microsoft.VSTS.Common.Priority': priority },
});

test('consulta el destino configurado, conserva el orden y no expone el PAT', async () => {
  const calls = [];
  const listing = await listAzureWorkItems(config, async (url, options) => {
    calls.push({ url, options });
    return calls.length === 1
      ? json({ asOf, workItems: [{ id: 8 }, { id: 3 }] })
      : json({ value: [item(3), item(8, 1)] });
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.origin, 'https://dev.azure.com');
  assert.ok(calls[0].url.pathname.startsWith('/Org%20Sintetica/Proyecto%20'));
  const query = JSON.parse(calls[0].options.body).query;
  assert.match(query, /System.TeamProject\] = 'Proyecto ''prueba'''/);
  assert.match(query, /System.WorkItemType\] = 'Product Backlog Item'/);
  assert.match(query, /ORDER BY \[System.ChangedDate\] DESC/);
  assert.equal(calls[0].url.searchParams.get('$top'), '101');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, `Basic ${Buffer.from(`:${config.pat}`).toString('base64')}`);
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    ids: [8, 3],
    fields: ['System.Title', 'System.State', 'Microsoft.VSTS.Common.Priority', 'System.AssignedTo'],
    asOf, errorPolicy: 'Fail',
  });
  assert.deepEqual(listing.items.map(({ id, priority, state }) => ({ id, priority, state })), [
    { id: 8, priority: 1, state: 'New' },
    { id: 3, priority: null, state: 'New' },
  ]);
  assert.ok(listing.items[0].url.endsWith('/_workitems/edit/8'));
  assert.equal(listing.project, config.project);
  assert.equal(listing.truncated, false);
  assert.ok(!JSON.stringify(listing).includes(config.pat));
});

test('un proyecto sin historias no solicita el batch', async () => {
  let calls = 0;
  const listing = await listAzureWorkItems(config, async () => {
    calls += 1;
    return json({ workItems: [] });
  });
  assert.equal(calls, 1);
  assert.deepEqual(listing.items, []);
  assert.equal(listing.truncated, false);
});

test('limita el batch a 100 y avisa que hay más historias', async () => {
  let calls = 0;
  const listing = await listAzureWorkItems(config, async (_url, options) => {
    calls += 1;
    if (calls === 1) return json({ asOf, workItems: Array.from({ length: 101 }, (_, index) => ({ id: index + 1 })) });
    const { ids } = JSON.parse(options.body);
    assert.equal(ids.length, 100);
    return json({ value: ids.map((id) => item(id, 2)) });
  });
  assert.equal(listing.items.length, 100);
  assert.equal(listing.truncated, true);
});

test('sin PAT no consulta Azure ni devuelve un listado vacío exitoso', async () => {
  await assert.rejects(
    listAzureWorkItems({ ...config, pat: '' }, () => assert.fail('No debe consultar Azure')),
    (error) => error.statusCode === 503 && /AZDO_PAT/.test(error.message),
  );
});

test('informa rechazos de autenticación, permisos y errores del batch', async () => {
  for (const [status, message] of [[401, /PAT/], [403, /permisos/], [404, /proyecto/]]) {
    await assert.rejects(listAzureWorkItems(config, async () => new Response('', { status })),
      (error) => error.statusCode === 502 && error.message.includes(`HTTP ${status}`) && message.test(error.message));
  }
  let calls = 0;
  await assert.rejects(listAzureWorkItems(config, async () => {
    calls += 1;
    return calls === 1 ? json({ asOf, workItems: [{ id: 1 }] }) : new Response('', { status: 403 });
  }), /HTTP 403/);
});

test('informa fallos de red y respuestas inválidas o incompletas', async () => {
  await assert.rejects(listAzureWorkItems(config, async () => { throw new Error('network'); }), /conexión/);
  await assert.rejects(listAzureWorkItems(config, async () => new Response('not JSON')), /JSON válido/);
  await assert.rejects(listAzureWorkItems(config, async () => json({ workItems: [{ id: '1' }] })), /identificadores inválido/);
  for (const value of [[], [item(2)], [item(1, 7)]]) {
    let calls = 0;
    await assert.rejects(listAzureWorkItems(config, async () => {
      calls += 1;
      return calls === 1 ? json({ asOf, workItems: [{ id: 1 }] }) : json({ value });
    }), /incompleto|datos inválidos/);
  }
});

const detail = () => ({
  ...item(8, 2),
  rev: 3,
  fields: {
    ...item(8, 2).fields,
    'System.TeamProject': config.project,
    'System.WorkItemType': config.workItemType,
    'System.Description': '<p>Descripción &amp; contexto</p>',
    'Microsoft.VSTS.Common.AcceptanceCriteria': '<ul><li>Validar título</li></ul>',
  },
});

test('consulta el detalle por GET y devuelve descripción, criterios y metadatos', async () => {
  const result = await getAzureWorkItem(config, 8, async (url, options) => {
    assert.ok(url.pathname.endsWith('/_apis/wit/workitems/8'));
    assert.ok(url.searchParams.get('fields').includes('System.Description'));
    assert.ok(url.searchParams.get('fields').includes('Microsoft.VSTS.Common.AcceptanceCriteria'));
    assert.equal(options.method, 'GET');
    assert.equal(options.body, undefined);
    return json(detail());
  });
  assert.deepEqual(result, {
    id: 8, revision: 3, title: 'Historia 8', state: 'New', priority: 2, assignedTo: null,
    description: '<p>Descripción &amp; contexto</p>',
    acceptanceCriteria: '<ul><li>Validar título</li></ul>',
    url: new URL("Org%20Sintetica/Proyecto%20'prueba'/_workitems/edit/8", 'https://dev.azure.com/').toString(),
  });
  assert.ok(!JSON.stringify(result).includes(config.pat));
});

test('el detalle admite campos opcionales ausentes, sin inventar contenido', async () => {
  const response = detail();
  delete response.fields['System.Description'];
  delete response.fields['Microsoft.VSTS.Common.AcceptanceCriteria'];
  delete response.fields['Microsoft.VSTS.Common.Priority'];
  const result = await getAzureWorkItem(config, 8, async () => json(response));
  assert.equal(result.description, '');
  assert.equal(result.acceptanceCriteria, '');
  assert.equal(result.priority, null);
});

test('rechaza IDs inválidos sin consultar Azure y detalla errores de acceso', async () => {
  for (const id of [0, -1, 1.5, NaN, '8', Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(getAzureWorkItem(config, id, () => assert.fail('No debe consultar Azure')),
      (error) => error.statusCode === 400);
  }
  await assert.rejects(getAzureWorkItem({ ...config, pat: '' }, 8, () => assert.fail('No debe consultar Azure')),
    (error) => error.statusCode === 503);
  for (const status of [401, 403, 404]) {
    await assert.rejects(getAzureWorkItem(config, 8, async () => new Response('', { status })),
      new RegExp(`HTTP ${status}`));
  }
});

test('no devuelve historias ajenas al proyecto o tipo configurados, ni detalles inválidos', async () => {
  for (const field of ['System.TeamProject', 'System.WorkItemType']) {
    const response = detail();
    response.fields[field] = 'Otro destino';
    await assert.rejects(getAzureWorkItem(config, 8, async () => json(response)),
      (error) => error.statusCode === 404 && /no pertenece/.test(error.message));
  }
  const invalid = detail();
  invalid.fields['System.Description'] = { text: 'inválido' };
  await assert.rejects(getAzureWorkItem(config, 8, async () => json(invalid)), /datos inválidos/);
  await assert.rejects(getAzureWorkItem(config, 8, async () => json({ ...detail(), id: 9 })), /datos inválidos/);
});

const states = () => json({ value: [{ name: 'New' }, { name: 'Approved' }, { name: 'Estado personalizado' }] });

test('consulta estados reales del proceso y rechaza respuestas vacías', async () => {
  const result = await getAzureWorkItemStates(config, async (url, options) => {
    assert.ok(url.pathname.endsWith('/workitemtypes/Product%20Backlog%20Item/states'));
    assert.equal(options.method, 'GET');
    return states();
  });
  assert.deepEqual(result, ['New', 'Approved', 'Estado personalizado']);
  await assert.rejects(getAzureWorkItemStates(config, async () => json({ value: [] })), /estados inválidos/);
});

test('guarda solo estado y prioridad con revisión y confirma los valores persistidos', async () => {
  const stored = detail();
  let writes = 0;
  const fetchMock = async (url, options) => {
    if (url.pathname.endsWith('/states')) return states();
    if (options.method !== 'PATCH') return json(stored);
    writes += 1;
    assert.equal(options.headers['Content-Type'], 'application/json-patch+json');
    assert.deepEqual(JSON.parse(options.body), [
      { op: 'test', path: '/rev', value: 3 },
      { op: 'add', path: '/fields/System.State', value: 'Approved' },
      { op: 'add', path: '/fields/Microsoft.VSTS.Common.Priority', value: 1 },
    ]);
    stored.rev = 4;
    stored.fields['System.State'] = 'Approved';
    stored.fields['Microsoft.VSTS.Common.Priority'] = 1;
    return json(stored);
  };
  const saved = await updateAzureWorkItem(config, 8, { revision: 3, state: 'Approved', priority: 1 }, fetchMock);
  const reloaded = await getAzureWorkItem(config, 8, fetchMock);
  assert.equal(writes, 1);
  assert.deepEqual(saved, reloaded);
  assert.equal(reloaded.state, 'Approved');
  assert.equal(reloaded.priority, 1);
  assert.equal(reloaded.revision, 4);
  assert.equal(reloaded.description, detail().fields['System.Description']);
});

test('quitar prioridad elimina el campo y no cambia el estado', async () => {
  const stored = detail();
  const saved = await updateAzureWorkItem(config, 8, { revision: 3, state: 'New', priority: null }, async (_url, options) => {
    if (options.method !== 'PATCH') return json(stored);
    assert.deepEqual(JSON.parse(options.body), [
      { op: 'test', path: '/rev', value: 3 },
      { op: 'remove', path: '/fields/Microsoft.VSTS.Common.Priority' },
    ]);
    delete stored.fields['Microsoft.VSTS.Common.Priority'];
    stored.rev = 4;
    return json(stored);
  });
  assert.equal(saved.priority, null);
  assert.equal(saved.state, 'New');
});

test('rechaza entradas inválidas, estados desconocidos y cambios vacíos sin escribir', async () => {
  for (const changes of [
    {}, { revision: 0, state: 'New', priority: 1 }, { revision: 3, state: ' ', priority: 1 },
    { revision: 3, state: 'New', priority: 5 }, { revision: 3, state: 'New', priority: '1' },
  ]) {
    await assert.rejects(updateAzureWorkItem(config, 8, changes, () => assert.fail('No debe consultar Azure')),
      (error) => error.statusCode === 400);
  }
  const noWrites = async (url, options) => {
    assert.notEqual(options.method, 'PATCH');
    return url.pathname.endsWith('/states') ? states() : json(detail());
  };
  await assert.rejects(updateAzureWorkItem(config, 8, { revision: 3, state: 'Desconocido', priority: 2 }, noWrites),
    (error) => error.statusCode === 422);
  await assert.rejects(updateAzureWorkItem(config, 8, { revision: 3, state: 'New', priority: 2 }, noWrites), /No hay cambios/);
});

test('no sobrescribe revisiones nuevas y detecta conflictos durante el guardado', async () => {
  await assert.rejects(updateAzureWorkItem(config, 8, { revision: 2, state: 'Approved', priority: 1 }, async (_url, options) => {
    assert.notEqual(options.method, 'PATCH');
    return json(detail());
  }), (error) => error.statusCode === 409);
  await assert.rejects(updateAzureWorkItem(config, 8, { revision: 3, state: 'New', priority: 1 }, async (_url, options) =>
    options.method === 'PATCH' ? new Response('', { status: 412 }) : json(detail())),
  (error) => error.statusCode === 409);
});

test('no informa éxito si Azure rechaza o no confirma el guardado', async () => {
  for (const result of [new Response('', { status: 403 }), json({ ...detail(), rev: 4 }), new Response('invalid')]) {
    await assert.rejects(updateAzureWorkItem(config, 8, { revision: 3, state: 'New', priority: 1 }, async (_url, options) =>
      options.method === 'PATCH' ? result : json(detail())), /guardado|confirmó|confirmar/);
  }
  await assert.rejects(updateAzureWorkItem(config, 8, { revision: 3, state: 'New', priority: 1 }, async (_url, options) => {
    if (options.method === 'PATCH') throw new Error('network failure after sending');
    return json(detail());
  }), /No se pudo confirmar el guardado.*Recargá el detalle/);
});

const responsible = { displayName: 'Analista de prueba', uniqueName: 'analista@example.test' };

test('consulta responsables reales y distingue historias sin asignar', async () => {
  const response = detail();
  response.fields['System.AssignedTo'] = responsible;
  const result = await getAzureWorkItem(config, 8, async () => json(response));
  assert.deepEqual(result.assignedTo, responsible);
  let calls = 0;
  const listing = await listAzureWorkItems(config, async () => {
    calls += 1;
    return calls === 1 ? json({ asOf, workItems: [{ id: 8 }, { id: 3 }] }) : json({ value: [response, item(3)] });
  });
  assert.deepEqual(listing.items[0].assignedTo, responsible);
  assert.equal(listing.items[1].assignedTo, null);
});

test('asigna por correo y confirma la identidad devuelta por Azure sin cambiar otros campos', async () => {
  const stored = detail();
  const fetchMock = async (_url, options) => {
    if (options.method === 'PATCH') {
      assert.deepEqual(JSON.parse(options.body), [
        { op: 'test', path: '/rev', value: 3 },
        { op: 'add', path: '/fields/System.AssignedTo', value: 'Analista@example.test' },
      ]);
      stored.rev = 4;
      stored.fields['System.AssignedTo'] = responsible;
    }
    return json(stored);
  };
  const result = await updateAzureWorkItem(config, 8, {
    revision: 3, state: 'New', priority: 2, assignedTo: ' Analista@example.test ',
  }, fetchMock);
  assert.deepEqual(result.assignedTo, responsible);
  assert.deepEqual(result, await getAzureWorkItem(config, 8, fetchMock));
  assert.equal(result.state, 'New');
  assert.equal(result.priority, 2);
});

test('quita el responsable usando remove y conserva asignaciones al omitir ese cambio', async () => {
  const stored = detail();
  stored.fields['System.AssignedTo'] = responsible;
  const result = await updateAzureWorkItem(config, 8, {
    revision: 3, state: 'New', priority: 2, assignedTo: null,
  }, async (_url, options) => {
    if (options.method === 'PATCH') {
      assert.deepEqual(JSON.parse(options.body), [
        { op: 'test', path: '/rev', value: 3 },
        { op: 'remove', path: '/fields/System.AssignedTo' },
      ]);
      delete stored.fields['System.AssignedTo'];
      stored.rev = 4;
    }
    return json(stored);
  });
  assert.equal(result.assignedTo, null);
  stored.rev = 5;
  stored.fields['System.AssignedTo'] = responsible;
  const unchanged = await updateAzureWorkItem(config, 8, { revision: 5, state: 'New', priority: 1 }, async (_url, options) => {
    if (options.method === 'PATCH') {
      assert.ok(JSON.parse(options.body).every((operation) => operation.path !== '/fields/System.AssignedTo'));
      stored.fields['Microsoft.VSTS.Common.Priority'] = 1;
      stored.rev = 6;
    }
    return json(stored);
  });
  assert.deepEqual(unchanged.assignedTo, responsible);
});

test('rechaza correos e identidades inválidas y no confirma responsables distintos', async () => {
  for (const assignedTo of ['', 'nombre sin correo', 'dos @example.test', 5, {}]) {
    await assert.rejects(updateAzureWorkItem(config, 8, {
      revision: 3, state: 'New', priority: 2, assignedTo,
    }, () => assert.fail('No debe consultar Azure')), (error) => error.statusCode === 400);
  }
  const invalid = detail();
  invalid.fields['System.AssignedTo'] = { displayName: 'Sin identificador' };
  await assert.rejects(getAzureWorkItem(config, 8, async () => json(invalid)), /responsable con datos inválidos/);
  await assert.rejects(updateAzureWorkItem(config, 8, {
    revision: 3, state: 'New', priority: 2, assignedTo: responsible.uniqueName,
  }, async (_url, options) => options.method === 'PATCH'
    ? json({ ...detail(), rev: 4 })
    : json(detail())), /no confirmó/);
  await assert.rejects(updateAzureWorkItem(config, 8, {
    revision: 3, state: 'New', priority: 2, assignedTo: responsible.uniqueName,
  }, async (_url, options) => options.method === 'PATCH'
    ? new Response('', { status: 400 })
    : json(detail())), /correo del responsable/);
});

test('edita título y descripción con texto escapado, sin cambiar criterios ni otros campos', async () => {
  const stored = detail();
  const description = 'Como analista\nQuiero <script>literal</script> & revisar\n\n\n  Conservar indentación';
  const fetchMock = async (_url, options) => {
    if (options.method === 'PATCH') {
      const patch = JSON.parse(options.body);
      assert.deepEqual(patch, [
        { op: 'test', path: '/rev', value: 3 },
        { op: 'add', path: '/fields/System.Title', value: 'Título actualizado' },
        { op: 'add', path: '/fields/System.Description', value: '<pre>Como analista\nQuiero &lt;script&gt;literal&lt;/script&gt; &amp; revisar\n\n\n  Conservar indentación</pre>' },
      ]);
      stored.rev = 4;
      stored.fields['System.Title'] = patch[1].value;
      stored.fields['System.Description'] = patch[2].value;
    }
    return json(stored);
  };
  const saved = await updateAzureWorkItem(config, 8, {
    revision: 3, state: 'New', priority: 2, title: ' Título actualizado ', description,
  }, fetchMock);
  assert.deepEqual(saved, await getAzureWorkItem(config, 8, fetchMock));
  assert.equal(saved.title, 'Título actualizado');
  assert.equal(saved.acceptanceCriteria, detail().fields['Microsoft.VSTS.Common.AcceptanceCriteria']);
  assert.equal(saved.state, 'New');
  assert.equal(saved.priority, 2);
});

test('editar solo el título conserva exactamente la descripción enriquecida', async () => {
  const stored = detail();
  stored.fields['System.Description'] = '<p><strong>Contenido original</strong></p><table><tr><td>Dato</td></tr></table>';
  const original = stored.fields['System.Description'];
  const result = await updateAzureWorkItem(config, 8, {
    revision: 3, state: 'New', priority: 2, title: 'Nuevo título',
  }, async (_url, options) => {
    if (options.method === 'PATCH') {
      assert.deepEqual(JSON.parse(options.body), [
        { op: 'test', path: '/rev', value: 3 },
        { op: 'add', path: '/fields/System.Title', value: 'Nuevo título' },
      ]);
      stored.rev = 4;
      stored.fields['System.Title'] = 'Nuevo título';
    }
    return json(stored);
  });
  assert.equal(result.description, original);
});

test('valida títulos y descripciones y permite borrar una descripción explícitamente', async () => {
  for (const changes of [{ title: '' }, { title: '   ' }, { title: 'a'.repeat(256) }, { title: null }, { description: null }]) {
    await assert.rejects(updateAzureWorkItem(config, 8, {
      revision: 3, state: 'New', priority: 2, ...changes,
    }, () => assert.fail('No debe consultar Azure')), (error) => error.statusCode === 400);
  }
  const stored = detail();
  const cleared = await updateAzureWorkItem(config, 8, { revision: 3, state: 'New', priority: 2, description: '   ' }, async (_url, options) => {
    if (options.method === 'PATCH') {
      assert.deepEqual(JSON.parse(options.body), [
        { op: 'test', path: '/rev', value: 3 },
        { op: 'add', path: '/fields/System.Description', value: '' },
      ]);
      stored.rev = 4;
      stored.fields['System.Description'] = '';
    }
    return json(stored);
  });
  assert.equal(cleared.description, '');
  const maximumTitle = 'a'.repeat(255);
  const result = await updateAzureWorkItem(config, 8, {
    revision: 4, state: 'New', priority: 2, title: maximumTitle,
  }, async (_url, options) => {
    if (options.method === 'PATCH') {
      stored.rev = 5;
      stored.fields['System.Title'] = JSON.parse(options.body).find((operation) => operation.path === '/fields/System.Title').value;
    }
    return json(stored);
  });
  assert.equal(result.title, maximumTitle);
});

test('protege ediciones de título contra conflictos y no confirma texto ignorado por Azure', async () => {
  await assert.rejects(updateAzureWorkItem(config, 8, {
    revision: 2, state: 'New', priority: 2, title: 'Nuevo título',
  }, async (_url, options) => {
    assert.notEqual(options.method, 'PATCH');
    return json(detail());
  }), (error) => error.statusCode === 409);
  await assert.rejects(updateAzureWorkItem(config, 8, {
    revision: 3, state: 'New', priority: 2, description: 'Nueva descripción',
  }, async (_url, options) => json({ ...detail(), rev: options.method === 'PATCH' ? 4 : 3 })), /no confirmó/);
});
