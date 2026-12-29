// Asserts the shared conformance corpus, from the MCP server's side of it.
//
// The other twelve SDKs assert that the corpus decodes into the right client
// values. This one asserts the thing only it can get wrong: that a tier-gated
// answer reaches a model carrying an explicit statement of what was NOT checked,
// so an absent member is never read as a negative finding.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { VPNDetection } from 'vpndetection';

import { batchCoverage, createTools, LOOKUP_GATED_MEMBERS } from '../dist/index.js';

const data = JSON.parse(readFileSync(new URL('../testdata/testdata.json', import.meta.url), 'utf8'));

// Answers every lookup with `body`. A batch arrives as one POST per chunk and
// is answered from the addresses in its body, `body` under each of them.
function serving(body, status = 200) {
    const state = { calls: 0 };
    const fn = async (input, init) => {
        state.calls++;
        const url = typeof input === 'string' ? input : input.url;
        let answer = body;
        if (new URL(url).pathname === '/batch') {
            const text = typeof input === 'string' ? (init?.body ?? '') : await input.text();
            const results = {};
            for (const ip of JSON.parse(text || '{}').ips ?? []) {
                results[ip] = { ...body, ip: ip };
            }
            answer = { results: results, errors: {} };
        }
        return new Response(JSON.stringify(answer), {
            status: status, headers: { 'content-type': 'application/json' },
        });
    };
    return { fetch: fn, state: state };
}

function toolsFor(fetchImpl) {
    const client = new VPNDetection({ apiKey: 'k', cache: false, fetch: fetchImpl });
    const byName = new Map(createTools({ client: client }).map((d) => [d.tool.name, d]));
    return byName;
}

test('every lookup fixture reports exactly the members it did not cover', async () => {
    for (const c of data.lookup) {
        const stub = serving(c.body, c.status);
        const out = await toolsFor(stub.fetch).get('lookup_ip').handler({ ip: c.body.ip });
        // A capped answer is a tool error carrying the same result and coverage in its text.
        const got = c.expect?.raises === undefined ? out.structuredContent : JSON.parse(out.content[0].text);

        const whole = LOOKUP_GATED_MEMBERS.filter((m) => !(m in c.body));
        assert.deepEqual(got.coverage.not_included.filter((m) => !m.includes('.')), whole,
            `${c.name}: not_included`);
        for (const path of got.coverage.not_included.filter((m) => m.includes('.'))) {
            const [outer, inner] = path.split('.');
            assert.ok(outer in c.body && !(inner in c.body[outer]), `${c.name}: ${path} is absent inside ${outer}`);
        }
        assert.deepEqual(got.result, c.body, `${c.name}: result is the served body, verbatim`);

        for (const m of got.coverage.included) {
            assert.ok(m in c.body, `${c.name}: ${m} reported as included but is absent`);
        }
    }
});

// The members the spec requires of every answer, read off the schema lookup_ip serves.
const REQUIRED = toolsFor(serving({}).fetch).get('lookup_ip').tool.outputSchema.properties.result.required;

// An answer of the spec's required members alone, taken from the corpus's bare case.
function requiredOnly() {
    const bare = data.lookup.find((c) => c.name === 'required-only-not-vpn').body;
    return Object.fromEntries(REQUIRED.map((m) => [m, bare[m]]));
}

// No plan's name, a retired one included, in what a model reads.
const PLAN_NAME = /\b(Free|Starter|Scale|Max|Data|Enterprise)\b/;

test('an answer of the required members alone names every gated member as not covered', async () => {
    const bare = requiredOnly();
    const stub = serving(bare);
    const out = await toolsFor(stub.fetch).get('lookup_ip').handler({ ip: bare.ip });

    assert.deepEqual(out.structuredContent.coverage.not_included, [...LOOKUP_GATED_MEMBERS]);
    assert.deepEqual(out.structuredContent.coverage.included, REQUIRED);
    assert.match(out.structuredContent.coverage.note, /not a negative result/);
    // Where the missing fields come from, by link alone: no plan is named outside our own sites.
    assert.match(out.structuredContent.coverage.note,
        /a higher paid plan does \(https:\/\/vpndetection\.io\/pricing\)/);
    assert.doesNotMatch(out.structuredContent.coverage.note, PLAN_NAME);
});

