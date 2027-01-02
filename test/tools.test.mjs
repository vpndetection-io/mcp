// The manifest itself, and the behaviors a transport relies on.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Client, ProtocolErrorCode } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { InMemoryTransport, Server } from '@modelcontextprotocol/server';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { VPNDetection } from 'vpndetection';

import { createTools, DOWNLOADS_LIMIT, registerTools } from '../dist/index.js';
import { clientOptions } from '../dist/env.js';
import {
    DATABASE_METADATA_SCHEMA, DATABASE_SCHEMA, DB_CHECKSUMS_SCHEMA, DOWNLOAD_SCHEMA, ENTITLEMENT_SCHEMA,
    LOOKUP_RESULT_SCHEMA,
} from '../dist/schema.gen.js';

const data = JSON.parse(readFileSync(new URL('../testdata/testdata.json', import.meta.url), 'utf8'));

// MCP names the allowed characters explicitly; a name outside them is a tool
// some clients will refuse to surface at all.
const NAME_CHARS = /^[A-Za-z0-9_.-]{1,128}$/;

function toolsFor(fetchImpl, opts = {}) {
    const client = new VPNDetection({ apiKey: 'k', cache: false, fetch: fetchImpl });
    return createTools({ client: client, ...opts });
}

function serving(body, status = 200) {
    return async () => new Response(JSON.stringify(body), {
        status: status, headers: { 'content-type': 'application/json' },
    });
}

test('every tool is well formed', () => {
    for (const { tool } of toolsFor(serving({}))) {
        assert.match(tool.name, NAME_CHARS, tool.name);
        assert.ok(tool.description.length > 40, `${tool.name}: description too thin`);
        assert.equal(tool.inputSchema.type, 'object', tool.name);
        assert.ok(tool.outputSchema, `${tool.name}: no outputSchema`);
        assert.equal(tool.annotations.readOnlyHint, true, `${tool.name}: must be read-only`);
    }
});

// Claude's connector directory reads a tool's name from `annotations.title` and
// flags every tool without one, however the top-level `title` reads. Both are
// published, and they are the same string.
test('every tool carries its title in its annotations too', () => {
    for (const { tool } of toolsFor(serving({}))) {
        assert.ok(tool.title, `${tool.name}: no title`);
        assert.equal(tool.annotations.title, tool.title, `${tool.name}: annotations.title`);
    }
});

// OpenAI's plugin review requires all three hints as explicit booleans on every
// tool; an absent destructiveHint means true to an MCP client.
test('every tool states whether it reads, destroys and reaches the open world', () => {
    for (const { tool } of toolsFor(serving({}))) {
        for (const hint of ['readOnlyHint', 'destructiveHint', 'openWorldHint']) {
            assert.equal(typeof tool.annotations[hint], 'boolean', `${tool.name}: ${hint}`);
        }
        assert.equal(tool.annotations.destructiveHint, false, `${tool.name}: destructiveHint`);
    }
});

// OpenAI's scan reads a description as a person would: one that says what a call costs, or that something is deleted, has
// its read-only hint doubted, and the tool is held back from ChatGPT until an appeal.
test('no tool says what a call costs, nor that it deletes', () => {
    for (const { tool } of toolsFor(serving({}))) {
        assert.doesNotMatch(tool.description, /\b(costs?|counts? as|charged?|billed|invoiced?|deletes?|deleted)\b/i, tool.name);
    }
});

// OpenAI's openWorldHint is a public or open-ended set of entities: any address is one, where the
// account and our own catalog are bounded.
test('only the lookups reach the open world', () => {
    const open = toolsFor(serving({})).filter((d) => d.tool.annotations.openWorldHint);
    assert.deepEqual(open.map((d) => d.tool.name), ['lookup_ip', 'lookup_ips']);
});

test('no tool downloads a database', () => {
    const names = toolsFor(serving({})).map((d) => d.tool.name);
    assert.deepEqual(names, [
        'lookup_ip', 'lookup_ips', 'my_entitlement', 'list_databases', 'database_metadata',
        'database_checksum', 'list_downloads',
    ]);
    for (const n of names) {
        assert.doesNotMatch(n, /download(?!s$)/,
            'a download tool would hand an agent a multi-GB file');
    }
});

test('the database tools can be withheld', () => {
    const names = toolsFor(serving({}), { database: false }).map((d) => d.tool.name);
    assert.deepEqual(names, ['lookup_ip', 'lookup_ips', 'my_entitlement']);
});

// Uncapped by decision: the caller's whole list goes in one call and the SDK
// splits it at the endpoint's own bound. A private address is answered locally,
// so it never takes room in a batch.
test('lookup_ips takes any number of addresses, one POST /batch per 1000', async () => {
    const posts = [];
    const batchServer = async (input) => {
        const { ips } = JSON.parse(await input.text());
        posts.push({ method: input.method, path: new URL(input.url).pathname, ips: ips });
        const results = Object.fromEntries(ips.map((ip) => [ip, { ip: ip, is_vpn: false }]));
        return new Response(JSON.stringify({ results: results, errors: {} }), {
            status: 200, headers: { 'content-type': 'application/json' },
        });
    };
    const batch = toolsFor(batchServer).find((d) => d.tool.name === 'lookup_ips');
    assert.equal(batch.tool.inputSchema.properties.ips.maxItems, undefined, 'no cap is published');

    const routable = Array.from({ length: 2500 }, (_, i) => `9.9.${(i >> 8) & 255}.${i & 255}`);
    const bogons = Array.from({ length: 100 }, (_, i) => `10.0.0.${i}`);
    const out = await batch.handler({ ips: [...routable, ...bogons], detail: 'full' });

    assert.equal(out.isError, undefined, 'a long list must be answered, not refused');
    assert.deepEqual(posts.map((p) => `${p.method} ${p.path}`), Array(3).fill('POST /batch'));
    assert.deepEqual(posts.map((p) => p.ips.length).sort((a, b) => b - a), [1000, 1000, 500]);
    assert.deepEqual(posts.flatMap((p) => p.ips).sort(), [...routable].sort(),
        'every routable address is sent exactly once, and no private one is sent at all');

    const { results } = out.structuredContent;
    assert.equal(Object.keys(results).length, 2600, 'one entry per address');
    assert.ok(routable.every((ip) => results[ip].is_vpn === false), 'a served answer per address');
    assert.ok(bogons.every((ip) => results[ip].is_bogon === true), 'a local answer per bogon');
});

// The hosted server keeps each list for the view that draws it, and names the kept one in the answer.
test('a transport that keeps lists is handed each one whole, and what it says joins the answer', async () => {
    const handed = [];
    const [many] = createTools({
        client: new VPNDetection({ apiKey: 'k', cache: false, fetch: serving({}) }),
        keepList: async (list, call) => {
            handed.push([list.addresses, list.answered.length, list.failed.length, call.params.name]);
            return { list: 'kept-1' };
        },
    }).filter((d) => d.tool.name === 'lookup_ips');
    const call = { params: { name: 'lookup_ips' }, ctx: undefined };
    for (const detail of ['short', 'full']) {
        const { structuredContent } = await many.handler({ ips: ['10.0.0.1', '10.0.0.2'], detail: detail }, call);
        assert.equal(structuredContent.list, 'kept-1', detail);
        assert.equal(structuredContent.checked, 2, detail);
    }
    assert.deepEqual(handed, Array(2).fill([['10.0.0.1', '10.0.0.2'], 2, 0, 'lookup_ips']));
});

