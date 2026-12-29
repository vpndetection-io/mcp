// Exercises the PUBLISHED server, spawned the way a client spawns it, against
// the staging API.
//
// The unit suite stubs the network, so it cannot see the one thing that matters
// most here: that the coverage note shrinks as a real plan widens. A tier ladder
// stated in fixtures proves nothing about what the API actually serves.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

import { keyFor, observableRungs, RUNGS, skipFor, UNAUTH_RUNG } from '../lib/tiers.mjs';

const BASE_URL = 'https://api-staging.vpndetection.io';
const VPN_IP = '45.83.91.1';

// Through the export map's own `./package.json` entry, as the runner installed it.
const INSTALLED_VERSION = createRequire(import.meta.url)('vpndetection-mcp/package.json').version;

async function connect(rung) {
    const transport = new StdioClientTransport({
        command: 'npx',
        args: ['-y', 'vpndetection-mcp'],
        env: {
            ...process.env,
            VPNDETECTION_BASE_URL: BASE_URL,
            VPNDETECTION_API_KEY: keyFor(rung),
        },
    });
    const client = new Client({ name: 'integration', version: '0' });
    await client.connect(transport);
    return client;
}

// A capped answer, which an organization past its quota would get, is a `quota_exceeded`
// tool error carrying the same result and coverage in its text.
function answerOf(out) {
    if (out.isError !== true) {
        return out.structuredContent;
    }
    const body = JSON.parse(out.content[0].text);
    assert.equal(body.error.kind, 'quota_exceeded', out.content[0].text);
    assert.equal(out.structuredContent, undefined);
    return body;
}

async function coverageAt(rung) {
    const client = await connect(rung);
    try {
        const out = await client.callTool({ name: 'lookup_ip', arguments: { ip: VPN_IP } });
        return answerOf(out).coverage;
    } finally {
        await client.close();
    }
}

test('the server starts and lists its tools', async () => {
    const client = await connect(UNAUTH_RUNG);
    try {
        // npx resolves the installed copy, and a server that is anything else -
        // one npx fetched for itself, or an older one on the PATH - says so here.
        assert.equal(client.getServerVersion()?.version, INSTALLED_VERSION,
            'the server npx started is not the version the runner installed');
        const { tools } = await client.listTools();
        const names = tools.map((t) => t.name);
        assert.deepEqual(names, [
            'lookup_ip', 'lookup_ips', 'my_entitlement', 'list_databases', 'database_metadata',
            'database_checksum', 'list_downloads',
        ]);
        assert.ok(!names.some((n) => n.includes('download') && n !== 'list_downloads'));
    } finally {
        await client.close();
    }
});

for (const rung of RUNGS) {
    test(`${rung.tier}: a served answer's coverage matches what came back`, {
        skip: skipFor(rung),
    }, async () => {
        const client = await connect(rung);
        try {
            const out = await client.callTool({ name: 'lookup_ip', arguments: { ip: VPN_IP } });
            const { result, coverage } = answerOf(out);
            assertCoverageMatches(result, coverage);
        } finally {
            await client.close();
        }
    });
}

function assertCoverageMatches(result, coverage) {
    for (const m of coverage.included) {
        assert.ok(m in result, `${m} claimed as included but absent from the result`);
    }
    for (const m of coverage.not_included) {
        // A member left out of an object that was answered is named by its path.
        const [outer, inner] = m.split('.');
        const present = inner === undefined ? outer in result : inner in result[outer];
        assert.ok(!present, `${m} claimed as not included but present`);
    }
    assert.ok(coverage.note.length > 0);
}

// The relation, not the counts. Pinning "starter leaves 8 members out" turns a
// pricing change into a red build; a higher tier covering at least as much as
// the one below it is what this server actually promises.
test('a higher tier never covers less than the tier below it', async () => {
    const rungs = observableRungs();
    if (rungs.length < 2) {
        return;
    }
    let previous = null;
    for (const rung of rungs) {
        const coverage = await coverageAt(rung);
        if (previous !== null) {
            for (const m of previous.included) {
                assert.ok(coverage.included.includes(m),
                    `${rung.tier} dropped ${m}, which ${previous.tier} covered`);
            }
        }
        // A free-plan key's answer is the core answer, or none past its quota, so it
        // promises nothing to the rung above it.
        if (rung.tier !== 'free') {
            previous = { tier: rung.tier, included: coverage.included };
        }
    }
});

// Whatever a rung's plan answers of a list, each address is accounted for once: a row, or an unanswered one.
test('a list is answered with a row or a reason for every address', async () => {
    for (const rung of observableRungs()) {
        const client = await connect(rung);
        try {
            const ips = [VPN_IP, '9.9.9.9', '10.0.0.1'];
            const out = await client.callTool({ name: 'lookup_ips', arguments: { ips: ips } });
            const { checked, flagged, unanswered, counts, rows } = out.structuredContent;
            assert.equal(checked + unanswered, ips.length, rung.tier);
            assert.equal(rows.length, checked, rung.tier);
            assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), flagged, rung.tier);
        } finally {
            await client.close();
        }
    }
});

test('a bogon is answered locally at every tier', async () => {
    const client = await connect(UNAUTH_RUNG);
    try {
        const out = await client.callTool({ name: 'lookup_ip', arguments: { ip: '10.0.0.1' } });
        assert.equal(out.structuredContent.result.is_bogon, true);
        assert.deepEqual(out.structuredContent.coverage.not_included, []);
    } finally {
        await client.close();
    }
});

test('a key without db.download gets a readable refusal, not a crash', {
    skip: skipFor(UNAUTH_RUNG),
}, async () => {
    const client = await connect(UNAUTH_RUNG);
    try {
        const out = await client.callTool({ name: 'list_databases', arguments: {} });
        assert.equal(out.isError, true);
        assert.equal(out.structuredContent, undefined);
        assert.ok(out.content[0].text.includes('error'));
    } finally {
        await client.close();
    }
});