// Every answer carries is_bogon, and a paid one location and asn beside every class,
// spec 2026.11.20's network and service members, company, hostname and abuse, and
// 2026.11.21's is_bot and bot, which the corpus's other max cases predate, so they
// are added here from the cases that carry them.
const { is_bogon: SERVED_IS_BOGON } = data.lookup.find((c) => c.name === 'max-full-shape').body;
const PAID_SATELLITE = data.lookup.find((c) => c.name === 'paid-satellite').body;
const NEWER_PAID_MEMBERS = (() => {
    const before = data.lookup.find((c) => c.name === 'max-full-shape').body;
    return Object.fromEntries(Object.entries(PAID_SATELLITE)
        .filter(([m]) => !(m in before) && m !== 'location' && m !== 'asn'));
})();

test('a max answer that found nothing reports full coverage, not absence', async () => {
    const max = data.lookup.find((c) => c.name === 'max-nothing-found');
    const { location, asn } = PAID_SATELLITE;
    const body = {
        ...max.body, ...NEWER_PAID_MEMBERS, is_bogon: SERVED_IS_BOGON, location: location, asn: asn,
    };
    const stub = serving(body);
    const out = await toolsFor(stub.fetch).get('lookup_ip').handler({ ip: body.ip });

    assert.deepEqual(out.structuredContent.coverage.not_included, []);
    assert.match(out.structuredContent.coverage.note, /real negative result/);
});

// The distinction the whole coverage note exists to carry: an answer serving
// `is_hosting` but not the `hosting` object holds one real answer and one thing
// that was never looked at.
test('a served flag stays apart from a detail object that was not served', async () => {
    const flags = data.lookup.find((c) => c.name === 'flags-without-detail');
    const stub = serving(flags.body);
    const out = await toolsFor(stub.fetch).get('lookup_ip').handler({ ip: flags.body.ip });
    const cov = out.structuredContent.coverage;

    assert.ok(cov.included.includes('is_hosting'));
    assert.ok(cov.included.includes('is_resproxy'));
    assert.ok(cov.not_included.includes('hosting'));
    assert.ok(cov.not_included.includes('vpn'));
});

// The free plan's answer carries the Tor and relay members, location and asn,
// and coverage must name the flags a paid plan adds as not covered, never as
// false.
test("a free plan's answer names the flags a paid plan adds as not covered", async () => {
    const free = data.lookup.find((c) => c.name === 'free-location-asn');
    const stub = serving(free.body);
    const out = await toolsFor(stub.fetch).get('lookup_ip').handler({ ip: free.body.ip });
    const cov = out.structuredContent.coverage;

    assert.ok(cov.included.includes('is_tor'));
    assert.ok(cov.included.includes('location'));
    assert.ok(cov.not_included.includes('is_hosting'));
    assert.ok(cov.not_included.includes('vpn'));
    // Served in part: the country and the AS's name, but not the city or the network's type.
    assert.ok(cov.not_included.includes('location.city'));
    assert.ok(cov.not_included.includes('asn.type'));
    assert.ok(!cov.not_included.includes('location.country'));
    assert.match(cov.note, /a detail of its location, network or VPN is unknown/);
});

// The plans below the largest answer `vpn` without its confidence. Which object is populated
// follows the address, so each answer names what its own objects lack.
function withoutConfidence(body) {
    const { confidence, ...vpn } = body.vpn;
    assert.ok(confidence !== undefined, 'the case has a confidence to leave out');
    return { ...body, vpn: vpn };
}

const EVERY_FIELD = {
    ...PAID_SATELLITE, is_vpn: true,
    vpn: { provider: 'nordvpn', provider_name: 'NordVPN', last_seen: '2026-09-01', confidence: 'high' },
};

async function batchCovered(answers) {
    const fetchImpl = async () => new Response(JSON.stringify({ results: answers, errors: {} }), {
        status: 200, headers: { 'content-type': 'application/json' },
    });
    const out = await toolsFor(fetchImpl).get('lookup_ips').handler({ ips: Object.keys(answers), detail: 'full' });
    return out.structuredContent.coverage;
}

