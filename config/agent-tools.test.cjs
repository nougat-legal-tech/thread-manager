const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildAgentTools, withRosterInstruction } = require('./agent-tools');

test('roster guidance preserves existing instructions and is idempotent', () => {
  const instructions = withRosterInstruction('Existing guidance');
  assert.ok(instructions.startsWith('Existing guidance'));
  assert.ok(instructions.includes('call retrieve_case_individuals'));
  assert.equal(withRosterInstruction(instructions), instructions);
});

test('agent tool attachment binds the case roster MCP tool and is idempotent', () => {
  const options = {
    existingTools: [
      'execute_code',
      'search_case_mcp_existing-server',
      'retrieve_case_individuals_mcp_juristai-django',
      'old_case_tool_action_api_dev_juristai_org',
    ],
    actionTools: ['get_case_action_api_dev_juristai_org'],
    encodedDomain: 'api_dev_juristai_org',
    legacyDomain: 'api_dev_juristai_org',
    actionId: 'old-action-id',
    meetingToolKey: 'join_meeting_mcp_juristai-django',
    caseRosterToolKey: 'retrieve_case_individuals_mcp_juristai-django',
  };
  const firstBinding = buildAgentTools(options);
  const secondBinding = buildAgentTools({ ...options, existingTools: firstBinding });

  assert.deepEqual(firstBinding, [
    'execute_code',
    'search_case_mcp_existing-server',
    ...options.actionTools,
    options.meetingToolKey,
    options.caseRosterToolKey,
  ]);
  assert.deepEqual(secondBinding, firstBinding);
});
