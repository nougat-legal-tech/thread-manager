function buildAgentTools({
  existingTools,
  actionTools,
  encodedDomain,
  legacyDomain,
  actionId,
  meetingToolKey,
  caseRosterToolKey,
  judgeContextToolKey,
}) {
  const managedMcpTools = [meetingToolKey, caseRosterToolKey, judgeContextToolKey].filter(Boolean);
  const preservedTools = (Array.isArray(existingTools) ? existingTools : []).filter(
    (tool) =>
      !(
        tool &&
        (managedMcpTools.includes(tool) ||
          tool.includes(encodedDomain) ||
          tool.includes(legacyDomain) ||
          tool.includes(actionId))
      ),
  );
  return [...new Set([...preservedTools, ...actionTools, ...managedMcpTools])];
}

const ROSTER_INSTRUCTION =
  'For questions about people in the current case, including parties, counsel and judges, call retrieve_case_individuals for the active case before answering. Answer only from the returned roster. If retrieval fails or returns no people, state that you could not verify the roster. Never substitute names from memory or another matter.';

function withRosterInstruction(instructions) {
  const current = String(instructions || '').trim();
  return current.includes(ROSTER_INSTRUCTION)
    ? current
    : [current, ROSTER_INSTRUCTION].filter(Boolean).join('\n\n');
}

module.exports = { buildAgentTools, withRosterInstruction };