test('an upstream failure becomes a tool execution error, not a throw', async () => {
    const defs = toolsFor(serving({ error: 'no such dataset' }, 404));
    const meta = defs.find((d) => d.tool.name === 'database_metadata');
    const out = await meta.handler({ dataset_id: 'nope' });
    assert.equal(out.isError, true);
    assert.equal(out.structuredContent, undefined, 'an error must not be validated as a success');
    assert.ok(JSON.parse(out.content[0].text).error.kind, 'the error carries a kind the model can act on');
});

// The hosted server depends on this package AND on `vpndetection`, so the two
// can each resolve their own copy of the module. Two copies of a class are two
// identities, so an `instanceof` check would quietly report every upstream
// failure as `internal` - losing the real kind and the retryable flag. This
// stands in a foreign error object carrying the right shape and no shared
// prototype, which is exactly what that situation produces.
test('an upstream error is classified by shape, not by class identity', async () => {
    const foreign = Object.assign(new Error('invalid API key'), {
        name: 'VPNDetectionError',
        kind: 'unauthorized',
        retryable: false,
    });
    const out = await throwingClient(foreign).handler({ ip: '1.1.1.1' });

    const { error } = JSON.parse(out.content[0].text);
    assert.equal(out.isError, true);
    assert.equal(error.kind, 'unauthorized', 'a duplicate module copy must not degrade the kind');
    assert.equal(error.retryable, false);
});

test('an unrecognized throw still produces a readable error', async () => {
    const out = await throwingClient(new Error('socket exploded')).handler({ ip: '1.1.1.1' });
    const { error } = JSON.parse(out.content[0].text);
    assert.equal(error.kind, 'internal');
});

// Rejects from the CLIENT rather than from fetch: the SDK's own retry layer
// turns a transport throw into its own `network` error, so a stub one level
// lower would never reach the classifier under test.
function throwingClient(err) {
    const client = { lookup: async () => { throw err; } };
    return createTools({ client: client }).find((d) => d.tool.name === 'lookup_ip');
}

test('every lookup fixture validates against the published outputSchema', async () => {
    const ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(ajv);

    for (const c of data.lookup) {
        const defs = toolsFor(serving(c.body, c.status));
        const lookup = defs.find((d) => d.tool.name === 'lookup_ip');
        const validate = ajv.compile(lookup.tool.outputSchema);
        const out = await lookup.handler({ ip: c.body.ip });
        // A capped answer is a tool error, whose basics and coverage must still read as a result's.
        const { result, coverage } = out.isError === true ? JSON.parse(out.content[0].text) : out.structuredContent;
        assert.ok(validate({ result: result, coverage: coverage }),
            `${c.name}: ${ajv.errorsText(validate.errors)}`);
    }
});

test('a bogon answer also validates', async () => {
    const ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(ajv);
    const defs = toolsFor(serving({}));
    const lookup = defs.find((d) => d.tool.name === 'lookup_ip');
    const validate = ajv.compile(lookup.tool.outputSchema);
    const out = await lookup.handler({ ip: '10.0.0.1' });
    assert.ok(validate(out.structuredContent), ajv.errorsText(validate.errors));
});

// The SDK sets `isBogon` from a served `is_bogon` too, so the flag alone does not mean
// "answered locally": an answer the API served is passed on as served, in its plan's
// shape, never rebuilt in the widest one.
test('a served answer marked is_bogon is the answer the API served', async () => {
    const served = { ip: '9.9.9.9', is_bogon: true, is_vpn: false };
    const lookup = toolsFor(serving(served)).find((d) => d.tool.name === 'lookup_ip');

    const out = await lookup.handler({ ip: served.ip });

    assert.deepEqual(out.structuredContent.result, served);
});

// Validating proves nothing about a member the schema never names, because a result
// schema admits extra keys. A bogon's body is this package's own, so every key it
// writes must be one the schema declares.
test('every member a bogon answer carries is declared, in both lookup tools', async () => {
    const defs = toolsFor(serving({}));
    const one = defs.find((d) => d.tool.name === 'lookup_ip');
    const many = defs.find((d) => d.tool.name === 'lookup_ips');
    const undeclared = (answer, schema) => Object.keys(answer).filter((k) => !(k in schema.properties));

    const single = (await one.handler({ ip: '10.0.0.1' })).structuredContent.result;
    assert.deepEqual(undeclared(single, one.tool.outputSchema.properties.result), []);
    const entry = (await many.handler({ ips: ['10.0.0.1'], detail: 'full' })).structuredContent.results['10.0.0.1'];
    const entrySchema = many.tool.outputSchema.properties.results.additionalProperties.anyOf[0];
    assert.deepEqual(undeclared(entry, entrySchema), []);
});

// The API's refusal of a lookup past its organization's quota: a 429 without Retry-After.
const QUOTA_SPENT = JSON.parse(readFileSync(new URL('../spec/openapi.json', import.meta.url), 'utf8'))
    .paths['/{ip}'].get.responses['429'].content['application/json'].examples.quotaSpent.value.error;

// What staging answers a free-plan key: a batch of two or more refused with a 402, and a
// single lookup answered, or refused for each address in `spent`.
function freeKeyServer(calls, spent = []) {
    return async (input) => {
        const { pathname: path, search } = new URL(input.url);
        calls.push(`${input.method} ${path}${search}`);
        if (path === '/batch') {
            return new Response('{"error":"POST /batch needs a paid plan"}', {
                status: 402, headers: { 'content-type': 'application/json' },
            });
        }
        const ip = path.slice(1);
        if (spent.includes(ip)) {
            return new Response(JSON.stringify({ error: QUOTA_SPENT }), {
                status: 429, headers: { 'content-type': 'application/json' },
            });
        }
        return new Response(JSON.stringify({ ip: ip, cap_reached: false }), {
            status: 200, headers: { 'content-type': 'application/json' },
        });
    };
}

test("a free-plan key's short list is looked up one address at a time", async () => {
    const calls = [];
    const batch = toolsFor(freeKeyServer(calls)).find((d) => d.tool.name === 'lookup_ips');
    const ips = ['9.9.9.1', '9.9.9.2', '10.0.0.1'];

    const out = await batch.handler({ ips: ips, detail: 'full' });

    assert.equal(out.isError, undefined);
    const { results } = out.structuredContent;
    assert.deepEqual(Object.keys(results), ips);
    for (const ip of ['9.9.9.1', '9.9.9.2']) {
        assert.equal(results[ip].ip, ip);
        assert.equal(results[ip].cap_reached, false, `${ip} is the single lookup's answer`);
    }
    assert.equal(results['10.0.0.1'].is_bogon, true);
    assert.deepEqual(calls, ['POST /batch', 'GET /9.9.9.1', 'GET /9.9.9.2']);
});

test("a free-plan key's long list keeps the refusal, and says what to pass instead", async () => {
    const calls = [];
    const batch = toolsFor(freeKeyServer(calls)).find((d) => d.tool.name === 'lookup_ips');
    const ips = Array.from({ length: 11 }, (_, i) => `9.9.9.${i + 1}`);

    const out = await batch.handler({ ips: ips, detail: 'full' });

    const { results } = out.structuredContent;
    for (const ip of ips) {
        assert.equal(results[ip].error.kind, 'bad_request', ip);
        assert.match(results[ip].error.message, /POST \/batch needs a paid plan/, ip);
        assert.match(results[ip].error.message, /at most 10 addresses/, ip);
    }
    assert.deepEqual(calls, ['POST /batch'], 'no address is looked up on its own');
});

