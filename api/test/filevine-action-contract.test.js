const fs = require('fs');
const path = require('path');

const specPath = path.resolve(__dirname, '..', '..', 'config', 'juristai-agent-action-spec.json');
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));

describe('Vienna Filevine action contract', () => {
  test('the chat action can explicitly create a task without optional assignment fields', () => {
    const operation =
      spec.paths['/api/core/integrations/filevine/projects/{project_id}/notes/'].post;
    const schemaRef = operation.requestBody.content['application/json'].schema.$ref;
    const schemaName = schemaRef.split('/').pop();
    const schema = spec.components.schemas[schemaName];

    expect(operation.operationId).toBe('create-filevine-note');
    expect(operation.summary).toContain('Set isTask=true for any requested task');
    expect(schema.properties.isTask).toMatchObject({ type: 'boolean' });
    expect(schema.required).toEqual(expect.arrayContaining(['body', 'confirmation']));
    expect(schema.required).not.toContain('isTask');
    expect(schema.required).not.toContain('assigneeUserId');
    expect(schema.required).not.toContain('targetDate');
    expect(schema.properties.confirmation.description).toContain(
      'without asking for a second confirmation',
    );
  });

  test('direct section updates use the same confirmation guidance as the Django and MCP tools', () => {
    const schema = spec.components.schemas.PatchedFilevineUpdateSection;

    expect(schema.properties.confirmation.description).toContain(
      'without asking for a second confirmation',
    );
    expect(spec.components.schemas.FilevineApiWrite.properties.confirmation.description).toContain(
      'the user typed after reviewing the target and change',
    );
  });
});
