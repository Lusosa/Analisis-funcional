#!/usr/bin/env node
// Iniciar con: node tools/preview-server.mjs
// Servidor local de vista previa; no publica ni modifica historias.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { convert } from './to-ado.mjs';
import { validateChat } from './chat-context.mjs';
import { copilotChat, getCopilotStatus } from './copilot-ai.mjs';
import { getAzureWorkItem, getAzureWorkItemStates, listAzureWorkItems, toAdoHtml, updateAzureWorkItem } from './azure-boards.mjs';
import { createHash, timingSafeEqual } from 'node:crypto';

const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT) || 4173;
const requireAuth =
  process.env.NODE_ENV === 'production' ||
  host !== '127.0.0.1';

const authUser = process.env.AFU_USER;
const authPassword = process.env.AFU_PASSWORD;
const maxBodyBytes = 10_000_000;
const adoOrganization = process.env.AZDO_ORG || 'CEDIConsulting';
const adoProject = process.env.AZDO_PROJECT || 'Pruebas Github';
const adoWorkItemType = process.env.AZDO_WORK_ITEM_TYPE || 'Product Backlog Item';
let generatingAnswer = false;

function isAuthorized(request) {
  if (!requireAuth) return true;

  if (!authUser || !authPassword) return false;

  const authorization = request.headers.authorization;

  if (!authorization?.startsWith('Basic ')) {
    return false;
  }

  const expected = Buffer.from(
    `${authUser}:${authPassword}`
  ).toString('base64');

  const receivedHash = createHash('sha256')
    .update(authorization.slice(6))
    .digest();

  const expectedHash = createHash('sha256')
    .update(expected)
    .digest();

  return timingSafeEqual(receivedHash, expectedHash);
}

function send(response, status, contentType, body) {
  response.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(body);
}

async function readRequestBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body, 'utf8') > maxBodyBytes) {
      const error = new Error('El archivo supera el límite de 1 MB.');
      error.statusCode = 413;
      throw error;
    }
  }
  return body;
}

function normalizeImportField(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function findValue(row, headers, aliases) {
  const names = aliases.map(normalizeImportField);
  for (let index = 0; index < headers.length; index += 1) {
    if (names.includes(normalizeImportField(headers[index]))) return String(row[index] ?? '').trim();
  }
  return '';
}

function readZipEntries(buffer) {
  const entries = new Map();
  let eocdOffset = -1;
  for (let index = buffer.length - 22; index >= 0; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      eocdOffset = index;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('El archivo Excel no tiene un contenedor ZIP válido.');

  const centralSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralOffset = buffer.readUInt32LE(eocdOffset + 16);
  let offset = centralOffset;
  const end = centralOffset + centralSize;
  while (offset < end) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);

    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = inflateRawSync(compressed);
    else throw new Error('El archivo Excel usa una compresión no soportada.');
    if (data.length !== uncompressedSize) {
      data = data.subarray(0, uncompressedSize);
    }
    entries.set(name.replace(/\\/g, '/'), data);
    offset = offset + 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function decodeXmlEntities(text) {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function columnIndex(reference) {
  const letters = (reference.match(/[A-Z]+/i)?.[0] ?? 'A').toUpperCase();
  let index = 0;
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

function readXlsxRows(buffer) {
  const entries = readZipEntries(buffer);
  const worksheetEntry = [...entries.keys()].find((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name));
  if (!worksheetEntry) throw new Error('El libro Excel no contiene una hoja visible.');

  const sharedStrings = [];
  const sharedEntry = entries.get('xl/sharedStrings.xml');
  if (sharedEntry) {
    const xml = sharedEntry.toString('utf8');
    for (const item of xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi)) {
      const text = [...item[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi)]
        .map((match) => decodeXmlEntities(match[1]))
        .join('');
      sharedStrings.push(text);
    }
  }

  const xml = entries.get(worksheetEntry).toString('utf8');
  const rows = [];
  for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)) {
    const row = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
      const attributes = cellMatch[1];
      const body = cellMatch[2];
      const reference = attributes.match(/\br="([A-Z]+)\d*"/i)?.[1];
      const index = reference ? columnIndex(reference) : row.length;
      let value = '';
      if (/\bt="s"/i.test(attributes)) {
        const valueMatch = body.match(/<v>([\s\S]*?)<\/v>/i);
        if (valueMatch) value = sharedStrings[Number(valueMatch[1])] ?? '';
      } else if (/\bt="inlineStr"/i.test(attributes)) {
        const inlineMatch = body.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/i);
        value = inlineMatch ? decodeXmlEntities(inlineMatch[1]) : '';
      } else {
        const valueMatch = body.match(/<v>([\s\S]*?)<\/v>/i);
        value = valueMatch ? decodeXmlEntities(valueMatch[1]) : '';
      }
      row[index] = value;
    }
    if (row.some((value) => String(value ?? '').trim())) rows.push(row);
  }
  if (!rows.length) throw new Error('La hoja seleccionada no contiene filas con datos.');
  return rows;
}