// Past its organization's quota the API refuses a lookup, so the model gets the API's sentence
// and nothing to read as an answer, and is told not to retry.
test('a lookup past the quota is a quota_exceeded error with no answer', async () => {
    const one = toolsFor(freeKeyServer([], ['9.9.9.1'])).find((d) => d.tool.name === 'lookup_ip');
    const out = await one.handler({ ip: '9.9.9.1' });
    assert.equal(out.isError, true);
    assert.equal(out.structuredContent, undefined);
    assert.deepEqual(JSON.parse(out.content[0].text),
        { error: { kind: 'quota_exceeded', message: QUOTA_SPENT, retryable: false } });

    const ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(ajv);
    const batch = toolsFor(freeKeyServer([], ['9.9.9.2'])).find((d) => d.tool.name === 'lookup_ips');
    const validate = ajv.compile(batch.tool.outputSchema);
    const many = await batch.handler({ ips: ['9.9.9.1', '9.9.9.2'], detail: 'full' });
    assert.equal(many.isError, undefined, 'one refused address must not fail the batch');
    const { results } = many.structuredContent;
    assert.equal(results['9.9.9.1'].ip, '9.9.9.1');
    assert.deepEqual(results['9.9.9.2'], { error: { kind: 'quota_exceeded', message: QUOTA_SPENT } });
    assert.ok(validate(many.structuredContent), ajv.errorsText(validate.errors));
});

// A plan's limit is its quota, which names no period and may change, and what no key answers
// is stated nowhere: a model repeats what a tool's text tells it, the spec's words in its
// output schema included.
test('no tool text names an allowance, a period or a lookup without a key', () => {
    for (const { tool } of toolsFor(serving({}))) {
        // `update_freq` is how often a database is built, `daily` its example: no plan's limit.
        const text = JSON.stringify(tool, (key, value) => (key === 'update_freq' ? undefined : value));
        assert.doesNotMatch(text, /\btrial/i, `${tool.name}: the free plan has no trial`);
        assert.doesNotMatch(text, /allowance|UTC day|\bdaily\b|calendar month|anniversary/i,
            `${tool.name}: a plan's limit is its quota`);
        assert.doesNotMatch(text, /without (?:a|an API) key|no key|keyless/i,
            `${tool.name}: every lookup takes a key`);
    }
});

const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const VERIFIED = { agent: 'Googlebot', kind: 'bot', verdict: 'verified' };

// A served answer that echoes the verdict when, and only when, the request sent an agent.
function agentServer(sent) {
    return async (input) => {
        const url = new URL(input.url);
        if (url.pathname === '/batch') {
            const { ips, user_agents: agents } = JSON.parse(await input.text());
            sent.push(agents);
            const results = Object.fromEntries(ips.map((ip) => [ip, {
                ip: ip, is_vpn: false, ...(agents?.[ip] === undefined ? {} : { user_agent: VERIFIED }),
            }]));
            return new Response(JSON.stringify({ results: results, errors: {} }), {
                status: 200, headers: { 'content-type': 'application/json' },
            });
        }
        const agent = url.searchParams.get('user_agent');
        sent.push(agent);
        const body = {
            ip: url.pathname.slice(1), is_vpn: false, ...(agent === null ? {} : { user_agent: VERIFIED }),
        };
        return new Response(JSON.stringify(body), {
            status: 200, headers: { 'content-type': 'application/json' },
        });
    };
}

test("lookup_ip sends a visitor's agent, and passes on the verdict it brings back", async () => {
    const ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(ajv);
    const sent = [];
    const lookup = toolsFor(agentServer(sent)).find((d) => d.tool.name === 'lookup_ip');
    const validate = ajv.compile(lookup.tool.outputSchema);

    const out = await lookup.handler({ ip: '66.249.66.1', user_agent: GOOGLEBOT });
    const plain = await lookup.handler({ ip: '66.249.66.2' });
    const empty = await lookup.handler({ ip: '66.249.66.3', user_agent: '' });

    assert.deepEqual(sent, [GOOGLEBOT, null, null], 'the agent is sent as given, and none when omitted or blank');
    assert.deepEqual(out.structuredContent.result.user_agent, VERIFIED);
    assert.ok(validate(out.structuredContent), ajv.errorsText(validate.errors));
    assert.ok(out.structuredContent.coverage.included.includes('user_agent'),
        'a sent agent that came back was checked');
    assert.ok(!out.structuredContent.coverage.not_included.includes('user_agent'));
    for (const omitted of [plain, empty]) {
        const { coverage } = omitted.structuredContent;
        assert.ok(![...coverage.included, ...coverage.not_included].includes('user_agent'),
            'no agent was sent, so its absence is neither covered nor a plan gap');
        assert.equal('user_agent' in omitted.structuredContent.result, false);
    }
});

test('a sent user_agent that the plan omits is named in coverage.not_included', async () => {
    const lookup = toolsFor(serving({ ip: '66.249.66.1', is_vpn: false })).find((d) => d.tool.name === 'lookup_ip');
    const out = await lookup.handler({ ip: '66.249.66.1', user_agent: GOOGLEBOT });
    assert.ok(out.structuredContent.coverage.not_included.includes('user_agent'));
    assert.ok(!out.structuredContent.coverage.included.includes('user_agent'));

    const bogon = await lookup.handler({ ip: '10.0.0.1', user_agent: GOOGLEBOT });
    assert.deepEqual(bogon.structuredContent.coverage.not_included, []);
    assert.ok(!bogon.structuredContent.coverage.included.includes('user_agent'));
    assert.match(bogon.structuredContent.coverage.note, /non-routable/);
});

test("lookup_ips sends each address's agent with the batch", async () => {
    const sent = [];
    const batch = toolsFor(agentServer(sent)).find((d) => d.tool.name === 'lookup_ips');

    const out = await batch.handler({
        ips: ['66.249.66.1', '9.9.9.9'], user_agents: { '66.249.66.1': GOOGLEBOT },
        detail: 'full',
    });

    assert.deepEqual(sent, [{ '66.249.66.1': GOOGLEBOT }]);
    const { results, coverage } = out.structuredContent;
    assert.deepEqual(results['66.249.66.1'].user_agent, VERIFIED);
    assert.equal('user_agent' in results['9.9.9.9'], false);
    assert.ok(coverage.included.includes('user_agent'));
    assert.ok(!coverage.not_included.includes('user_agent'));
    assert.doesNotMatch(coverage.note, /do not all carry the same fields/,
        'only the address that sent an agent is expected to carry one');
});

