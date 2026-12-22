const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { JSDOM } = require('jsdom');
const ts = require('typescript');

// Exercise the application sanitizer without starting the frontend.
const dom = new JSDOM('');
global.window = dom.window;
global.document = dom.window.document;
global.Node = dom.window.Node;
const filename = path.join(__dirname, '../client/src/utils/configHtml.ts');
const source = fs.readFileSync(filename, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;
const application = new Module(filename, module);
application.filename = filename;
application.paths = Module._nodeModulePaths(path.dirname(filename));
application._compile(compiled, filename);
const {
  sanitizeConfigHtml,
  createConfigHtmlSanitizer,
  createConfigHtmlTextSanitizer,
  CONFIG_HTML_BLOCK_TAGS,
  CONFIG_HTML_CLASS_ATTR,
} = application.exports;

test('removes unsupported content and preserves allowed formatting', () => {
  assert.equal(
    sanitizeConfigHtml('<script>bad()</script><strong>Learn</strong>'),
    '<strong>Learn</strong>',
  );
});

test('normalizes links while preserving configured rich text', () => {
  const sanitize = createConfigHtmlSanitizer({
    allowedTags: CONFIG_HTML_BLOCK_TAGS,
    allowedAttr: CONFIG_HTML_CLASS_ATTR,
  });
  assert.equal(
    sanitize('<p class="notice">Read <a href="https://example.com" target="_self">more</a></p>'),
    '<p class="notice">Read <a href="https://example.com" target="_blank" rel="noopener noreferrer">more</a></p>',
  );
  assert.equal(
    sanitize('<a href="//example.com">Remote</a>'),
    '<a target="_blank" rel="noopener noreferrer">Remote</a>',
  );
});

test('extracts inert text with block spacing', () => {
  assert.equal(
    createConfigHtmlTextSanitizer()('<p>Read<br>A &amp; B</p><script>bad()</script><p>Next</p>'),
    'Read A & B Next',
  );
  dom.window.close();
});