function appendSection(markdownLines, title, value) {
  const text = String(value ?? '').trim();
  if (!text) return;
  markdownLines.push('', `# ${title}`, text);
}

function tabularToMarkdown(rows) {
  if (!rows.length) throw new Error('El archivo no contiene filas.');

  const first = rows[0].map((value) => String(value ?? '').trim());
  const firstNormalized = first.map(normalizeImportField);
  const keyValueHeaders = firstNormalized.includes('campo') || firstNormalized.includes('field')
    ? firstNormalized.includes('valor') || firstNormalized.includes('value')
    : false;

  if (keyValueHeaders) {
    const fieldIndex = firstNormalized.findIndex((value) => value === 'campo' || value === 'field');
    const valueIndex = firstNormalized.findIndex((value) => value === 'valor' || value === 'value');
    if (fieldIndex >= 0 && valueIndex >= 0) {
      const sections = new Map();
      for (const row of rows.slice(1)) {
        const field = normalizeImportField(row[fieldIndex]);
        const value = String(row[valueIndex] ?? '').trim();
        if (field && value) sections.set(field, value);
      }
      const lines = [];
      const hu = sections.get('hu') || sections.get('id') || sections.get('identificador') || sections.get('codigo hu');
      const title = sections.get('titulo') || sections.get('title');
      if (hu) appendSection(lines, 'Identificación', hu);
      if (title) appendSection(lines, 'Título', title);
      const como = sections.get('como');
      const quiero = sections.get('quiero');
      const para = sections.get('para');
      if (como || quiero || para) {
        const story = [como ? `**Como** ${como}` : '', quiero ? `**Quiero** ${quiero}` : '', para ? `**Para** ${para}` : ''].filter(Boolean).join('\n\n');
        appendSection(lines, 'Historia', story);
      }
      appendSection(lines, 'Descripción funcional', sections.get('descripcion funcional') || sections.get('descripcion') || sections.get('description'));
      appendSection(lines, 'Alcance', sections.get('alcance') || sections.get('scope'));
      appendSection(lines, 'Reglas de negocio', sections.get('reglas de negocio') || sections.get('reglas'));
      appendSection(lines, 'RN asociados', sections.get('rn asociados') || sections.get('rn') || sections.get('requisitos'));
      appendSection(lines, 'CA asociados', sections.get('ca asociados') || sections.get('ca') || sections.get('criterios de aceptacion'));
      appendSection(lines, 'Dependencias', sections.get('dependencias'));
      appendSection(lines, 'Pendientes', sections.get('pendientes'));
      appendSection(lines, 'Bloqueantes', sections.get('bloqueantes'));
      appendSection(lines, 'Trazabilidad', sections.get('trazabilidad'));
      if (lines.length) return lines.join('\n').trim() + '\n';
    }
  }

  const headers = first;
  const knownHeader = headers.some((header) => normalizeImportField(header));
  if (knownHeader && rows.length > 1) {
    const lines = [];
    const row = rows[1];
    const hu = findValue(row, headers, ['HU', 'HU-XX', 'Identificador', 'Código HU']);
    const title = findValue(row, headers, ['Título', 'Title']);
    if (hu) appendSection(lines, 'Identificación', hu);
    if (title) appendSection(lines, 'Título', title);

    const como = findValue(row, headers, ['Como']);
    const quiero = findValue(row, headers, ['Quiero']);
    const para = findValue(row, headers, ['Para']);
    if (como || quiero || para) {
      const story = [como ? `**Como** ${como}` : '', quiero ? `**Quiero** ${quiero}` : '', para ? `**Para** ${para}` : ''].filter(Boolean).join('\n\n');
      appendSection(lines, 'Historia', story);
    }
    appendSection(lines, 'Descripción funcional', findValue(row, headers, ['Descripción funcional', 'Descripción', 'Description']));
    appendSection(lines, 'Alcance', findValue(row, headers, ['Alcance', 'Scope']));
    appendSection(lines, 'Reglas de negocio', findValue(row, headers, ['Reglas de negocio', 'Reglas']));
    appendSection(lines, 'RN asociados', findValue(row, headers, ['RN asociados', 'RN', 'Requisitos']));
    appendSection(lines, 'CA asociados', findValue(row, headers, ['CA asociados', 'CA', 'Criterios de aceptación']));
    appendSection(lines, 'Dependencias', findValue(row, headers, ['Dependencias']));
    appendSection(lines, 'Pendientes', findValue(row, headers, ['Pendientes']));
    appendSection(lines, 'Bloqueantes', findValue(row, headers, ['Bloqueantes']));
    appendSection(lines, 'Trazabilidad', findValue(row, headers, ['Trazabilidad']));

    if (lines.length) return lines.join('\n').trim() + '\n';
  }

  const markdownLines = ['# Contenido importado'];
  for (const dataRow of rows) {
    markdownLines.push('| ' + dataRow.map((value) => String(value ?? '').replace(/\|/g, '\\|')).join(' | ') + ' |');
  }
  return markdownLines.join('\n') + '\n';
}

