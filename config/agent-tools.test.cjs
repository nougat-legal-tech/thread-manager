const { buildAgentTools, withRosterInstruction } = require('./agent-tools');

test('roster guidance preserves existing instructions and is idempotent', () => {
  const instructions = withRosterInstruction('Existing guidance');
  expect(instructions.startsWith('Existing guidance')).toBe(true);
  expect(instructions).toContain('call retrieve_case_individuals');
  expect(instructions).toContain('call retrieve_judge_context');
  expect(instructions).toContain('user question in query');
  expect(withRosterInstruction(instructions)).toBe(instructions);
});

test('updates previously installed judge guidance without duplicating it', () => {
  const previous = 'For questions about the assigned judge, judicial background, opinions, chambers rules, or court rules in the active case, call retrieve_judge_context after the roster lookup using the same active case scope. Cite the returned source URLs, use only case-authorized rule uploads, and do not infer judicial tendencies or outcomes.';
  const updated = withRosterInstruction(`Existing guidance\n\n${previous}`);
  expect(updated).not.toContain(previous);
  expect(updated).toContain('user question in query');
  expect(withRosterInstruction(updated)).toBe(updated);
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
    judgeContextToolKey: 'retrieve_judge_context_mcp_juristai-django',
  };
  const firstBinding = buildAgentTools(options);
  const secondBinding = buildAgentTools({ ...options, existingTools: firstBinding });

  expect(firstBinding).toEqual([
    'execute_code',
    'search_case_mcp_existing-server',
    ...options.actionTools,
    options.meetingToolKey,
    options.caseRosterToolKey,
    options.judgeContextToolKey,
  ]);
  expect(secondBinding).toEqual(firstBinding);
});
