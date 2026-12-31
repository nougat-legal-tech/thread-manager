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

const JUDGE_CONTEXT_INSTRUCTION =
  'For questions about the assigned judge, judicial background, opinions, chambers rules, or court rules in the active case, call retrieve_judge_context after the roster lookup using the same active case scope. For rule questions pass the user question in query to retrieve indexed passages. Cite the returned source URLs and rule documents, and do not infer judicial tendencies or outcomes.';

const PREVIOUS_JUDGE_CONTEXT_INSTRUCTION =
  'For questions about the assigned judge, judicial background, opinions, chambers rules, or court rules in the active case, call retrieve_judge_context after the roster lookup using the same active case scope. Cite the returned source URLs, use only case-authorized rule uploads, and do not infer judicial tendencies or outcomes.';

function withRosterInstruction(instructions) {
  const current = String(instructions || '')
    .replace(PREVIOUS_JUDGE_CONTEXT_INSTRUCTION, JUDGE_CONTEXT_INSTRUCTION)
    .trim();
  const missing = [ROSTER_INSTRUCTION, JUDGE_CONTEXT_INSTRUCTION].filter(
    (instruction) => !current.includes(instruction),
  );
  return [current, ...missing].filter(Boolean).join('\n\n');
}
module.exports = { buildAgentTools, withRosterInstruction };