test('a VPN answered without its confidence names it by path, and an empty object names nothing', async () => {
    const cut = withoutConfidence(EVERY_FIELD);
    const lookup = async (body) => {
        const out = await toolsFor(serving(body).fetch).get('lookup_ip').handler({ ip: body.ip });
        return out.structuredContent.coverage;
    };
    const partial = await lookup(cut);
    assert.deepEqual(partial.not_included, ['vpn.confidence']);
    assert.ok(partial.included.includes('vpn'));
    assert.match(partial.note, /not a negative result/);

    const notVpn = await lookup({ ...cut, is_vpn: false, vpn: {} });
    assert.deepEqual(notVpn.not_included, []);
    assert.match(notVpn.note, /real negative result/);
});

// One schema declares the three details, while no datacenter proxy's answer says how it matched.
test('a proxy detail lacks its match by plan for a residential or mobile proxy alone', async () => {
    const detail = {
        provider: 'oxylabs', provider_name: 'Oxylabs', first_seen: '2026-12-23', last_seen: '2026-12-26',
        hits: 4, hits_days_pct: 4, providers_num: 1,
    };
    const matched = { match: 'block', ...detail };
    const notIncluded = async (proxies) => {
        const stub = serving({ ...EVERY_FIELD, ...proxies });
        const out = await toolsFor(stub.fetch).get('lookup_ip').handler({ ip: EVERY_FIELD.ip });
        return out.structuredContent.coverage.not_included;
    };
    assert.deepEqual(await notIncluded({ resproxy: matched, mobproxy: matched, dcproxy: detail }), []);
    assert.deepEqual(await notIncluded({ resproxy: detail, mobproxy: detail, dcproxy: detail }),
        ['resproxy.match', 'mobproxy.match']);
});

test('a batch joins what its answers\' objects lack, whatever each address is', async () => {
    const cut = withoutConfidence(EVERY_FIELD);
    const coverage = await batchCovered({
        '192.0.1.1': { ...cut, is_vpn: false, vpn: {} },
        '192.0.1.2': cut,
    });
    assert.deepEqual(coverage.not_included, ['vpn.confidence']);
    assert.match(coverage.note, /^The fields in not_included were not returned/, 'one plan, so no mixed batch');
});

// A client's cache can hold answers from before its key's plan changed.
test('a batch whose answers differ inside an object, or by it, says so', async () => {
    const cut = withoutConfidence(EVERY_FIELD);
    const inside = await batchCovered({ '192.0.1.1': cut, '192.0.1.2': EVERY_FIELD });
    assert.deepEqual(inside.not_included, ['vpn.confidence']);
    assert.match(inside.note, /^The answers in this batch do not all carry the same fields/);

    const free = data.lookup.find((c) => c.name === 'free-location-asn').body;
    const whole = await batchCovered({ '192.0.1.1': cut, '192.0.1.2': free });
    assert.ok(whole.not_included.includes('vpn') && !whole.not_included.includes('vpn.confidence'),
        'an object the narrowest answer lacks is named whole, not its member too');
    assert.match(whole.note, /^The answers in this batch do not all carry the same fields/);
});

// The spec keeps cap_reached for clients that still read it. It says how a key was answered, so where
// an answer has it, it is neither a dataset covered nor one left out, and the result carries it verbatim.
test("a key's full answer reports full coverage and keeps cap_reached", async () => {
    const free = data.lookup.find((c) => c.name === 'free-key-full-answer').body;
    const max = data.lookup.find((c) => c.name === 'max-full-shape').body;
    // The corpus's case predates the finer location and `provider_name`, which every full answer carries.
    const { location, asn } = PAID_SATELLITE;
    const named = (detail) => ({ ...detail, provider_name: '' });
    for (const body of [
        {
            ...free, ...NEWER_PAID_MEMBERS, is_bogon: SERVED_IS_BOGON, location: location, asn: asn,
            vpn: named(free.vpn), hosting: named(free.hosting),
        },
        { ...max, ...NEWER_PAID_MEMBERS, location: location, asn: asn, cap_reached: false },
    ]) {
        const out = await toolsFor(serving(body).fetch).get('lookup_ip').handler({ ip: body.ip });
        const { result, coverage } = out.structuredContent;

        assert.equal(result.cap_reached, false);
        assert.ok(!coverage.included.includes('cap_reached'));
        assert.deepEqual(coverage.not_included, []);
        assert.match(coverage.note, /real negative result/);
    }
});

// The corpus's capped answers: the basics and cap_reached true, which a key past its
// organization's quota gets, a free key's or a paid key's, or past a paid key's overage cap.
const CAPPED = data.lookup.filter((c) => c.expect?.raises !== undefined);