test('lookup_ips names user_agent in coverage.not_included when the plan omits it', async () => {
    const noAgentBatch = async (input) => {
        const { ips } = JSON.parse(await input.text());
        const results = Object.fromEntries(ips.map((ip) => [ip, { ip: ip, is_vpn: false }]));
        return new Response(JSON.stringify({ results: results, errors: {} }), {
            status: 200, headers: { 'content-type': 'application/json' },
        });
    };
    const batch = toolsFor(noAgentBatch).find((d) => d.tool.name === 'lookup_ips');
    const out = await batch.handler({
        ips: ['66.249.66.1', '9.9.9.9'], user_agents: { '66.249.66.1': GOOGLEBOT },
    });
    assert.ok(out.structuredContent.coverage.not_included.includes('user_agent'));
    assert.ok(!out.structuredContent.coverage.included.includes('user_agent'));
    assert.doesNotMatch(out.structuredContent.coverage.note, /do not all carry the same fields/);

    // Blank agents or agents only on bogons are never sent to the API.
    const blank = await batch.handler({
        ips: ['10.0.0.1', '66.249.66.1'], user_agents: { '10.0.0.1': GOOGLEBOT, '66.249.66.1': '' },
    });
    assert.ok(![...blank.structuredContent.coverage.included, ...blank.structuredContent.coverage.not_included]
        .includes('user_agent'));

    // Two served addresses that both sent an agent, only one of which got a verdict, is a mixed batch.
    const mixedBatch = async () => new Response(JSON.stringify({
        results: {
            '66.249.66.1': { ip: '66.249.66.1', is_vpn: false, user_agent: VERIFIED },
            '9.9.9.9': { ip: '9.9.9.9', is_vpn: false },
        },
        errors: {},
    }), { status: 200, headers: { 'content-type': 'application/json' } });
    const mixed = await toolsFor(mixedBatch).find((d) => d.tool.name === 'lookup_ips').handler({
        ips: ['66.249.66.1', '9.9.9.9'],
        user_agents: { '66.249.66.1': GOOGLEBOT, '9.9.9.9': GOOGLEBOT },
    });
    assert.ok(mixed.structuredContent.coverage.not_included.includes('user_agent'));
    assert.ok(!mixed.structuredContent.coverage.included.includes('user_agent'));
    assert.match(mixed.structuredContent.coverage.note, /^The answers in this batch do not all carry the same fields/);
});

test("a free-plan key's single lookups carry each address's agent", async () => {
    const calls = [];
    const batch = toolsFor(freeKeyServer(calls)).find((d) => d.tool.name === 'lookup_ips');

    await batch.handler({ ips: ['9.9.9.1', '9.9.9.2'], user_agents: { '9.9.9.1': 'curl/8.14.1' } });

    assert.deepEqual(calls, ['POST /batch', 'GET /9.9.9.1?user_agent=curl%2F8.14.1', 'GET /9.9.9.2']);
});

test('an agent for an address not in ips is refused by name, before any request', async () => {
    const calls = [];
    const batch = toolsFor(freeKeyServer(calls)).find((d) => d.tool.name === 'lookup_ips');

    const out = await batch.handler({ ips: ['9.9.9.1'], user_agents: { '9.9.9.1 ': 'curl/8.14.1' } });

    assert.equal(out.isError, true);
    const error = JSON.parse(out.content[0].text).error;
    assert.equal(error.kind, 'invalid_argument');
    assert.match(error.message, /"9\.9\.9\.1 " is not in ips/);
    assert.deepEqual(calls, []);
});

// A batch answer holds results AND the package's own entry errors side by side,
// so the map's value schema has to admit both shapes.
test('a batch with a failed address validates against the published outputSchema', async () => {
    const ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(ajv);
    const batchServer = async () => {
        const body = {
            results: { '9.9.9.9': { ip: '9.9.9.9', is_vpn: false } },
            errors: { 'nope': { status: 400, error: 'not a valid IP address' } },
        };
        return new Response(JSON.stringify(body), {
            status: 200, headers: { 'content-type': 'application/json' },
        });
    };
    const batch = toolsFor(batchServer).find((d) => d.tool.name === 'lookup_ips');
    const validate = ajv.compile(batch.tool.outputSchema);

    const out = await batch.handler({ ips: ['9.9.9.9', 'nope'], detail: 'full' });

    assert.equal(out.isError, undefined, 'one failed address must not fail the batch');
    const { results, coverage } = out.structuredContent;
    // A cut answer can lose the failed entries, so the note says ahead of them that there are some.
    assert.match(coverage.note, /^No answer for 1 of the 2 addresses in this batch/);
    assert.equal(results['9.9.9.9'].is_vpn, false, 'the served address carries its result');
    assert.equal(results['nope'].error.kind, 'bad_request', 'the failed address carries its error');
    assert.ok(validate(out.structuredContent), ajv.errorsText(validate.errors));
});

// An address is the caller's own string, and `__proto__` assigned to a plain object
// sets its prototype rather than a key, which dropped that entry from the answer.
test('lookup_ips answers every address it was given, __proto__ included', async () => {
    const batchServer = async () => new Response(
        '{"results":{"9.9.9.9":{"ip":"9.9.9.9","is_vpn":false}},'
            + '"errors":{"__proto__":{"status":400,"error":"not a valid IP address"}}}',
        { status: 200, headers: { 'content-type': 'application/json' } });
    const batch = toolsFor(batchServer).find((d) => d.tool.name === 'lookup_ips');

    const out = await batch.handler({ ips: ['9.9.9.9', '__proto__'], detail: 'full' });

    const { results } = out.structuredContent;
    assert.deepEqual(Object.keys(results), ['9.9.9.9', '__proto__']);
    assert.equal(Object.getPrototypeOf(results), Object.prototype, 'no address becomes a prototype');
    // Its kind is the client SDK's classification, so only its presence is this package's.
    assert.equal(typeof JSON.parse(out.content[0].text).results['__proto__'].error.kind, 'string',
        'the text block carries the entry too');
});

// Every nullable field null at once, so the schema has to admit each of them.
const NULL_CATALOG = {
    databases: [{
        base: 'cdn_ip', name: 'CDN IP', summary: 'CDN ranges', license_type: null,
        starts: null, expires: null, renews_at: null, notice_due_at: null,
        in_term: false, standing: 'unlicensed', open: false,
        versions: [{ id: 'cdn_ip_v1', version: 1, formats: [{ format: 'mmdb', bytes: null }] }],
    }],
};

test('a catalog with every nullable field null validates', async () => {
    const ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(ajv);
    const def = toolsFor(serving(NULL_CATALOG)).find((d) => d.tool.name === 'list_databases');
    const validate = ajv.compile(def.tool.outputSchema);
    const out = await def.handler({});
    assert.equal(out.isError, undefined);
    assert.ok(validate(out.structuredContent), ajv.errorsText(validate.errors));
});

// The same for a download attempt. `sample` and `open` are required as well, and not nullable.
const NULL_DOWNLOADS = {
    downloads: [{
        dataset_id: 'cdn_ip_v1', format: 'csvgz', outcome: 'unknown', sample: false, open: false, bytes: null,
        http_status: null, apikey_id: null, client_ip: null, user_agent: null,
        created: '2026-09-12T10:00:00.000Z',
    }],
};

test('a download history with every nullable field null validates', async () => {
    const ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(ajv);
    const def = toolsFor(serving(NULL_DOWNLOADS)).find((d) => d.tool.name === 'list_downloads');
    const validate = ajv.compile(def.tool.outputSchema);
    const out = await def.handler({});
    assert.equal(out.isError, undefined);
    assert.ok(validate(out.structuredContent), ajv.errorsText(validate.errors));
});

test('database_metadata validates columns with and without possible values', async () => {
    const ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(ajv);
    const def = toolsFor(serving(data.databaseMetadata)).find((d) => d.tool.name === 'database_metadata');
    const validate = ajv.compile(def.tool.outputSchema);
    const out = await def.handler({ dataset_id: data.databaseMetadata.id });
    assert.equal(out.isError, undefined);
    assert.deepEqual(out.structuredContent, data.databaseMetadata);
    assert.ok(validate(out.structuredContent), ajv.errorsText(validate.errors));
    const cols = out.structuredContent.schema.csvgz;
    assert.equal('values' in cols[0], false);
    assert.ok(Array.isArray(cols[1].values) && cols[1].values.length >= 2);
    assert.ok(def.tool.outputSchema.properties.schema.additionalProperties.items.properties.values !== undefined);
});

