import { logger } from '@librechat/data-schemas';
import { actionDelimiter } from 'librechat-data-provider';

/** OpenAI rejects a request that declares more tools than this (`array_above_max_length`). */
export const MAX_PROVIDER_TOOLS = 128;

const IN_HOUSE_APP = '5';
const STARTUP_APPS: ReadonlySet<string> = new Set(['3', '4']);

/** Court-litigation drafting and docket operations, which the in-house workspace has no surface for. */
const LITIGATION_OPERATIONS: ReadonlySet<string> = new Set([
  'check-docket-updates',
  'demand-letter',
  'generate-adversarial',
  'generate-lawsuit',
  'generate-motion',
  'get-latest-docket-entry',
  'list-motion-templates',
  'manual-docket-structurer',
  'procedural-posture',
  'recommend-lawsuit',
  'recommended-filings',
  'show-motion-template',
  'templatize-motion-template',
]);

function actionOperation(tool: string): string | undefined {
  const delimiterIndex = tool.lastIndexOf(actionDelimiter);
  return delimiterIndex > 0 ? tool.slice(0, delimiterIndex) : undefined;
}

function belongsToApp(operation: string, appId: string): boolean {
  if (operation.startsWith('in-house-')) {
    return appId === IN_HOUSE_APP;
  }
  if (operation.startsWith('seriesai-')) {
    return STARTUP_APPS.has(appId);
  }
  return appId !== IN_HOUSE_APP || !LITIGATION_OPERATIONS.has(operation);
}

/**
 * Narrows the shared Vienna agent's action tools to the ones the requesting app
 * can use, so the provider request stays under the tool-count limit. The agent
 * carries every app's operations; sent whole, the primary model rejects the
 * request and a fallback answers without the system prompt.
 *
 * Drops a route-alias duplicate (`name_2`) whenever `name` is present, for every
 * caller. App scoping applies only when the request names an app. MCP and
 * built-in tools are returned untouched.
 */
export function selectToolsForApp(
  tools: readonly string[] | undefined,
  appId: string | number | undefined,
): string[] {
  const all = tools ?? [];
  const app = String(appId ?? '').trim();
  const operations = new Set<string>();
  for (const tool of all) {
    const operation = actionOperation(tool);
    if (operation) {
      operations.add(operation);
    }
  }

  const selected: string[] = [];
  for (const tool of all) {
    const operation = actionOperation(tool);
    if (!operation) {
      selected.push(tool);
      continue;
    }
    const alias = operation.match(/^(.+)_\d+$/)?.[1];
    if (alias && operations.has(alias)) {
      continue;
    }
    if (app && !belongsToApp(operation, app)) {
      continue;
    }
    selected.push(tool);
  }

  if (selected.length > MAX_PROVIDER_TOOLS) {
    logger.error('agent_tool_limit_exceeded', {
      appId: app,
      toolCount: selected.length,
      limit: MAX_PROVIDER_TOOLS,
    });
  }
  return selected;
}