// What a capped answer may never name: a figure, or the plan behind it. "Quota" is the word for
// the limit on every plan, so it may.
const PLAN_OR_FIGURE = /\d|plan|Unlimited|trial|overage|free|paid/i;

// A capped answer is a tool error, never a result: an assistant tells its user the
// organization's quota is used up rather than reading the basics as the whole answer.
// It still carries those basics, and what they leave out.
test('a capped lookup is a tool error carrying the basics and what they leave out', async () => {
    assert.ok(CAPPED.length >= 2, 'the corpus names its capped answers');
    for (const c of CAPPED) {
        const out = await toolsFor(serving(c.body).fetch).get('lookup_ip').handler({ ip: c.body.ip });

        assert.equal(out.isError, true, `${c.name}: a capped answer is an error`);
        assert.equal(out.structuredContent, undefined, `${c.name}: an error carries no structuredContent`);
        const { error, result, coverage } = JSON.parse(out.content[0].text);
        assert.equal(error.kind, c.expect.raises.kind, c.name);
        assert.equal(error.retryable, c.expect.raises.retryable, c.name);
        assert.match(error.message, /quota is used up, so the API answered with the basics alone/, c.name);
        assert.deepEqual(result, c.body, `${c.name}: the basics are the served body, verbatim`);
        for (const held of c.expect.heldAbsent) {
            assert.ok(coverage.not_included.includes(held), `${c.name}: ${held} is named as not included`);
        }
        assert.ok(coverage.not_included.includes('is_hosting'), c.name);
        assert.ok(!coverage.included.includes('cap_reached') && !coverage.not_included.includes('cap_reached'));
        assert.match(coverage.note, /quota is used up, so this answer has the basics/, c.name);
        assert.match(coverage.note, /not a negative result/, c.name);
        assert.doesNotMatch(`${error.message} ${coverage.note}`, PLAN_OR_FIGURE, c.name);
    }
});

// The cache holds a capped answer for a minute and each hit raises again, so each
// call is a tool error while one request went out.
test('a capped answer from the cache is a tool error each time', async () => {
    const c = data.batch.find((x) => x.name === 'a-capped-answer-raises-again-from-cache');
    const [addr] = c.input;
    const stub = serving(c.served[addr]);
    const client = new VPNDetection({ apiKey: 'k', fetch: stub.fetch });
    const tools = new Map(createTools({ client: client }).map((d) => [d.tool.name, d]));

    for (let i = 0; i < c.repeat; i++) {
        const out = await tools.get('lookup_ip').handler({ ip: addr });
        assert.equal(out.isError, true, `call ${i + 1}`);
        assert.equal(JSON.parse(out.content[0].text).error.kind, c.expect.errorKinds[addr]);
    }
    const out = await tools.get('lookup_ips').handler({ ips: c.input, detail: 'full' });
    assert.equal(out.structuredContent.results[addr].error.kind, c.expect.errorKinds[addr]);
    assert.equal(stub.state.calls, c.expect.httpRequests);
});

// A capped entry is that address's error, as a failing address's is, and the batch
// answers the rest: the full answers speak for its coverage, and the capped one's
// basics are left out, so nothing in the result reads them as a full answer.
test("a capped batch entry is that address's error, and the rest are answered", async () => {
    const c = data.batch.find((x) => x.name === 'a-capped-entry-is-that-entrys-error');
    const fetchImpl = async () => new Response(JSON.stringify({ results: c.served, errors: {} }), {
        status: 200, headers: { 'content-type': 'application/json' },
    });
    const out = await toolsFor(fetchImpl).get('lookup_ips').handler({ ips: c.input, detail: 'full' });
    const { results, coverage } = out.structuredContent;

    assert.equal(out.isError, undefined);
    assert.deepEqual(Object.keys(results), c.expect.keys);
    for (const addr of c.expect.keys) {
        if (!c.expect.errorKeys.includes(addr)) {
            assert.deepEqual(results[addr], c.served[addr], `${addr} is answered`);
            continue;
        }
        assert.deepEqual(Object.keys(results[addr]), ['error'], `${addr}: the error alone, no basics`);
        assert.equal(results[addr].error.kind, c.expect.errorKinds[addr]);
        assert.match(results[addr].error.message, /quota is used, so this address was not answered in full/);
        assert.doesNotMatch(results[addr].error.message, PLAN_OR_FIGURE);
    }
    const answered = c.expect.keys.filter((a) => !c.expect.errorKeys.includes(a)).map((a) => c.served[a]);
    assert.deepEqual(coverage, batchCoverage(answered, c.expect.errorKeys.length),
        'the answered entries alone speak for the batch');
});