// JSON Schema has no `nullable`; OpenAPI 3.0 does. A validator that follows JSON
// Schema ignores the keyword and rejects the nulls above, as the Python MCP SDK
// does. Ajv honors it as an OpenAPI extension, so the test above passes with or
// without it and cannot be the check.
test('no published schema leans on OpenAPI\'s nullable', () => {
    for (const { tool } of toolsFor(serving({}))) {
        assert.deepEqual(keywordPaths(tool.inputSchema, 'nullable'), [], `${tool.name}: inputSchema`);
        assert.deepEqual(keywordPaths(tool.outputSchema, 'nullable'), [], `${tool.name}: outputSchema`);
    }
});

// Every output schema comes from the spec, never a free-form object this package
// makes up (decided 2026-09-17). The one left is the spec's own: a sample row's
// columns are whatever that database's are.
const SPEC_FREE_FORM = {
    database_metadata: ['/properties/sample/additionalProperties/items'],
};

test('no output schema is free-form unless the spec declares it', () => {
    for (const { tool } of toolsFor(serving({}))) {
        assert.deepEqual(freeFormPaths(tool.outputSchema), SPEC_FREE_FORM[tool.name] ?? [],
            `${tool.name}: outputSchema`);
    }
});

// The API may add a value to a list in an answer, and every SDK hands one back as
// served, so a tool's schema keeps an `enum` only where the spec says its values are
// all there will be. Every other list must still reach a model, as prose naming each value.
const CLOSED_LIST = /are all there will be/;
const GENERATED_FROM = {
    LookupResponse: LOOKUP_RESULT_SCHEMA,
    Database: DATABASE_SCHEMA,
    DatabaseMetadata: DATABASE_METADATA_SCHEMA,
    DbChecksums: DB_CHECKSUMS_SCHEMA,
    Download: DOWNLOAD_SCHEMA,
    Entitlement: ENTITLEMENT_SCHEMA,
};

test("an answer's list stays closed only where the spec says it never grows", () => {
    const spec = JSON.parse(readFileSync(new URL('../spec/openapi.json', import.meta.url), 'utf8'));
    const declaredLists = Object.entries(GENERATED_FROM)
        .flatMap(([name, generated]) => specEnums(spec, spec.components.schemas[name], generated, name));
    assert.deepEqual(declaredLists.filter((l) => l.generated === undefined).map((l) => l.path),
        ['LookupResponse.dcproxy.match'], 'a member is left out only where no answer has it');
    const lists = declaredLists.filter((l) => l.generated !== undefined);
    assert.ok(lists.some((l) => !CLOSED_LIST.test(l.spec.description ?? '')),
        'the spec declares no list the API may add to, so this test checks nothing');
    assert.deepEqual(lists.filter((l) => l.generated.enum !== undefined).map((l) => l.path),
        ['Entitlement.plan.tier'], 'a plan\'s tier is the one closed list');

    for (const { path, spec: declared, generated } of lists) {
        if (CLOSED_LIST.test(declared.description ?? '')) {
            assert.deepEqual(generated.enum, declared.enum, `${path}: the spec closes this list`);
            continue;
        }
        assert.equal(generated.enum, undefined, `${path}: the API may add a value`);
        assert.match(generated.description, /the API may add more\.$/, path);
        for (const value of declared.enum.filter((v) => v !== null)) {
            assert.ok(generated.description.includes(`\`${value}\``), `${path}: never names \`${value}\``);
        }
    }
});

// Both spellings exist and only one is accepted, so the description is the only
// thing standing between a model that has just read `base` and a refusal that
// looks like a missing database. Shared constant, so the two cannot drift apart -
// they did, and `database_checksum` carried a truncated copy.
test('every ID-taking tool names both spellings', () => {
    const byName = new Map(toolsFor(serving({})).map((d) => [d.tool.name, d]));
    for (const n of ['database_metadata', 'database_checksum']) {
        const described = byName.get(n).tool.inputSchema.properties.dataset_id.description;
        assert.match(described, /versions\[\]\.id/, `${n}: does not name the versioned ID`);
        assert.match(described, /base ID/, `${n}: does not warn about the base ID`);
    }
});

