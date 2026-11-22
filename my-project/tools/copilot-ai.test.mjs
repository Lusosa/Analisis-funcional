import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCopilotSessionConfig, copilotRuntimeEnvironment } from './copilot-ai.mjs';

const project = { mode: 'project', client: 'Cliente Sintetico', project: 'Turnos medicos' };

test('Copilot solo recibe herramientas explicitas y ninguna integrada', async () => {
  const config = await buildCopilotSessionConfig(project, 'auto');
  assert.deepEqual(config.availableTools, []);
  assert.deepEqual(config.tools, []);
  assert.deepEqual(config.mcpServers, {});
  assert.deepEqual(config.includedBuiltinAgents, []);
  assert.deepEqual(config.includedBuiltinSkills, []);
  assert.equal(config.requestExtensions, false);
  assert.equal(config.enableMcpApps, false);
  assert.equal(config.enableSessionTelemetry, false);
  assert.equal(config.model, 'auto');
});

test('el prompt de Copilot mantiene el nucleo y aisla Bancor', async () => {
  const generic = await buildCopilotSessionConfig(project);
  assert.match(generic.systemMessage.content, /asistente corporativo de Wemox/);
  assert.ok(!generic.systemMessage.content.includes('# Contexto de cliente: Bancor'));

  const bancor = await buildCopilotSessionConfig({ ...project, client: 'Bancor' });
  assert.ok(bancor.systemMessage.content.includes('# Contexto de cliente: Bancor'));
});

test('el runtime Copilot no hereda tokens de Azure ni GitHub', () => {
  const environment = copilotRuntimeEnvironment({
    PATH: 'C:\\tools',
    USERPROFILE: 'C:\\Users\\Synthetic',
    COPILOT_HOME: 'C:\\Users\\Synthetic\\.copilot',
    AZDO_PAT: 'must-not-pass',
    GH_TOKEN: 'must-not-pass',
    GITHUB_TOKEN: 'must-not-pass',
    COPILOT_GITHUB_TOKEN: 'must-not-pass',
  });
  assert.equal(environment.PATH, 'C:\\tools');
  assert.equal(environment.USERPROFILE, 'C:\\Users\\Synthetic');
  assert.ok(!('AZDO_PAT' in environment));
  assert.ok(!('GH_TOKEN' in environment));
  assert.ok(!('GITHUB_TOKEN' in environment));
  assert.ok(!('COPILOT_GITHUB_TOKEN' in environment));
  assert.ok(!('COPILOT_CLI_PATH' in environment));
});