// A free-plan key's batch is refused with a 402 and its addresses looked up one at
// a time, so its full answers for the day can run out between them: the first is
// answered and the next is its address's error.
test('a free-plan batch whose day runs out part way makes the rest errors', async () => {
    const answers = {
        '1.1.1.1': { ...data.lookup.find((c) => c.name === 'free-key-full-answer').body, ip: '1.1.1.1' },
        '8.8.8.8': { ...data.lookup.find((c) => c.name === 'free-key-basics').body, ip: '8.8.8.8' },
    };
    const fetchImpl = async (input) => {
        const path = new URL(input.url).pathname;
        if (path === '/batch') {
            return new Response('{"error":"POST /batch needs a paid plan"}', {
                status: 402, headers: { 'content-type': 'application/json' },
            });
        }
        return new Response(JSON.stringify(answers[path.slice(1)]), {
            status: 200, headers: { 'content-type': 'application/json' },
        });
    };
    const out = await toolsFor(fetchImpl).get('lookup_ips').handler({ ips: Object.keys(answers), detail: 'full' });
    const { results, coverage } = out.structuredContent;

    assert.deepEqual(results['1.1.1.1'], answers['1.1.1.1']);
    assert.equal(results['8.8.8.8'].error.kind, 'quota_exceeded');
    assert.deepEqual(coverage, batchCoverage([answers['1.1.1.1']], 1));
    assert.doesNotMatch(coverage.note, /do not all carry the same fields/);
});

test('the note reaches a client that only renders content', async () => {
    const bare = data.lookup.find((c) => c.name === 'required-only-not-vpn');
    const stub = serving(bare.body);
    const out = await toolsFor(stub.fetch).get('lookup_ip').handler({ ip: bare.body.ip });

    assert.equal(out.content[0].type, 'text');
    assert.ok(out.content[0].text.includes(out.structuredContent.coverage.note));
});

test('a bogon is answered locally and says so', async () => {
    const stub = serving({});
    for (const c of data.isBogon.filter((x) => x.expect).slice(0, 8)) {
        const out = await toolsFor(stub.fetch).get('lookup_ip').handler({ ip: c.ip });
        assert.match(out.structuredContent.coverage.note, /non-routable/, c.ip);
    }
    assert.equal(stub.state.calls, 0, 'a bogon must never reach the network');
});

// The corpus fixes the bogon shape as every flag present and false, every detail
// object present and empty, and each other member as it names it - the location, AS,
// company and abuse contact with every key empty or zero, web an empty list and
// hostname an empty string - so nothing about it can read as uncovered.
test('a bogon is answered in the full documented shape', async () => {
    const stub = serving({});
    const out = await toolsFor(stub.fetch).get('lookup_ip').handler({ ip: '10.0.0.1' });
    const body = out.structuredContent.result;

    for (const flag of data.bogonResponse.flagsFalse) {
        assert.equal(body[flag], false, `${flag} must be present and false`);
    }
    for (const obj of data.bogonResponse.emptyObjects) {
        assert.deepEqual(body[obj], {}, `${obj} must be present and empty`);
    }
    const named = Object.entries(data.bogonResponse)
        .filter(([k]) => !['why', 'flagsFalse', 'emptyObjects'].includes(k));
    assert.ok(named.length > 0, 'the corpus names no other bogon member');
    for (const [member, value] of named) {
        assert.deepEqual(body[member], value, `${member} must be as the corpus names it`);
    }
    assert.deepEqual(out.structuredContent.coverage.not_included, [],
        'nothing is uncovered in a locally answered bogon');
    const corpusNames = [
        'ip', 'is_bogon', ...data.bogonResponse.flagsFalse, ...data.bogonResponse.emptyObjects,
        ...named.map(([member]) => member),
    ];
    assert.deepEqual(Object.keys(body).sort(), corpusNames.sort(),
        'a bogon carries what the corpus names and nothing else: no marker, since it was never served, '
        + 'and no answer to a request parameter, since none was sent');
});