// Prose writes ID and IDs in every description a tool serves, its output schema's
// included, which the generator copies from the spec. A code span is an identifier
// and keeps its spelling (`versions[].id`).
test('every description a tool serves writes ID, never id or ids', () => {
    for (const { tool } of toolsFor(serving({}))) {
        const bare = descriptions(tool)
            .filter((text) => /\b(?:id|ids|Id|Ids)\b/.test(text.replace(/`[^`]*`/g, '')));
        assert.deepEqual(bare, [], `${tool.name}: a bare id`);
    }
});

// The unwrap DEPTH is the documented way these bindings break: the nodejs SDK
// shipped 1.0.x reading a top-level `sha256` off a body that nests it. Each body
// is a whole answer in the spec's formats, because the SDK retries as a
// server_error one missing a member (5.5.2) or with a date it cannot read (5.10.2).
test('each database tool answers at the documented depth', async () => {
    const sums = { md5: 'm', sha1: 's1', sha256: 's256', sha512: 's512' };

    const listed = await toolsFor(serving(NULL_CATALOG))
        .find((d) => d.tool.name === 'list_databases').handler({ detail: 'full' });
    assert.deepEqual(listed.structuredContent, NULL_CATALOG,
        'the listing is returned as served, under `databases`');

    const meta = { id: 'cdn_ip_v1', updated: '2026-09-12', entries: 5, schema: {} };
    const described = await toolsFor(serving(meta))
        .find((d) => d.tool.name === 'database_metadata').handler({ dataset_id: 'cdn_ip_v1' });
    assert.equal(described.structuredContent.id, 'cdn_ip_v1', 'metadata is NOT wrapped');

    const digested = await toolsFor(serving({ id: 'cdn_ip_v1', format: 'csvgz', checksums: sums }))
        .find((d) => d.tool.name === 'database_checksum')
        .handler({ dataset_id: 'cdn_ip_v1', format: 'csvgz' });
    assert.equal(digested.structuredContent.sha256, undefined, 'digests must stay nested');
    assert.deepEqual(digested.structuredContent.checksums, sums);

    const history = {
        downloads: [{
            dataset_id: 'cdn_ip_v1', format: 'csvgz', outcome: 'denied', sample: false, open: false,
            http_status: 403,
            created: '2026-09-12T10:00:00.000Z',
        }],
    };
    const attempts = await toolsFor(serving(history))
        .find((d) => d.tool.name === 'list_downloads').handler({});
    assert.deepEqual(attempts.structuredContent, history,
        'a refusal is carried through, not filtered out');
});

// The bound a client is SHOWN and the bound it MEETS come from one declaration,
// so they cannot drift. Two lookalike zod objects is how they used to.
test('the downloads window is published and enforced', async () => {
    const def = toolsFor(serving({ downloads: [] })).find((d) => d.tool.name === 'list_downloads');
    const { minimum, maximum } = def.tool.inputSchema.properties.limit;
    assert.equal(maximum, DOWNLOADS_LIMIT);

    for (const outside of [maximum + 1, minimum - 1]) {
        const out = await def.handler({ limit: outside });
        assert.equal(out.isError, true, `${outside} must be refused, not silently clamped`);
        assert.equal(out.structuredContent, undefined, 'an error must not be validated as a success');
    }
});

test('the tool list is deterministic, so clients can cache it', () => {
    const a = toolsFor(serving({})).map((d) => d.tool.name);
    const b = toolsFor(serving({})).map((d) => d.tool.name);
    assert.deepEqual(a, b);
});

const ENTITLEMENT_BODY = {
    org_id: '85bb51e4-2eb6-4a31-8e4d-02ba8b98fe61',
    apikey: { id: '0ab424cc-7619-4dad-b027-afacdc2cedb0', expires: null, allowed_cidrs: [] },
    plan: { key: 'max', name: 'Max', tier: 'max' },
    usage: {
        requests: 580,
        quota: 5000000,
        hard_limit: null,
        window_start: '2026-09-04T07:00:00Z',
        window_end: '2026-10-04T07:00:00Z',
    },
};

test('my_entitlement reports the plan and the usage', async () => {
    const def = toolsFor(serving(ENTITLEMENT_BODY)).find((d) => d.tool.name === 'my_entitlement');

    const result = await def.handler({});

    assert.equal(result.structuredContent.entitlement.plan.key, 'max');
    assert.equal(result.structuredContent.entitlement.plan.name, 'Max');
    assert.equal(result.structuredContent.entitlement.plan.tier, 'max');
    assert.equal(result.structuredContent.entitlement.usage.requests, 580);
    // Null means NEVER stop, which is not the same as a limit of zero, and the
    // description says so because a model would otherwise read it as a stop.
    assert.equal(result.structuredContent.entitlement.usage.hard_limit, null);
});

test('my_entitlement validates against the published outputSchema', async () => {
    const ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(ajv);
    const def = toolsFor(serving(ENTITLEMENT_BODY)).find((d) => d.tool.name === 'my_entitlement');
    const validate = ajv.compile(def.tool.outputSchema);
    const out = await def.handler({});
    assert.equal(out.isError, undefined);
    assert.ok(validate(out.structuredContent), ajv.errorsText(validate.errors));
});

// The number it reports moves with every other call, which is the whole point
// of asking - a model told otherwise could cache it across a long session.
test('my_entitlement is not advertised as idempotent', () => {
    const def = toolsFor(serving(ENTITLEMENT_BODY)).find((d) => d.tool.name === 'my_entitlement');
    assert.equal(def.tool.annotations.idempotentHint, false);
});

// Over a hosted transport the observed address belongs to whatever proxied the
// call, so a my_ip tool would answer confidently and wrongly.
test('there is no my_ip tool', () => {
    const names = toolsFor(serving({})).map((d) => d.tool.name);
    assert.ok(!names.includes('my_ip'), 'my_ip cannot mean what a model would read it to mean');
});

// A rejected argument is the one failure a model can fix unaided, so it must not
// arrive as `internal` - which says the server broke and invites an identical
// retry. Every one of these used to.
test('a rejected argument is the model\'s to fix, not an internal failure', async () => {
    const defs = toolsFor(serving({}));
    const byName = new Map(defs.map((d) => [d.tool.name, d]));
    const cases = [
        ['lookup_ip', { ip: 12345 }, 'ip'],
        ['lookup_ips', { ips: [] }, 'ips'],
        ['database_checksum', { dataset_id: 'cdn_ip_v1', format: 'zip' }, 'format'],
        ['list_downloads', { limit: DOWNLOADS_LIMIT + 1 }, 'limit'],
        ['list_downloads', { limit: 0 }, 'limit'],
    ];
    for (const [name, args, field] of cases) {
        const res = await byName.get(name).handler(args);
        assert.equal(res.isError, true, name);
        const { error } = JSON.parse(res.content[0].text);
        assert.equal(error.kind, 'invalid_argument', `${name} must not be 'internal'`);
        assert.equal(error.retryable, false, `${name} is not worth retrying unchanged`);
        // zod's formatter names the field; the raw `issues` array is JSON the
        // model would have to decode before it could act on it.
        assert.match(error.message, new RegExp(field), `${name} must name the field`);
        assert.doesNotMatch(error.message, /"code":/, `${name} must not be a raw issue array`);
    }
});

// The client SDK refuses such text too, under its own option's name (`userAgent`, `id`), which no tool takes.
test('text that is not well-formed is refused under the tool\'s own argument', async () => {
    let calls = 0;
    const defs = toolsFor(async () => {
        calls += 1;
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const byName = new Map(defs.map((d) => [d.tool.name, d]));
    const cases = [
        ['lookup_ip', { ip: '9.9.9.1', user_agent: '\ud800' }, /at user_agent$/m],
        ['lookup_ips', { ips: ['9.9.9.1'], user_agents: { '9.9.9.1': '\ud800' } }, /at user_agents\["9\.9\.9\.1"\]$/m],
        ['database_metadata', { dataset_id: '\ud800' }, /at dataset_id$/m],
        ['database_checksum', { dataset_id: '\ud800', format: 'csvgz' }, /at dataset_id$/m],
    ];
    for (const [name, args, where] of cases) {
        const { error } = JSON.parse((await byName.get(name).handler(args)).content[0].text);
        assert.equal(error.kind, 'invalid_argument', name);
        assert.match(error.message, /well-formed Unicode/, name);
        assert.match(error.message, where, name);
    }
    assert.equal(calls, 0, 'refused before any request');
});

// Every tool publishes `additionalProperties: false` and holds to it: an argument
// it does not take is refused by name, before any request. A lenient tool dropped
// a misspelled optional one and answered as if it had never been passed, so
// `{max: 10}` came back as the default 50 rows. The lookups take a routable
// address, which a lenient tool would have sent.
const STRAY_ARGUMENTS = [
    ['lookup_ip', { ip: '9.9.9.9', fields: 'vpn' }, 'fields'],
    ['lookup_ips', { ips: ['9.9.9.9'], fields: 'vpn' }, 'fields'],
    ['my_entitlement', { dataset_id: 'nope' }, 'dataset_id'],
    ['list_databases', { dataset_id: 'nope' }, 'dataset_id'],
    ['database_metadata', { dataset_id: 'cdn_ip_v1', format: 'csvgz' }, 'format'],
    ['database_checksum', { dataset_id: 'cdn_ip_v1', format: 'csvgz', algorithm: 'sha256' }, 'algorithm'],
    ['list_downloads', { max: 10 }, 'max'],
];

test('every tool is held to refusing an argument it does not take', () => {
    assert.deepEqual(STRAY_ARGUMENTS.map(([name]) => name), toolsFor(serving({})).map((d) => d.tool.name));
});

for (const [name, args, extra] of STRAY_ARGUMENTS) {
    test(`${name} refuses an argument it does not take, before the API is asked`, async () => {
        let calls = 0;
        const def = toolsFor(async () => {
            calls += 1;
            return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
        }).find((d) => d.tool.name === name);
        assert.equal(def.tool.inputSchema.additionalProperties, false, 'the published schema says so');

        const out = await def.handler(args);
        assert.equal(out.isError, true);
        const { error } = JSON.parse(out.content[0].text);
        assert.equal(error.kind, 'invalid_argument');
        assert.equal(error.retryable, false);
        assert.match(error.message, new RegExp(`Unrecognized key: "${extra}"`));
        assert.equal(calls, 0, 'a refused call must not reach the API');
    });
}

// A tool name the model guessed, such as one a release renamed, is its mistake
// too: a protocol error, since no tool exists to answer it, but never -32603.
test('an unknown tool is invalid params, not an internal error', async () => {
    const server = new Server({ name: 'test', version: '0' }, { capabilities: { tools: {} } });
    registerTools(server, toolsFor(serving({})));
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(clientSide);
    try {
        await assert.rejects(client.callTool({ name: 'my_account', arguments: {} }),
            { code: ProtocolErrorCode.InvalidParams, message: /Unknown tool: my_account/ });
    } finally {
        await client.close();
    }
});

// The installed entry point serves both protocol eras: a 2025-11-25 client opens
// with `initialize`, a 2026-07-28 one with `server/discover` and no handshake.
for (const [era, versionNegotiation] of [
    ['2025-11-25', undefined],
    ['2026-07-28', { mode: { pin: '2026-07-28' } }],
]) {
    test(`the stdio server lists the manifest to a ${era} client`, async () => {
        const client = new Client({ name: 'test', version: '0' }, { versionNegotiation: versionNegotiation });
        await client.connect(new StdioClientTransport({
            command: process.execPath,
            args: [fileURLToPath(new URL('../dist/stdio.js', import.meta.url))],
            env: { PATH: process.env.PATH ?? '' },
        }));
        try {
            assert.equal(client.getNegotiatedProtocolVersion(), era);
            const { tools } = await client.listTools();
            assert.deepEqual(tools.map((t) => t.name), toolsFor(serving({})).map((d) => d.tool.name));
        } finally {
            await client.close();
        }
    });
}

test('a blank variable counts as unset, and every value is trimmed', () => {
    assert.deepEqual(clientOptions({}), {});
    assert.deepEqual(clientOptions({ VPNDETECTION_API_KEY: '', VPNDETECTION_BASE_URL: '' }), {});
    assert.deepEqual(clientOptions({ VPNDETECTION_API_KEY: ' \t', VPNDETECTION_BASE_URL: '  ' }), {});
    assert.deepEqual(
        clientOptions({ VPNDETECTION_API_KEY: ' key-1\n', VPNDETECTION_BASE_URL: ' https://api.test/ ' }),
        { apiKey: 'key-1', baseUrl: 'https://api.test/' });
});

// The client SDK this package requires refuses one. An older one sent the API key to the host it names.
test('a base URL whose password names another host is refused, and its text not repeated', () => {
    for (const url of data.baseUrlLogin.refused) {
        const options = clientOptions({ VPNDETECTION_API_KEY: 'k', VPNDETECTION_BASE_URL: url });
        assert.throws(() => new VPNDetection(options),
            (err) => err.kind === 'bad_request' && !err.message.includes('alice'), url);
    }
});

// What reaches the API from the installed entry point, given a padded base URL
// and a padded or blank key: a blank one sends no Authorization header at all.
// Every request names this server ahead of the client SDK, as the SDK leaves a
// program that wraps it to do, so the API can count which releases of each are in use.
test('the stdio server trims its environment and names itself before the API sees it', async () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const sdk = JSON.parse(readFileSync(new URL('../node_modules/vpndetection/package.json', import.meta.url),
        'utf8'));
    const seen = [];
    const agents = [];
    const api = createServer((req, res) => {
        seen.push(req.headers.authorization);
        agents.push(req.headers['user-agent']);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(NULL_CATALOG));
    });
    await new Promise((resolve) => {
        api.listen(0, '127.0.0.1', resolve);
    });
    try {
        for (const [key, authorization] of [[' key-1 ', 'Bearer key-1'], ['   ', undefined]]) {
            const client = new Client({ name: 'test', version: '0' });
            await client.connect(new StdioClientTransport({
                command: process.execPath,
                args: [fileURLToPath(new URL('../dist/stdio.js', import.meta.url))],
                env: {
                    PATH: process.env.PATH ?? '',
                    VPNDETECTION_BASE_URL: ` http://127.0.0.1:${api.address().port} `,
                    VPNDETECTION_API_KEY: key,
                },
            }));
            try {
                const out = await client.callTool({ name: 'list_databases', arguments: {} });
                assert.notEqual(out.isError, true, out.content?.[0]?.text);
                assert.deepEqual(seen.splice(0), [authorization], JSON.stringify(key));
                assert.deepEqual(agents.splice(0),
                    [`vpndetection-mcp/${pkg.version} vpndetection-nodejs/${sdk.version}`]);
            } finally {
                await client.close();
            }
        }
    } finally {
        api.closeAllConnections();
        api.close();
    }
});

