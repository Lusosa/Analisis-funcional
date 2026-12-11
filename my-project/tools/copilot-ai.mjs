import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { buildSystemPrompt, validateChat } from './chat-context.mjs';

const runtimeEnvironmentKeys = new Set([
  'APPDATA', 'COMSPEC', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA',
  'PATH', 'PATHEXT', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'SYSTEMROOT', 'TEMP',
  'TMP', 'USERPROFILE', 'WINDIR',
  'HOME', 'LANG', 'TMPDIR',
]);


export function copilotRuntimeEnvironment(source = process.env) {
  return Object.fromEntries(
    Object.entries(source).filter(([key, value]) => runtimeEnvironmentKeys.has(key.toUpperCase()) && value !== undefined),
  );
}

function resolveCliPath() {
  if (process.platform === 'win32') {
    const exact = join(
      process.env.LOCALAPPDATA ??
      join(homedir(), 'AppData', 'Local'),
      'GitHubCopilotCLI',
      'copilot.exe'
    );

    return existsSync(exact) ? exact : 'copilot';
  }

  const localCli = fileURLToPath(
    new URL('../node_modules/.bin/copilot', import.meta.url)
  );

  return existsSync(localCli) ? localCli : 'copilot';
}

function runCli(prompt, signal, timeout = 90000) {
  return new Promise((resolve, reject) => {
    const args = [
      '--prompt', prompt,
      '--available-tools',
      '--disable-builtin-mcps',
      '--no-custom-instructions',
      '--no-auto-update',
      '--no-color',
      '--output-format', 'text',
      '--log-level', 'error',
    ];
    const child = spawn(resolveCliPath(), args, {
      cwd: process.cwd(),
      env: copilotRuntimeEnvironment(),
      shell: false,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error('Copilot excedió el tiempo disponible. Probá una consulta más breve.'));
    }, timeout);
    const abort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      reject(new Error('Generación cancelada.'));
    };
    signal?.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (code !== 0) {
        reject(new Error(stderr.trim().slice(0, 1000) || 'Copilot no pudo completar la solicitud.'));
      } else {
        resolve(stdout.trim());
      }
    });
  });
}

export async function getCopilotStatus() {
  try {
    const probe = await runCli('Respond exactly: COPILOT_AUTH_OK. No tools. No file access.', undefined, 60000);
    if (probe.includes('COPILOT_AUTH_OK') || probe.trim()) {
      return {
        available: true,
        authenticated: true,
        status: 'Copilot autenticado.',
        defaultModel: 'auto',
        models: [{ id: 'auto', name: 'Automático · Copilot' }],
      };
    }
  } catch (error) {
    const login = /auth|login|sign in|unauth|credential/i.test(error.message);
    return {
      available: true,
      authenticated: false,
      status: login ? 'Copilot requiere inicio de sesión.' : 'No se pudo consultar Copilot CLI.',
      loginCommand: '& "$env:LOCALAPPDATA\\GitHubCopilotCLI\\copilot.exe" login --device-code',
      defaultModel: 'auto',
      models: [],
    };
  }
  return {
    available: true,
    authenticated: false,
    status: 'No se pudo confirmar la autenticación.',
    loginCommand: '& "$env:LOCALAPPDATA\\GitHubCopilotCLI\\copilot.exe" login --device-code',
    defaultModel: 'auto',
    models: [],
  };
}

export async function buildCopilotSessionConfig(context, model = 'auto') {
  return {
    model,
    workingDirectory: tmpdir(),
    availableTools: [],
    tools: [],
    mcpServers: {},
    includedBuiltinAgents: [],
    includedBuiltinSkills: [],
    requestExtensions: false,
    enableMcpApps: false,
    enableExperimentalMode: false,
    enableSessionTelemetry: false,
    skipCustomInstructions: true,
    systemMessage: { mode: 'append', content: await buildSystemPrompt(context) },
  };
}

function compileConversation(messages) {
  const recent = [];
  let size = 0;
  for (const message of [...messages].reverse()) {
    if (size + message.content.length > 12000) break;
    recent.unshift(`${message.role === 'user' ? 'Analista' : 'AFU'}:\n${message.content}`);
    size += message.content.length;
  }
  return recent.join('\n\n');
}

export async function copilotChat(payload, signal) {
  validateChat(payload);
  const system = await buildSystemPrompt(payload.context);
  const recent = [];
  let size = 0;
  for (const message of [...payload.messages].reverse()) {
    if (size + message.content.length > 12000) break;
    recent.unshift(`${message.role === 'user' ? 'Analista' : 'AFU'}:\n${message.content}`);
    size += message.content.length;
  }
  const prompt = `${system}\n\nConversación:\n${recent.join('\n\n')}\n\nResponde al último mensaje del Analista.`;
  const shortResponse = /respuesta (?:corta|breve)|preguntas breves|solo tres preguntas/i.test(payload.messages.at(-1).content);
  const content = await runCli(prompt, signal, shortResponse ? 30000 : 90000);
  if (!content.trim()) throw new Error('Copilot no devolvió una respuesta.');
  return { content: content.trim(), model: 'auto' };
}