// A server listening on :: logs every IPv4 visitor as ::ffff:a.b.c.d, and a model triaging that
// log passes the form on: it must find each answer under the address it passed.
test('an IPv4-mapped address is the IPv4 address it carries, keyed as passed', async () => {
    const bare = data.lookup.find((c) => c.name === 'required-only-not-vpn');
    const stub = serving({ ...bare.body, ip: '8.8.8.8' });
    const paths = [];
    const tools = toolsFor((input, init) => {
        paths.push(new URL(typeof input === 'string' ? input : input.url).pathname);
        return stub.fetch(input, init);
    });
    for (const c of data.ipv4Mapped) {
        paths.length = 0;
        const out = await tools.get('lookup_ip').handler({ ip: c.ip });
        assert.equal(out.structuredContent.result.ip, c.carries, c.ip);
        assert.equal(out.structuredContent.result.is_bogon === true, c.expect, c.ip);
        assert.deepEqual(paths, c.expect ? [] : [`/${c.carries}`], `${c.ip}: what was sent`);
    }

    const ips = data.ipv4Mapped.map((c) => c.ip);
    const out = await tools.get('lookup_ips').handler({ ips: ips, detail: 'full' });
    assert.deepEqual(Object.keys(out.structuredContent.results), ips);
    for (const c of data.ipv4Mapped) {
        assert.equal(out.structuredContent.results[c.ip].ip, c.carries, c.ip);
    }
});

// Each case serves a value no published list holds. Every tool hands it back as served,
// and its schema admits it, but for a list the spec closes (a plan's
// tier): that value is refused by its `enum` alone. A case's paths are the API answer's,
// which my_entitlement answers under `entitlement` and a lookup under `result`.
const VOCABULARY_TOOLS = {
    lookup: { name: 'lookup_ip', under: ['result'], args: (target) => ({ ip: target }) },
    myEntitlement: { name: 'my_entitlement', under: ['entitlement'] },
    listDatabases: { name: 'list_databases', under: [], args: () => ({ detail: 'full' }) },
    listDownloads: { name: 'list_downloads', under: [] },
};

test('a value the API adds to a list comes back as served, and only a closed list refuses it', async () => {
    const ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(ajv);
    for (const c of data.vocabulary.cases) {
        const { name, under, args = () => ({}) } = VOCABULARY_TOOLS[c.call];
        const def = toolsFor(serving(c.answer).fetch).get(name);
        const out = await def.handler(args(c.target));
        assert.equal(out.isError, undefined, `${c.name}: ${out.content[0].text}`);

        const refused = [];
        for (const [path, want] of Object.entries(c.expect)) {
            const segs = [...under, ...path.split('.')];
            assert.equal(segs.reduce((v, seg) => v[seg], out.structuredContent), want, `${c.name}: ${path}`);
            const schema = segs.reduce((n, seg) => (/^\d+$/.test(seg) ? n.items : n.properties[seg]),
                def.tool.outputSchema);
            if (Array.isArray(schema.enum) && !schema.enum.includes(want)) {
                assert.match(schema.description, /are all there will be/, `${c.name}: ${path} is closed`);
                refused.push(`/${segs.join('/')}`);
            }
        }

        const validate = ajv.compile(def.tool.outputSchema);
        const valid = validate(out.structuredContent);
        assert.equal(valid, refused.length === 0, `${c.name}: ${ajv.errorsText(validate.errors)}`);
        if (!valid) {
            assert.deepEqual(validate.errors.map((e) => [e.keyword, e.instancePath]),
                refused.map((p) => ['enum', p]), `${c.name}: refused for its closed list alone`);
        }
    }
});

test('batch coverage comes from a served answer, never from a bogon', async () => {
    const bare = requiredOnly();
    const stub = serving(bare);
    const out = await toolsFor(stub.fetch).get('lookup_ips')
        .handler({ ips: ['10.0.0.1', bare.ip], detail: 'full' });

    assert.deepEqual(out.structuredContent.coverage.not_included, [...LOOKUP_GATED_MEMBERS],
        'the bogon full shape must not be read as full plan coverage');
    assert.equal(Object.keys(out.structuredContent.results).length, 2);
});

test('an all-bogon batch declines to claim coverage', async () => {
    const stub = serving({});
    const out = await toolsFor(stub.fetch).get('lookup_ips')
        .handler({ ips: ['10.0.0.1', '192.168.1.1'] });

    assert.match(out.structuredContent.coverage.note, /No served answer/);
    assert.equal(stub.state.calls, 0);
});
