const { addMeetingCallableTools } = require('./meetingCallableTools');
const fs = require('fs');
const path = require('path');
const { actionDelimiter } = require('librechat-data-provider');

const actionSpec = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, '../../../../../config/juristai-agent-action-spec.json'),
    'utf8',
  ),
);
const configuredActionTools = Object.values(actionSpec.paths)
  .flatMap((methods) => Object.values(methods))
  .filter((operation) => typeof operation.operationId === 'string')
  .map((operation) => `${operation.operationId}${actionDelimiter}api_dev_juristai_org`);

describe('addMeetingCallableTools', () => {
  const requestBody = {
    appId: '4',
    caseId: 'case-1',
    juristaiToolContext: {
      user: { appId: '4' },
      case: { caseId: 'case-1' },
      availableTools: [
        { name: 'retrieve_public_docket_records', mcpCallable: true, appIds: ['1', '2'] },
        { name: 'send_email', mcpCallable: false },
        { name: 'untrusted.tool', mcpCallable: true },
      ],
    },
  };

  it('adds only scoped, registered MCP callables to a signed meeting turn', () => {
    const agent = { tools: ['retrieve_public_docket_records_mcp_juristai-django'] };

    addMeetingCallableTools(agent, requestBody, true);

    expect(agent.tools).toEqual(['retrieve_public_docket_records_mcp_juristai-django']);
  });

  it('binds canonical account and case lookup records to their registered MCP tool names', () => {
    const agent = { tools: [] };
    const meetingRequest = {
      juristaiToolContext: {
        user: { appId: '1' },
        availableTools: [
          {
            name: 'retrieve_my_cases',
            mcpToolName: 'list_my_cases',
            mcpCallable: true,
            appIds: ['1', '2'],
          },
          {
            name: 'retrieve_case_timeline',
            mcpToolName: 'list_case_timeline',
            mcpCallable: true,
            appIds: ['1', '2'],
          },
          {
            name: 'retrieve_latest_docket_entry',
            mcpToolName: 'get_latest_docket_entry',
            mcpCallable: true,
            appIds: ['1', '2'],
          },
          {
            name: 'retrieve_public_latest_docket_entry',
            mcpToolName: 'get_public_latest_docket_entry',
            mcpCallable: true,
            appIds: ['1', '2'],
          },
        ],
      },
    };

    addMeetingCallableTools(agent, meetingRequest, true);

    expect(agent.tools).toEqual([
      'list_my_cases_mcp_juristai-django',
      'list_case_timeline_mcp_juristai-django',
      'get_latest_docket_entry_mcp_juristai-django',
      'get_public_latest_docket_entry_mcp_juristai-django',
    ]);
  });

  it('leaves ordinary turns unchanged even if a tool context is present', () => {
    const agent = { tools: [] };

    addMeetingCallableTools(agent, requestBody, false);

    expect(agent.tools).toEqual([]);
  });

  it('adds no tool when the request has no authenticated app/case scope', () => {
    const agent = { tools: [] };
    const unscopedRequest = {
      juristaiToolContext: {
        availableTools: [
          { name: 'retrieve_public_docket_records', mcpCallable: true, appIds: ['1', '2'] },
        ],
      },
    };

    addMeetingCallableTools(agent, unscopedRequest, true);

    expect(agent.tools).toEqual([]);
  });

  it('uses Django’s tool context as the trusted app scope when request metadata omits it', () => {
    const agent = { tools: [] };
    const meetingRequest = {
      juristaiToolContext: {
        user: { appId: '1' },
        availableTools: [
          { name: 'retrieve_public_docket_records', mcpCallable: true, appIds: ['1', '2'] },
        ],
      },
    };

    addMeetingCallableTools(agent, meetingRequest, true);

    expect(agent.tools).toEqual(['retrieve_public_docket_records_mcp_juristai-django']);
  });

  it('adds shared read tools and owner-checked session controls for a signed meeting', () => {
    const agent = { tools: [] };
    const meetingRequest = {
      juristaiToolContext: {
        user: { appId: '4' },
        availableTools: [
          { name: 'search_imanage_documents', mcpCallable: true },
          { name: 'control_meeting_session', mcpCallable: true },
          { name: 'update_clio_matter', mcpCallable: false },
        ],
      },
    };

    addMeetingCallableTools(agent, meetingRequest, true);

    expect(agent.tools).toEqual([
      'search_imanage_documents_mcp_juristai-django',
      'control_meeting_session_mcp_juristai-django',
    ]);
  });

  it('binds the full cross-channel voice catalog without truncating it', () => {
    const agent = { tools: [] };
    const availableTools = Array.from({ length: 134 }, (_, index) => ({
      name: `shared_voice_tool_${index}`,
      mcpCallable: true,
    }));
    const meetingRequest = {
      appId: '4',
      channel: 'meeting',
      juristaiToolContext: {
        user: { appId: '4' },
        availableTools,
      },
    };

    addMeetingCallableTools(agent, meetingRequest, true);

    expect(agent.tools).toHaveLength(134);
    expect(agent.tools).toEqual(availableTools.map(({ name }) => `${name}_mcp_juristai-django`));
  });

  it('preserves every configured OpenAPI Action tool when adding meeting MCP tools', () => {
    const agent = { tools: configuredActionTools };
    const meetingRequest = {
      channel: 'meeting',
      juristaiToolContext: {
        user: { appId: '4' },
        availableTools: [{ name: 'search_imanage_documents', mcpCallable: true }],
      },
    };

    addMeetingCallableTools(agent, meetingRequest, true);

    expect(agent.tools).toHaveLength(configuredActionTools.length + 1);
    expect(agent.tools).toEqual(
      expect.arrayContaining([
        ...configuredActionTools,
        'search_imanage_documents_mcp_juristai-django',
      ]),
    );

    const actionOperationIds = new Set(
      Object.values(actionSpec.paths)
        .flatMap((methods) => Object.values(methods))
        .map((operation) => operation.operationId),
    );
    // These previously missing channel actions now have authenticated
    // Django Action executors and must remain available during meeting runs.
    for (const operationId of [
      'generate-pitch-deck',
      'get-pitch-deck-job-status',
      'get-pitch-deck-job-result',
      'create-knowledge-record-proposal',
      'create-negotiation-memory-proposal',
      'list-clio-matter-documents',
      'list-clio-document-versions',
      'import-clio-version',
      'refresh-clio-import',
    ]) {
      expect(actionOperationIds.has(operationId)).toBe(true);
    }
  });

  it('does not let an active voice meeting recursively join another meeting', () => {
    const agent = { tools: [] };
    const meetingRequest = {
      channel: 'meeting',
      juristaiToolContext: {
        user: { appId: '4' },
        availableTools: [{ name: 'join_meeting', mcpCallable: true }],
      },
    };

    addMeetingCallableTools(agent, meetingRequest, true);

    expect(agent.tools).toEqual([]);
  });

  it('keeps app-restricted public docket tools out of another app scope', () => {
    const agent = { tools: [] };
    const meetingRequest = {
      juristaiToolContext: {
        user: { appId: '3' },
        availableTools: [
          {
            name: 'retrieve_public_docket_records',
            mcpCallable: true,
            appIds: ['1', '2'],
          },
        ],
      },
    };

    addMeetingCallableTools(agent, meetingRequest, true);

    expect(agent.tools).toEqual([]);
  });

  it.each([[{ ...requestBody, appId: '5' }], [{ ...requestBody, caseId: 'case-2' }]])(
    'fails closed when request scope does not match Django tool context',
    (scopedRequest) => {
      const agent = { tools: [] };

      addMeetingCallableTools(agent, scopedRequest, true);

      expect(agent.tools).toEqual([]);
    },
  );
});
