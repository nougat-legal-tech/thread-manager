function buildAgentTools({
  existingTools,
  actionTools,
  encodedDomain,
  legacyDomain,
  actionId,
  meetingToolKey,
  caseRosterToolKey,
}) {
  const managedMcpTools = [meetingToolKey, caseRosterToolKey].filter(Boolean);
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

module.exports = { buildAgentTools };
