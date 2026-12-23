import { createServer } from 'node:http';
import { startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

const body = '昨晚下着雪。我走到老朋友家门口，没敲门就折返了。\n回去的路上，倒觉得这一趟没白走。';
const quote = '吾本乘兴而行，兴尽而返，何必见戴？';
const ideas = [
  { anchor: '没敲门就折返了', title: '雪夜访戴', note: '王子猷乘雪夜去访戴安道，到了门口却转身回家。兴致已尽，见不见朋友都可以。', quote, sourceId: 's1' },
  { anchor: '这一趟没白走', title: '寻西山隐者不遇', note: '让人想到丘为上山访友，虽未遇见隐者，沿途的草色和松声已足以让人尽兴。', quote: null, sourceId: 's2' },
];
const url = 'https://www.gushiwen.cn/shiwenv_2854961f82f5.aspx';
const source = '世说新语·任诞';
const poem = 'https://www.edu.cn/example';
const secret = 'test-only-secret-1234';

// Controlled loopback providers. Everything between the browser and the two upstream calls is real.
async function providers(t, configured = true) {
  const models = [], search = [];
  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    if (request.method === 'GET' && request.url?.split('?')[0] === '/v1/models') {
      response.end(JSON.stringify({ data: [] }));
      return;
    }
    let raw = '';
    request.setEncoding('utf8');
    for await (const chunk of request) raw += chunk;
    const data = JSON.parse(raw);
    if (request.url === '/v1/chat/completions') {
      const input = JSON.parse(data.messages[1].content);
      models.push({ name: data.model, input, key: request.headers.authorization });
      const result = input.sources ? { annotations: ideas } : { queries: ['乘兴而行 雪夜访戴'] };
      response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
      return;
    }
    search.push({ data, key: request.headers.authorization });
    const target = data.params.arguments.urls?.[0];
    const text = data.params.name === 'web_search_exa'
      ? `Title: ${source}\nURL: ${url}\n\n---\n\nTitle: 丘为《寻西山隐者不遇》赏析\nURL: ${poem}`
      : `# 作品\nURL: ${target}\n\n${target === poem ? '诗人上山寻人，山间草色松声让他尽兴。' : '王子猷曰：“' + quote + '”'}`;
    response.end(JSON.stringify({ id: 1, jsonrpc: '2.0', result: { content: [{ type: 'text', text }] } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const host = `http://127.0.0.1:${server.address().port}`;
  const origin = await startService(t, { STH_ANNOTATION_SEARCH_URL: host + '/mcp' });
  const invoke = webInvoke(origin);
  const baseUrl = host + '/v1';
  if (configured) await invoke('generation.models.change', {
    expectedRevision: 0, change: { action: 'save', baseUrl, model: 'local', selfHosted: true },
  });
  return { origin, invoke, baseUrl, models, search };
}

export { providers, body, ideas, quote, url, poem, secret };