// zod rejects an array argument one issue per bad element. Spelled out in full, a
// megabyte of numbers passed as `ips` came back as ~37 MB of error text.
test('a rejection lists its first ten issues and counts the rest', async () => {
    const lookupIps = toolsFor(serving({})).find((d) => d.tool.name === 'lookup_ips');
    const cases = [
        [1, undefined],
        [10, undefined],
        [11, '... and 1 more issue'],
        [50000, '... and 49990 more issues'],
    ];
    for (const [bad, tail] of cases) {
        const res = await lookupIps.handler({ ips: Array.from({ length: bad }, (_, i) => i) });
        assert.equal(res.isError, true, `${bad} bad`);
        const { error } = JSON.parse(res.content[0].text);
        assert.equal(error.kind, 'invalid_argument', `${bad} bad`);

        const at = [...error.message.matchAll(/→ at ips\[(\d+)\]/g)].map((m) => Number(m[1]));
        const firstTen = Array.from({ length: Math.min(bad, 10) }, (_, i) => i);
        assert.deepEqual(at, firstTen, `${bad} bad: the first ten are listed, in order`);
        if (tail === undefined) {
            assert.doesNotMatch(error.message, /more issue/, `${bad} bad: nothing is left to count`);
        } else {
            assert.equal(error.message.split('\n').at(-1), tail, `${bad} bad: the rest are counted`);
        }
        assert.ok(res.content[0].text.length < 2000, `${bad} bad: ${res.content[0].text.length} chars`);
    }
});

// Every bound the spec states is READ off it, not restated here: a second copy is
// free to keep advertising the old number. The default is the one a model reads as
// prose, so it is asserted against the published description.
test('the downloads bounds and default come from the spec', () => {
    const spec = JSON.parse(readFileSync(new URL('../spec/openapi.json', import.meta.url), 'utf8'));
    const { schema } = spec.paths['/api/v1/database/downloads'].get.parameters
        .find((p) => p.name === 'limit' && p.in === 'query');

    const published = toolsFor(serving({ downloads: [] }))
        .find((d) => d.tool.name === 'list_downloads').tool.inputSchema.properties.limit;
    assert.equal(published.maximum, schema.maximum);
    assert.equal(published.minimum, schema.minimum);
    assert.match(published.description, new RegExp(`defaults to ${schema.default}\\.`));
});

// The list_databases description explains each standing in prose a model reads,
// which no generator can write. So the prose is pinned to the spec's enum: a
// standing the API adds reddens this at the re-pin that brings it, rather than
// reaching models with no word of what it means.
test('the list_databases description names every standing the spec declares', () => {
    const spec = JSON.parse(readFileSync(new URL('../spec/openapi.json', import.meta.url), 'utf8'));
    const standings = spec.components.schemas.Standing.enum;
    assert.ok(standings.length > 0, 'the spec declares no standing');

    const described = toolsFor(serving({ databases: [] }))
        .find((d) => d.tool.name === 'list_databases').tool.description;
    for (const standing of standings) {
        assert.ok(described.includes(`\`${standing}\``), `the description never names \`${standing}\``);
    }
});

