import fs from 'fs';
import path from 'path';
import { actionDelimiter } from 'librechat-data-provider';
import { MAX_PROVIDER_TOOLS, selectToolsForApp } from '../appTools';

const DOMAIN = 'YXBpLWRldi';
const MCP_TOOLS = [
  'join_meeting_mcp_juristai-django',
  'retrieve_case_individuals_mcp_juristai-django',
];
const action = (operation: string): string => `${operation}${actionDelimiter}${DOMAIN}`;

type OpenAPISpec = { paths: Record<string, Record<string, { operationId?: string }>> };

/** The tool list the deployed Vienna agent is bound to: every spec operation plus the MCP tools. */
function boundAgentTools(): string[] {
  const specPath = path.resolve(__dirname, '../../../../../config/juristai-agent-action-spec.json');
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8')) as OpenAPISpec;
  const operations = Object.values(spec.paths).flatMap((methods) =>
    Object.values(methods).flatMap((operation) =>
      operation?.operationId ? [operation.operationId] : [],
    ),
  );
  return [...operations.map(action), ...MCP_TOOLS];
}

describe('selectToolsForApp', () => {
  it('reproduces the failure: the whole bound tool list is over the provider limit', () => {
    expect(boundAgentTools().length).toBeGreaterThan(MAX_PROVIDER_TOOLS);
  });

  it.each(['1', '2', '3', '4', '5'])('keeps app %s at or under the provider limit', (appId) => {
    const selected = selectToolsForApp(boundAgentTools(), appId);
    expect(selected.length).toBeLessThanOrEqual(MAX_PROVIDER_TOOLS);
    expect(selected).toEqual(expect.arrayContaining(MCP_TOOLS));
  });

  it('gives in-house its own operations and not litigation or start-up ones', () => {
    const selected = selectToolsForApp(boundAgentTools(), 5);
    expect(selected).toContain(action('in-house-request-list'));
    expect(selected).toContain(action('create-action-item'));
    expect(selected).not.toContain(action('generate-motion'));
    expect(selected).not.toContain(action('seriesai-execute-tool'));
  });

  it('keeps litigation operations for the litigation apps and hides in-house ones', () => {
    const selected = selectToolsForApp(boundAgentTools(), '2');
    expect(selected).toContain(action('generate-motion'));
    expect(selected).toContain(action('check-docket-updates'));
    expect(selected).not.toContain(action('in-house-request-list'));
    expect(selected).not.toContain(action('seriesai-execute-tool'));
  });

  it('gives the start-up apps their own operations', () => {
    const selected = selectToolsForApp(boundAgentTools(), '4');
    expect(selected).toContain(action('seriesai-execute-tool'));
    expect(selected).not.toContain(action('in-house-request-list'));
  });

  it('drops a route-alias duplicate only when the original is present', () => {
    expect(
      selectToolsForApp([action('show-motion-template'), action('show-motion-template_2')], '2'),
    ).toEqual([action('show-motion-template')]);
    expect(selectToolsForApp([action('orphan_2')], '2')).toEqual([action('orphan_2')]);
  });

  it('applies no app scoping when the request names no app', () => {
    const tools = [action('in-house-request-list'), action('generate-motion'), ...MCP_TOOLS];
    expect(selectToolsForApp(tools, undefined)).toEqual(tools);
    expect(selectToolsForApp(undefined, '5')).toEqual([]);
  });
});