const server = createServer(async (request, response) => {
  if (!isAuthorized(request)) {
  response.writeHead(401, {
    'WWW-Authenticate': 'Basic realm="AFU", charset="UTF-8"',
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store'
  });

  response.end('Acceso no autorizado.');
  return;
}
  const url = new URL(request.url, `http://${host}:${port}`);

  try {
    if (request.method === 'GET' && url.pathname === '/web-chat.mjs') {
      send(response, 200, 'text/javascript; charset=utf-8', await readFile(resolve(projectDirectory, 'web-chat.mjs')));
      return;
    }

    if ((request.method === 'GET' && (url.pathname === '/api/ado/work-items'
      || url.pathname === '/api/ado/work-item-states'
      || url.pathname.startsWith('/api/ado/work-items/')))
      || (request.method === 'PATCH' && url.pathname.startsWith('/api/ado/work-items/'))) {
      if (!/^127\.0\.0\.1:\d+$/.test(request.headers.host ?? '')
        || (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`)
        || request.headers['sec-fetch-site'] === 'cross-site'
        || (request.method === 'PATCH' && (request.headers.origin !== `http://${request.headers.host}`
          || !request.headers['content-type']?.startsWith('application/json')))) {
        send(response, 403, 'application/json; charset=utf-8', JSON.stringify({ error: 'Solicitud local no autorizada.' }));
        return;
      }
      try {
        const config = {
          organization: adoOrganization,
          project: adoProject,
          workItemType: adoWorkItemType,
          pat: process.env.AZDO_PAT,
        };
        const id = Number(url.pathname.slice('/api/ado/work-items/'.length));
        const listing = request.method === 'PATCH'
          ? await updateAzureWorkItem(config, id, JSON.parse(await readRequestBody(request)))
          : url.pathname === '/api/ado/work-item-states'
            ? { states: await getAzureWorkItemStates(config) }
            : url.pathname === '/api/ado/work-items'
              ? await listAzureWorkItems(config)
              : await getAzureWorkItem(config, id);
        send(response, 200, 'application/json; charset=utf-8', JSON.stringify(listing));
      } catch (error) {
        send(response, error.statusCode ?? (error instanceof SyntaxError ? 400 : 502), 'application/json; charset=utf-8', JSON.stringify({
          error: error instanceof SyntaxError ? 'El cuerpo debe ser JSON válido.'
            : error.statusCode ? error.message : 'No se pudo procesar la solicitud a Azure DevOps.',
        }));
      }
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/copilot/status') {
      try {
        send(response, 200, 'application/json; charset=utf-8', JSON.stringify(await getCopilotStatus()));
      } catch {
        send(response, 200, 'application/json; charset=utf-8', JSON.stringify({
          available: false, authenticated: false, models: [], status: 'No se pudo iniciar Copilot CLI.',
        }));
      }
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/copilot/chat') {
      const expectedOrigin = `http://${request.headers.host}`;
      if (!/^127\.0\.0\.1:\d+$/.test(request.headers.host ?? '')
        || request.headers.origin !== expectedOrigin
        || !request.headers['content-type']?.startsWith('application/json')) {
        send(response, 403, 'application/json; charset=utf-8', JSON.stringify({ error: 'Solicitud local no autorizada.' }));
        return;
      }
      const payload = JSON.parse(await readRequestBody(request));
      try {
        validateChat(payload);
      } catch (error) {
        send(response, 400, 'application/json; charset=utf-8', JSON.stringify({ error: error.message }));
        return;
      }
      if (generatingAnswer) {
        send(response, 429, 'application/json; charset=utf-8', JSON.stringify({
          error: 'Hay otra respuesta en generación. Volvé a intentar cuando termine.',
        }));
        return;
      }
      generatingAnswer = true;
      const controller = new AbortController();
      const onClose = () => {
        if (!response.writableEnded) controller.abort();
      };
      response.once('close', onClose);
      try {
        const answer = await copilotChat(payload, controller.signal);
        if (!response.destroyed) send(response, 200, 'application/json; charset=utf-8', JSON.stringify(answer));
      } catch (error) {
        if (!response.destroyed) send(response, 503, 'application/json; charset=utf-8', JSON.stringify({
          error: error.message?.includes('copilot login')
            ? error.message
            : 'No se pudo generar la respuesta con Copilot. Revisá que el CLI esté autenticado, la conexión y la disponibilidad de tu plan.',
        }));
      } finally {
        response.removeListener('close', onClose);
        generatingAnswer = false;
      }
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/copilot/status') {
      try {
        send(response, 200, 'application/json; charset=utf-8', JSON.stringify(await getCopilotStatus()));
      } catch {
        send(response, 200, 'application/json; charset=utf-8', JSON.stringify({
          available: false, authenticated: false, models: [], status: 'No se pudo iniciar Copilot CLI.',
        }));
      }
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/copilot/chat') {
      const expectedOrigin = `http://${request.headers.host}`;
      if (!/^127\.0\.0\.1:\d+$/.test(request.headers.host ?? '')
        || request.headers.origin !== expectedOrigin
        || !request.headers['content-type']?.startsWith('application/json')) {
        send(response, 403, 'application/json; charset=utf-8', JSON.stringify({ error: 'Solicitud local no autorizada.' }));
        return;
      }
      const payload = JSON.parse(await readRequestBody(request));
      try {
        validateChat(payload);
      } catch (error) {
        send(response, 400, 'application/json; charset=utf-8', JSON.stringify({ error: error.message }));
        return;
      }
      if (generatingAnswer) {
        send(response, 429, 'application/json; charset=utf-8', JSON.stringify({
          error: 'Hay otra respuesta en generación. Volvé a intentar cuando termine.',
        }));
        return;
      }
      generatingAnswer = true;
      const controller = new AbortController();
      const onClose = () => {
        if (!response.writableEnded) controller.abort();
      };
      response.once('close', onClose);
      try {
        const answer = await copilotChat(payload, controller.signal);
        if (!response.destroyed) send(response, 200, 'application/json; charset=utf-8', JSON.stringify(answer));
      } catch (error) {
        if (!response.destroyed) send(response, 503, 'application/json; charset=utf-8', JSON.stringify({
          error: error.message?.includes('copilot login')
            ? error.message
            : 'No se pudo generar la respuesta con Copilot. Revisá la autenticación del CLI y la disponibilidad de tu plan.',
        }));
      } finally {
        response.removeListener('close', onClose);
        generatingAnswer = false;
      }
      return;
    }

    if (request.method === 'GET' && url.pathname === '/') {
      const page = await readFile(resolve(projectDirectory, 'index.html'));
      send(response, 200, 'text/html; charset=utf-8', page);
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/example') {
      const example = await readFile(resolve(projectDirectory, 'prueba-hu.md'));
      send(response, 200, 'text/markdown; charset=utf-8', example);
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/import-file') {
      const body = await readRequestBody(request);
      const payload = JSON.parse(body);
      if (typeof payload.name !== 'string' || typeof payload.data !== 'string') {
        send(response, 400, 'application/json; charset=utf-8', JSON.stringify({ error: 'Se requiere nombre y contenido del archivo.' }));
        return;
      }

      const name = payload.name.toLowerCase();
      let rows;
      try {
        if (name.endsWith('.csv')) {
          const csvText = payload.encoding === 'base64'
            ? Buffer.from(payload.data, 'base64').toString('utf8')
            : payload.data;
          rows = parseCsvRows(csvText);
        } else if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) {
          rows = readXlsxRows(Buffer.from(payload.data, 'base64'));
        } else if (name.endsWith('.xls')) {
          throw new Error('Formato .xls binario no soportado. Convertí el archivo a .xlsx o .csv.');
        } else {
          send(response, 415, 'application/json; charset=utf-8', JSON.stringify({ error: 'Formato no soportado. Usá .csv, .xls, .xlsx o .xlsm.' }));
          return;
        }
        const markdown = tabularToMarkdown(rows);
        send(response, 200, 'application/json; charset=utf-8', JSON.stringify({ markdown, name: payload.name }));
      } catch (error) {
        send(response, 422, 'application/json; charset=utf-8', JSON.stringify({ error: error.message || 'No se pudo leer el archivo tabular.' }));
      }
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/convert') {
      const body = await readRequestBody(request);
      const payload = JSON.parse(body);
      if (typeof payload.markdown !== 'string') {
        send(response, 400, 'application/json; charset=utf-8', JSON.stringify({ error: 'El campo markdown es obligatorio.' }));
        return;
      }

      const result = convert(payload.markdown, payload);
      send(response, 200, 'application/json; charset=utf-8', JSON.stringify({
        output: result.output,
        warnings: result.warnings,
        canCreate: result.canCreate,
      }));
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/ado/work-items') {
      const pat = process.env.AZDO_PAT;
      if (!pat) {
        send(response, 503, 'application/json; charset=utf-8', JSON.stringify({
          error: 'Azure DevOps no está configurado. Definí AZDO_PAT en el entorno local; no se creó ningún elemento.',
        }));
        return;
      }

      const body = await readRequestBody(request);
      const payload = JSON.parse(body);
      if (typeof payload.markdown !== 'string') {
        send(response, 400, 'application/json; charset=utf-8', JSON.stringify({ error: 'El campo markdown es obligatorio.' }));
        return;
      }

      const converted = convert(payload.markdown, payload);
      if (!converted.canCreate) {
        send(response, 422, 'application/json; charset=utf-8', JSON.stringify({
          error: 'Completá un título antes de crear el work item.',
          warnings: converted.warnings,
        }));
        return;
      }

      const endpoint = new URL(
        `${encodeURIComponent(adoOrganization)}/${encodeURIComponent(adoProject)}/_apis/wit/workitems/$${encodeURIComponent(adoWorkItemType)}?api-version=7.1`,
        'https://dev.azure.com/',
      );
      const authorization = Buffer.from(`:${pat}`).toString('base64');
      const adoResponse = await fetch(endpoint, {
        method: 'PATCH',
        headers: {
          Authorization: `Basic ${authorization}`,
          Accept: 'application/json',
          'Content-Type': 'application/json-patch+json',
        },
        body: JSON.stringify([
          { op: 'add', path: '/fields/System.Title', value: converted.workItem.title },
          { op: 'add', path: '/fields/System.Description', value: toAdoHtml(converted.workItem.description) },
          { op: 'add', path: '/fields/Microsoft.VSTS.Common.AcceptanceCriteria', value: toAdoHtml(converted.workItem.acceptanceCriteria) },
        ]),
      });

      if (!adoResponse.ok) {
        const adoError = await adoResponse.json().catch(() => ({}));
        const detail = typeof adoError.message === 'string'
          ? adoError.message.slice(0, 1000)
          : 'Azure DevOps no devolvió detalles adicionales.';
        send(response, 502, 'application/json; charset=utf-8', JSON.stringify({
          error: `Azure DevOps rechazó la creación (HTTP ${adoResponse.status}). Revisá la organización, el proyecto, los permisos del PAT y el tipo de elemento.`,
          detail,
        }));
        return;
      }

      const created = await adoResponse.json();
      const workItemUrl = new URL(
        `${encodeURIComponent(adoOrganization)}/${encodeURIComponent(adoProject)}/_workitems/edit/${created.id}`,
        'https://dev.azure.com/',
      ).toString();
      send(response, 201, 'application/json; charset=utf-8', JSON.stringify({
        id: created.id,
        title: converted.workItem.title,
        url: workItemUrl,
      }));
      return;
    }

    send(response, 404, 'text/plain; charset=utf-8', 'No encontrado.');
  } catch (error) {
    const status = error.statusCode ?? (error instanceof SyntaxError ? 400 : 500);
    const message = status === 413
      ? error.message
      : status === 400
        ? 'El cuerpo debe ser JSON válido.'
        : 'No se pudo procesar la solicitud.';
    send(response, status, 'application/json; charset=utf-8', JSON.stringify({ error: message }));
  }
});

function listen(listenPort) {
  const onListening = () => {
    server.removeListener('error', onError);
    const activePort = server.address().port;
    console.log(`Vista previa disponible en http://${host}:${activePort}`);
    console.log('Solo accesible desde este equipo. Presiona Ctrl+C para detenerla.');
  };

  const onError = (error) => {
    server.removeListener('listening', onListening);
    server.removeListener('error', onError);
    if (error.code === 'EADDRINUSE') {
      console.warn(`El puerto ${listenPort} está ocupado; probando ${listenPort + 1}.`);
      listen(listenPort + 1);
      return;
    }
    throw error;
  };

  server.once('error', onError);
  server.once('listening', onListening);
  server.listen(listenPort, host);
}

listen(port);