// lookup_ip's description and the README's opening sentence name every family a
// lookup flags, in prose no generator writes. Each flag the spec declares needs its
// words here, so the re-pin that adds one reddens this until both texts name it.
const FLAG_WORDS = {
    is_vpn: 'a VPN',
    is_resproxy: 'residential',
    is_dcproxy: 'datacenter',
    is_ispproxy: 'an ISP proxy',
    is_mobproxy: 'mobile',
    is_pubproxy: 'public proxy',
    is_tor: 'a Tor node',
    is_relay: 'a privacy relay or web gateway',
    is_hosting: 'a hosting provider',
    is_cdn: 'a CDN',
    is_bot: 'a crawler or other bot',
    is_anycast: 'anycast',
    is_carrier: 'a mobile carrier',
    is_satellite: 'satellite operator',
    is_ssh: 'an SSH',
    is_smtp: 'mail',
    is_web: 'web or DNS server',
    is_dns_resolver: 'DNS server',
    is_bittorrent: 'a BitTorrent client',
};

// A flag read off the address alone, from no dataset, so no family: lookup_ip's
// description says how it is answered, and the README's intro lists families only.
const ADDRESS_FLAG_WORDS = {
    is_bogon: 'Private and reserved addresses',
};

test('lookup_ip and the README name every family the spec flags', () => {
    const spec = JSON.parse(readFileSync(new URL('../spec/openapi.json', import.meta.url), 'utf8'));
    const flags = Object.keys(spec.components.schemas.LookupResponse.properties)
        .filter((m) => m.startsWith('is_'));
    assert.deepEqual([...Object.keys(FLAG_WORDS), ...Object.keys(ADDRESS_FLAG_WORDS)].sort(), flags.sort(),
        'a flag with no words, or words with no flag');

    const described = toolsFor(serving({})).find((d) => d.tool.name === 'lookup_ip').tool.description;
    const intro = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
        .split('\n').find((l) => l.startsWith('It gives an AI agent'));
    assert.ok(intro, 'the README has no opening sentence to check');
    for (const [flag, words] of Object.entries(FLAG_WORDS)) {
        assert.ok(described.includes(words), `lookup_ip's description never says "${words}" (${flag})`);
        assert.ok(intro.includes(words), `the README's intro never says "${words}" (${flag})`);
    }
    for (const [flag, words] of Object.entries(ADDRESS_FLAG_WORDS)) {
        assert.ok(described.includes(words), `lookup_ip's description never says "${words}" (${flag})`);
    }
});

// An assistant that cuts a long answer shows the model its start, so a note written after the answers is the first
// thing lost.
test('each lookup writes its coverage ahead of the answer, the note first', async () => {
    const paid = data.lookup.find((c) => c.name === 'max-nothing-found').body;
    const batch = async (input) => {
        const { ips } = JSON.parse(await input.text());
        return new Response(JSON.stringify({
            results: Object.fromEntries(ips.map((ip) => [ip, { ...paid, ip: ip }])), errors: {},
        }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    for (const [name, args, fetchImpl, order] of [
        ['lookup_ip', { ip: paid.ip }, serving(paid), ['coverage', 'result']],
        ['lookup_ip', { ip: '10.0.0.1' }, batch, ['coverage', 'result']],
        ['lookup_ips', { ips: ['9.9.9.9', '9.9.9.10'] }, batch,
            ['coverage', 'checked', 'flagged', 'unanswered', 'counts', 'shared', 'columns', 'rows']],
        ['lookup_ips', { ips: ['10.0.0.1'], detail: 'full' }, batch,
            ['coverage', 'checked', 'flagged', 'unanswered', 'counts', 'results']],
    ]) {
        const out = await toolsFor(fetchImpl).find((d) => d.tool.name === name).handler(args);
        const written = JSON.parse(out.content[0].text);
        assert.deepEqual(Object.keys(written), order, `${name} ${JSON.stringify(args)}`);
        assert.equal(Object.keys(written.coverage)[0], 'note', `${name} ${JSON.stringify(args)}`);
    }
});

// An absent member reads as a negative finding unless the model is told otherwise,
// so every tool that answers with a coverage block says to read its note.
test('every tool that answers with coverage says to read its note', () => {
    const withCoverage = toolsFor(serving({}))
        .filter((d) => d.tool.outputSchema.properties?.coverage !== undefined);
    assert.deepEqual(withCoverage.map((d) => d.tool.name), ['lookup_ip', 'lookup_ips']);
    for (const { tool } of withCoverage) {
        assert.ok(tool.description.includes('Always read `coverage.note`'),
            `${tool.name}: the description never says to read \`coverage.note\``);
    }
});

// Every list the spec declares under `node`, its properties' and items' included, beside
// the schema generated at the same place. A $ref and a single-member allOf are folded in
// as gen-schema.mjs folds them, the member's own keywords winning.
function specEnums(spec, node, generated, path) {
    const declared = specNode(spec, node);
    return [
        ...(Array.isArray(declared.enum) ? [{ path: path, spec: declared, generated: generated }] : []),
        ...Object.entries(declared.properties ?? {})
            .flatMap(([k, v]) => specEnums(spec, v, generated.properties[k], `${path}.${k}`)),
        ...(declared.items === undefined
            ? []
            : specEnums(spec, declared.items, generated.items, `${path}[]`)),
    ];
}

function specNode(spec, node) {
    if (typeof node.$ref === 'string') {
        return specNode(spec, node.$ref.replace(/^#\//, '').split('/').reduce((n, p) => n[p], spec));
    }
    if (Array.isArray(node.allOf) && node.allOf.length === 1) {
        const { allOf, ...own } = node;
        return { ...specNode(spec, allOf[0]), ...own };
    }
    return node;
}

// Where a keyword appears in a schema. A keyword's value is never an object, so
// a PROPERTY that happens to share the name is not mistaken for one.
function keywordPaths(node, keyword, path = '') {
    if (node === null || typeof node !== 'object') {
        return [];
    }
    return Object.entries(node).flatMap(([k, v]) => {
        if (k === keyword && (v === null || typeof v !== 'object')) {
            return [`${path}/${k}`];
        }
        return keywordPaths(v, keyword, `${path}/${k}`);
    });
}

// Every description string anywhere in `node`. A property NAMED `description`
// holds a schema, never a string, so it is walked rather than collected.
function descriptions(node) {
    if (node === null || typeof node !== 'object') {
        return [];
    }
    return Object.entries(node).flatMap(([k, v]) => {
        if (k === 'description' && typeof v === 'string') {
            return [v];
        }
        return descriptions(v);
    });
}

// Where a schema declares an object without saying what is in it: no `properties`,
// and `additionalProperties` absent or `true`.
function freeFormPaths(node, path = '') {
    if (node === null || typeof node !== 'object') {
        return [];
    }
    const types = Array.isArray(node.type) ? node.type : [node.type];
    const freeForm = types.includes('object') && node.properties === undefined
        && (node.additionalProperties === undefined || node.additionalProperties === true);
    return [
        ...(freeForm ? [path === '' ? '/' : path] : []),
        ...Object.entries(node).flatMap(([k, v]) => freeFormPaths(v, `${path}/${k}`)),
    ];
}
