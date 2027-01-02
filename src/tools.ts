import { z } from 'zod';

import type { CallToolRequest, CallToolResult, Server, ServerContext, Tool } from '@modelcontextprotocol/server';
import type { DatabaseFormat, Result, VPNDetection } from 'vpndetection';

import { ProtocolError, ProtocolErrorCode } from '@modelcontextprotocol/server';
import { DATABASE_FORMATS } from 'vpndetection';

import type { Coverage } from './coverage.js';
import type { FailedAddress } from './list.js';
import type { ObjectSchema } from './schema.gen.js';

import { batchCoverage, COVERAGE_SCHEMA, coverageOf, wireBody } from './coverage.js';
import { LIST_ROWS_SHOWN, rowOf, SHORT_LIST_PROPERTIES, SHORT_LIST_REQUIRED, shortList } from './list.js';
import {
    DATABASE_METADATA_SCHEMA, DATABASE_SCHEMA, DB_CHECKSUMS_SCHEMA, DOWNLOAD_SCHEMA, DOWNLOADS_LIMIT,
    DOWNLOADS_LIMIT_DEFAULT, DOWNLOADS_LIMIT_MIN, ENTITLEMENT_SCHEMA, LOOKUP_RESULT_SCHEMA,
} from './schema.gen.js';

export { DOWNLOADS_LIMIT };

// Both spellings of a database ID, stated wherever one is taken. `list_databases`
// answers a `base` ID (what a license names) and a `versions[].id`; everything
// else accepts only the versioned one. A model that has just read
// `base: "cdn_ip"` will otherwise pass it and get a refusal that reads like a
// bad database rather than a wrong spelling.
const VERSIONED_ID = 'A VERSIONED database ID, from `versions[].id` in `list_databases` - '
    + '`cdn_ip_v1`, not `cdn_ip`. The unversioned base ID is a license reference and is '
    + 'not accepted here.';

// The formats come from the SDK's own exported vocabulary rather than a literal
// here. It is typed by the union generated from the spec, so a format this
// package spells wrong does not compile, and one the API adds arrives with a
// version bump instead of a silent divergence. The tuple cast is about z.enum
// wanting a non-empty tuple, not a claim about the wire.
const FORMATS = z.enum([...DATABASE_FORMATS] as [DatabaseFormat, ...DatabaseFormat[]]);

// Each tool's arguments, declared ONCE. `jsonSchema()` publishes the object and
// the handler parses with the same one, so the cap a client is shown is the cap
// it meets. Two lookalike declarations - a schema for the manifest and another
// in the handler - is how an advertised bound and an enforced bound drift.
// Each is strict, so an argument a tool does not take is refused by name: a
// misspelled optional one (`max` for `limit`) would otherwise be dropped, and
// the call answered as if it had never been passed.
const NO_INPUT = z.strictObject({});

// The client SDK refuses such text too, but under its own option's name, which no tool takes.
const WELL_FORMED = z.string().refine((text) => text.isWellFormed(),
    'must be well-formed Unicode, with no lone surrogate');

// An agent sent can still come back without a verdict, and a model must not read that
// absence as one either way. No length cap: the API cuts a long agent rather than refusing it.
const AGENT_VERDICT = 'The answer\'s `user_agent` then names the agent and says whether this '
    + 'address bears it out, so a crawler forging its agent reads `spoofed`. An answer without '
    + '`user_agent` did not check the agent, which is no verdict either way.';

// Short unless asked, since a client cuts or files away a long answer before the model reads it.
const DETAIL = z.enum(['short', 'full']).default('short');

const LOOKUP_INPUT = z.strictObject({
    ip: z.string().describe('The IPv4 or IPv6 address to classify.'),
    user_agent: WELL_FORMED.optional().describe(
        `The \`User-Agent\` a client at this address sent. ${AGENT_VERDICT}`),
});

// Any length, by decision (2026-09-16): a caller passes every address it has. The SDK
// sends them to POST /batch in chunks of that endpoint's 1000, so the spec's
// `maxItems: 1000` bounds a REQUEST, not this tool - never derive a cap from it.
// One call is bounded by its transport instead: the hosted server took a request
// body of at most 1 MB when this was decided, about 58,000 IPv4 addresses.
// An agent keyed by an address the list lacks would be dropped unremarked, as a
// misspelled argument would, so it is refused by name instead.
const LOOKUP_BATCH_INPUT = z.strictObject({
    ips: z.array(z.string()).min(1).describe('The IPv4 or IPv6 addresses to classify.'),
    user_agents: z.record(z.string(), WELL_FORMED).optional().describe(
        'Each address\'s `User-Agent`, keyed by the address as `ips` spells it. An address left '
        + `out sends none. ${AGENT_VERDICT}`),
    detail: z.enum(['short', 'rows', 'full']).default('short').describe(
        `\`short\` answers the totals and up to ${LIST_ROWS_SHOWN} rows. \`rows\` lists every address, for a longer `
        + 'list you will join back onto its records. `full` answers each address\'s whole result instead, about '
        + '2,500 characters apiece, so ask it for the few you need more of.'),
}).superRefine(({ ips, user_agents }, ctx) => {
    const listed = new Set(ips);
    for (const addr of Object.keys(user_agents ?? {})) {
        if (!listed.has(addr)) {
            ctx.addIssue({
                code: 'custom',
                path: ['user_agents', addr],
                message: `"${addr}" is not in ips, so its agent would not be sent`,
            });
        }
    }
});

// A batch needs a paid plan, and a free-plan key's batch of two or more is refused
// with a 402. Up to this many refused addresses are then looked up one at a time
// instead, which a free-plan key may do; past it every address keeps the refusal,
// since a caller with that long a list wants a paid plan rather than as many
// single lookups.
export const FREE_SINGLE_LOOKUPS = 10;

const DATABASES_INPUT = z.strictObject({
    detail: DETAIL.describe('`short` leaves out each family\'s summary, formats, sizes and samples, and any '
        + 'license date it has none of. `full` answers all of it.'),
});

const METADATA_INPUT = z.strictObject({
    dataset_id: WELL_FORMED.describe(VERSIONED_ID),
});

const CHECKSUM_INPUT = z.strictObject({
    dataset_id: WELL_FORMED.describe(VERSIONED_ID),
    format: FORMATS.describe('Which published file to digest.'),
});

const DOWNLOADS_INPUT = z.strictObject({
    limit: z.number().int().min(DOWNLOADS_LIMIT_MIN).max(DOWNLOADS_LIMIT).optional().describe(
        `How many attempts to return, newest first. At most ${DOWNLOADS_LIMIT}; `
        + `the API defaults to ${DOWNLOADS_LIMIT_DEFAULT}.`),
});

// What a capped lookup tells the model, said in place of the SDK's message so it names no plan. The API
// refuses a spent quota with a 429 instead since 2026-12-04, but the client SDK still raises on an answer
// whose `cap_reached` is true. It names no figure and no plan.
const CAPPED_MESSAGE = 'This organization\'s quota is used up, so the API answered with the '
    + 'basics alone, in `result`. It is not a full answer: a field missing from it was never '
    + 'checked, and its absence is no negative result. Tell the user, rather than answering from the '
    + 'basics as if they were the whole answer.';

// A capped address in `lookup_ips`, said in place of the SDK's message, which tells of basics the entry
// leaves out: they would repeat the result schema in this tool's output schema for one error.
const CAPPED_ENTRY = 'the organization\'s quota is used, so this address was not answered in full';

// What `lookup_ips` answers in place of a result for an address that failed. It
// is this package's own shape - the client SDK's classification of the failure,
// not the wire's `{status, error}` - so it is declared here in full rather than
// generated, and never left free-form.
const ENTRY_ERROR_SCHEMA = {
    type: 'object',
    properties: {
        error: {
            type: 'object',
            properties: {
                kind: {
                    type: 'string',
                    description: 'How the client SDK classified the failure, such as `bad_request` '
                        + 'for a string that is not an IP address.',
                },
                message: { type: 'string' },
            },
            required: ['kind', 'message'],
        },
    },
    required: ['error'],
} as const;

export interface ToolContext {
    client: VPNDetection;
    /**
     * Whether to offer the database tools. On by default: a key without the
     * `db.download` scope gets a plain refusal from the API, which reads better
     * than a tool that silently does not exist, and deciding otherwise would
     * mean re-validating the key here against a policy the download API owns.
     */
    database?: boolean;
    /**
     * Handed each list `lookup_ips` checked, for a transport that keeps one to draw. What it answers joins the
     * tool's own answer.
     */
    keepList?: (list: CheckedList, call?: ToolCall) => Promise<Record<string, unknown>>;
}

/** The request a tool was called with, for a transport whose own tools need more of it than the arguments. */
export interface ToolCall {
    params: CallToolRequest['params'];
    ctx: ServerContext;
}

export interface ToolDef {
    tool: Tool;
    handler: (args: Record<string, unknown>, call?: ToolCall) => Promise<CallToolResult>;
}

/**
 * The tool manifest, and the single place either transport gets it from.
 *
 * Descriptions are read by a model rather than a developer, so they say what
 * the tool answers and what it costs, not how it is implemented.
 */
export function createTools(ctx: ToolContext): ToolDef[] {
    const defs: ToolDef[] = [
        {
            tool: {
                name: 'lookup_ip',
                title: 'Look up an IP address',
                description: 'Classify a single IPv4 or IPv6 address: whether it belongs to a VPN, '
                    + 'a residential, datacenter, mobile or public proxy, an ISP proxy, a Tor node, '
                    + 'a privacy relay or web gateway, a hosting provider or a CDN, with the provider '
                    + 'name where we have one; whether a crawler or other bot uses it, and whose; '
                    + 'whether it is anycast, or a mobile carrier\'s or satellite operator\'s space; '
                    + 'and whether an SSH, mail, web or DNS server answered on it, '
                    + 'or a BitTorrent client was seen on it. '
                    + 'Pass the `User-Agent` a client at this address sent as `user_agent` to learn '
                    + 'whether the address bears it out, which tells a real crawler from one forging '
                    + 'its agent. '
                    + 'Private and reserved addresses are answered locally, without calling the API. '
                    + 'Always read `coverage.note` before concluding anything from a field that is '
                    + 'not in the result.',
                inputSchema: jsonSchema(LOOKUP_INPUT),
                outputSchema: objectSchema({
                    coverage: COVERAGE_SCHEMA,
                    result: LOOKUP_RESULT_SCHEMA,
                }, ['coverage', 'result']),
                annotations: {
                    readOnlyHint: true,
                    destructiveHint: false,
                    idempotentHint: true,
                    openWorldHint: true,
                },
            },
            handler: (args) => lookupIp(ctx, args),
        },
        {
            tool: {
                name: 'lookup_ips',
                title: 'Look up several IP addresses',
                description: 'Classify a list of addresses in one call and get it back short: how many were '
                    + 'checked and flagged, how many are each kind (a VPN, a residential proxy, Tor, hosting and '
                    + 'the rest), what the flagged ones share, such as a range or a network, and a row for each '
                    + 'address, flagged ones first. `counts` has an address once, under its most telling kind, '
                    + 'and `counts_overlapping` under every kind it is, which says how many are hosting in all. '
                    + 'Pass the whole list rather than splitting it '
                    + `yourself: a long one is batched for you. Past ${LIST_ROWS_SHOWN} addresses the rows `
                    + 'are cut, never the counts: `left_out` says how many, and `detail: "rows"` lists every '
                    + 'one. For the whole result of a few of them, call again with those and '
                    + '`detail: "full"`. Prefer this over repeated `lookup_ip` calls when you '
                    + 'already have the list, for example when triaging a log file. To check the agents such a log '
                    + 'claims, pass `user_agents`, one `User-Agent` per address, and each answer says '
                    + 'whether its address bears its agent out. A batch needs a key on a '
                    + 'paid plan: with a key on the free plan, a list of up to '
                    + `${FREE_SINGLE_LOOKUPS} addresses is looked up one address at a time instead, `
                    + 'and a longer one comes back refused. An address that fails is counted in `unanswered` '
                    + 'and explained in `errors` rather than failing the list. '
                    + 'Always read `coverage.note` before concluding anything from a field that is '
                    + 'not in the result.',
                inputSchema: jsonSchema(LOOKUP_BATCH_INPUT),
                outputSchema: objectSchema({
                    coverage: COVERAGE_SCHEMA,
                    ...SHORT_LIST_PROPERTIES,
                    results: {
                        type: 'object',
                        description: 'Only with `detail: "full"`, in place of the rows. Keyed by address. A value '
                            + 'is either a result or an error.',
                        additionalProperties: { anyOf: [LOOKUP_RESULT_SCHEMA, ENTRY_ERROR_SCHEMA] },
                    },
                }, ['coverage', ...SHORT_LIST_REQUIRED]),
                annotations: {
                    readOnlyHint: true,
                    destructiveHint: false,
                    idempotentHint: true,
                    openWorldHint: true,
                },
            },
            handler: (args, call) => lookupIps(ctx, args, call),
        },
    ];

    defs.push(accountTool(ctx));

    if (ctx.database !== false) {
        defs.push(...databaseTools(ctx));
    }

    // A handler NEVER throws: an upstream 404 or a rejected argument is a result
    // the model can read and correct itself from, while a JSON-RPC protocol error
    // is not. Wrapping here rather than in `registerTools` keeps that true for
    // any consumer of a ToolDef, including a transport that mounts its own.
    return defs.map((d) => ({ tool: withAnnotatedTitle(d.tool), handler: guard(d.handler) }));
}

/**
 * Publishes a tool's `title` in `annotations.title` too. MCP clients show the
 * top-level one, while Claude's connector directory reads the annotation and
 * flags every tool without it; copying it here writes each title once.
 */
function withAnnotatedTitle(tool: Tool): Tool {
    return { ...tool, annotations: { title: tool.title, ...tool.annotations } };
}

/** Mounts a manifest on a server. Both transports use this and nothing else. */
export function registerTools(server: Server, defs: ToolDef[]): void {
    const byName = new Map(defs.map((d) => [d.tool.name, d]));

    server.setRequestHandler('tools/list', () => {
        return { tools: defs.map((d) => d.tool) };
    });

    server.setRequestHandler('tools/call', async (req, ctx) => {
        const def = byName.get(req.params.name);
        if (def === undefined) {
            // The caller's mistake, as the MCP spec and the SDK's own McpServer
            // answer it. A plain Error would reach the client as -32603, "the
            // server broke", for a model that only guessed a tool name.
            throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${req.params.name}`);
        }
        return await def.handler(req.params.arguments ?? {}, { params: req.params, ctx: ctx });
    });
}

function guard(handler: ToolDef['handler']): ToolDef['handler'] {
    return async (args, call) => {
        try {
            return await handler(args, call);
        } catch (err) {
            return toolError(err);
        }
    };
}

async function lookupIp(ctx: ToolContext, args: Record<string, unknown>): Promise<CallToolResult> {
    const { ip, user_agent } = LOOKUP_INPUT.parse(args);
    const body = wireBody(await ctx.client.lookup(ip, { userAgent: user_agent }));
    const asked = user_agent !== undefined && user_agent !== '' ? ['user_agent'] : [];
    return ok({ coverage: coverageOf(body, asked), result: body });
}

async function lookupIps(
    ctx: ToolContext, args: Record<string, unknown>, call: ToolCall | undefined,
): Promise<CallToolResult> {
    const { ips, user_agents, detail } = LOOKUP_BATCH_INPUT.parse(args);
    const list = await checkList(ctx.client, ips, new Map(Object.entries(user_agents ?? {})));
    const answer = detail === 'full' ? fullList(list) : {
        coverage: list.coverage,
        ...shortList(list.answered.map((a) => ({ row: rowOf(a.address, a.body) })), list.failed,
            detail === 'rows' ? { most: Infinity } : {}),
    };
    return ok({ ...answer, ...await ctx.keepList?.(list, call) });
}

/** A list's addresses, each with the answer the API served or why there is none, and what the plan left out. */
export interface CheckedList {
    /** Every address once, as passed and in that order. */
    addresses: string[];
    answered: { address: string; body: Record<string, unknown> }[];
    failed: FailedAddress[];
    coverage: Coverage;
}

/**
 * Looks a list up as `lookup_ips` does, for a transport that makes a tool of its own out of one. Rejects
 * only on what is no answer to any address.
 */
export async function checkList(
    client: VPNDetection, ips: string[], agents: Map<string, string> = new Map(),
): Promise<CheckedList> {
    const answers: Map<string, unknown> = await client.lookupBatch(ips, { userAgents: agents });
    const refused = [...answers.keys()].filter((addr) => asClientError(answers.get(addr))?.status === 402);
    const single = refused.length <= FREE_SINGLE_LOOKUPS;
    if (single) {
        for (const addr of refused) {
            answers.set(addr, await lookupOne(client, addr, agents.get(addr)));
        }
    }
    const list: CheckedList = {
        addresses: [...answers.keys()], answered: [], failed: [], coverage: batchCoverage([]),
    };
    for (const [address, answer] of answers) {
        const failed = asClientError(answer);
        if (failed === undefined) {
            list.answered.push({ address: address, body: wireBody(answer as Result) });
        } else {
            list.failed.push({ address: address, kind: failed.kind, message: entryMessage(failed, single) });
        }
    }
    list.coverage = batchCoverage(
        list.answered.map((a) => a.body),
        list.failed.length,
        list.answered.map((a) => {
            const agent = agents.get(a.address);
            return agent !== undefined && agent !== '' ? ['user_agent'] : [];
        }),
    );
    return list;
}

// Each address is the caller's own string, and assigning one to a plain object turns `__proto__` into the
// object's prototype rather than a key, so that entry would vanish from the answer. fromEntries defines
// every address as a key of its own.
function fullList(list: CheckedList): Record<string, unknown> {
    const { checked, flagged, unanswered, counts, counts_overlapping } = shortList(
        list.answered.map((a) => ({ row: rowOf(a.address, a.body) })), list.failed);
    const values = new Map<string, unknown>([
        ...list.answered.map((a) => [a.address, a.body] as const),
        ...list.failed.map((f) => [f.address, { error: { kind: f.kind, message: f.message } }] as const),
    ]);
    return {
        coverage: list.coverage,
        checked: checked,
        flagged: flagged,
        unanswered: unanswered,
        counts: counts,
        ...(counts_overlapping !== undefined && { counts_overlapping: counts_overlapping }),
        results: Object.fromEntries(list.addresses.map((a) => [a, values.get(a)])),
    };
}

/** What an address's error says: a capped one says why it was not answered in full. */
function entryMessage(failed: ClientError, single: boolean): string {
    if (failed.result !== undefined) {
        return CAPPED_ENTRY;
    }
    if (!single && failed.status === 402) {
        return `${failed.message}. With this key, pass at most ${FREE_SINGLE_LOOKUPS} addresses at a time, `
            + 'which are looked up one at a time.';
    }
    return failed.message;
}

/** One address looked up on its own, its failure kept as that address's answer. */
async function lookupOne(client: VPNDetection, addr: string, agent: string | undefined): Promise<unknown> {
    try {
        return await client.lookup(addr, { userAgent: agent });
    } catch (err) {
        if (asClientError(err) === undefined) {
            throw err;
        }
        return err;
    }
}

/**
 * What the presented key is entitled to, and what it has spent.
 *
 * There is deliberately NO `my_ip` counterpart. The SDKs have one, but over a
 * HOSTED transport the address our edge observes belongs to whatever proxied
 * the call - Claude's infrastructure, not the person asking - so the tool would
 * answer confidently and wrongly for the reading a model would put on it. The
 * account is the same answer whoever forwards the request, because it describes
 * the credential rather than the connection.
 */
function accountTool(ctx: ToolContext): ToolDef {
    return {
        tool: {
            name: 'my_entitlement',
            title: 'Plan and usage for this key',
            description: 'What this API key is entitled to and how much of it has been used: the '
                + 'plan, the field tier that decides how much of a lookup answer comes back, the '
                + 'requests counted so far against the organization\'s quota, the quota, and when it '
                + 'resets. Use it to explain why a field is missing from a lookup or why a lookup was '
                + 'refused with `quota_exceeded`, or before a large batch. Usage counts from '
                + '`window_start` to `window_end`, and can lag a few seconds behind. `hard_limit` is '
                + 'where answers stop (on the free plan, the quota), and a null one means they never '
                + 'do - it is NOT a limit of zero.',
            inputSchema: jsonSchema(NO_INPUT),
            outputSchema: objectSchema({
                entitlement: ENTITLEMENT_SCHEMA,
            }, ['entitlement']),
            annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                // Not idempotent: the number it reports moves with every other
                // call, which is the whole point of asking.
                idempotentHint: false,
                openWorldHint: false,
            },
        },
        handler: async (args) => {
            NO_INPUT.parse(args);
            return ok({ entitlement: await ctx.client.myEntitlement() });
        },
    };
}

// A family as the short catalog lists it: what tells one from another, and what its license says.
function shortDatabase(family: Database): Record<string, unknown> {
    const { base, name, standing, open, license_type, starts, expires, renews_at, notice_due_at, versions } = family;
    const said = Object.entries({
        open: open, license_type: license_type, starts: starts, expires: expires, renews_at: renews_at,
        notice_due_at: notice_due_at,
    }).filter(([, v]) => v !== null && v !== false);
    return {
        base: base, name: name, standing: standing, ...Object.fromEntries(said),
        versions: versions.map((v) => ({ id: v.id })),
    };
}

type Database = Awaited<ReturnType<VPNDetection['database']['list']>>[number];

// The spec's schema, holding a family to the members the short catalog keeps.
const LISTED_DATABASE_SCHEMA = {
    ...DATABASE_SCHEMA,
    properties: {
        ...DATABASE_SCHEMA.properties,
        versions: requiring(DATABASE_SCHEMA.properties!['versions'], ['id']),
    },
    required: ['base', 'name', 'standing', 'versions'],
};

function requiring(list: object, required: string[]): object {
    const { items } = list as { items: ObjectSchema };
    return { ...list, items: { ...items, required: required } };
}

function databaseTools(ctx: ToolContext): ToolDef[] {
    return [
        {
            tool: {
                name: 'list_databases',
                title: 'List databases',
                description: 'The database catalog as this API key\'s organization may see it, '
                    + 'one entry per database FAMILY, with `standing` saying where their license '
                    + 'stands: `licensed` if the family is theirs today, `expired` if the term has '
                    + 'ended or starts on a day still to come, which `starts` says, `unlicensed` if it is '
                    + 'published but has never been bought. Each entry '
                    + 'has a `base` ID, which is what the license names, and a `versions` array '
                    + 'whose `id` is what the other database tools take - pass `versions[].id` '
                    + '(`cdn_ip_v1`), never the `base` (`cdn_ip`). A family\'s summary, formats, sizes and '
                    + 'samples, and a license date it has none of, come with `detail: "full"` alone. Ask again '
                    + 'rather than holding on to this: it is answered per key and is not the same for everyone.',
                inputSchema: jsonSchema(DATABASES_INPUT),
                outputSchema: objectSchema({
                    databases: { type: 'array', items: LISTED_DATABASE_SCHEMA },
                }, ['databases']),
                annotations: {
                    readOnlyHint: true,
                    destructiveHint: false,
                    idempotentHint: true,
                    openWorldHint: false,
                },
            },
            handler: async (args) => {
                const { detail } = DATABASES_INPUT.parse(args);
                const databases = await ctx.client.database.list();
                return ok({ databases: detail === 'full' ? databases : databases.map(shortDatabase) });
            },
        },
        {
            tool: {
                name: 'database_metadata',
                title: 'Describe a database',
                description: 'What is inside one database before you fetch it: the columns in each '
                    + 'published format with their types, a few sample rows, the row count, the '
                    + 'build date and the file sizes. Use this to answer questions about what a '
                    + 'database contains without downloading it - the files reach several GB - and '
                    + 'to budget a transfer before starting one.',
                inputSchema: jsonSchema(METADATA_INPUT),
                outputSchema: DATABASE_METADATA_SCHEMA,
                annotations: {
                    readOnlyHint: true,
                    destructiveHint: false,
                    idempotentHint: true,
                    openWorldHint: false,
                },
            },
            handler: async (args) => {
                const { dataset_id } = METADATA_INPUT.parse(args);
                return ok(await ctx.client.database.metadata(dataset_id));
            },
        },
        {
            tool: {
                name: 'database_checksum',
                title: 'Get a database\'s checksums',
                description: 'The published digests for one database file, for verifying a copy '
                    + 'you already hold or deciding whether a build has changed since you last '
                    + 'fetched it. It is licensed like the download itself, so a database this key '
                    + 'cannot download is refused here too. Looking up a checksum is not a '
                    + 'download and does not appear in `list_downloads`.',
                inputSchema: jsonSchema(CHECKSUM_INPUT),
                outputSchema: objectSchema({ checksums: DB_CHECKSUMS_SCHEMA }, ['checksums']),
                annotations: {
                    readOnlyHint: true,
                    destructiveHint: false,
                    idempotentHint: true,
                    openWorldHint: false,
                },
            },
            handler: async (args) => {
                const parsed = CHECKSUM_INPUT.parse(args);
                const checksums = await ctx.client.database.checksums(
                    parsed.dataset_id, parsed.format);
                return ok({ checksums: checksums });
            },
        },
        {
            tool: {
                name: 'list_downloads',
                title: 'List recent download attempts',
                description: 'This organization\'s own recent download attempts, newest first, '
                    + 'REFUSALS INCLUDED - a denial carries the `outcome` and `http_status` that '
                    + 'answer "it stopped working", which nothing else here can. Use it to explain '
                    + 'a failing fetch, to confirm a transfer ran, or to check whether a request '
                    + 'was theirs. This is a bounded WINDOW of at most '
                    + `${DOWNLOADS_LIMIT} rows, so a database missing from the answer means it is `
                    + 'not in this window - never that it was never downloaded.',
                inputSchema: jsonSchema(DOWNLOADS_INPUT),
                outputSchema: objectSchema({
                    downloads: { type: 'array', items: DOWNLOAD_SCHEMA },
                }, ['downloads']),
                annotations: {
                    readOnlyHint: true,
                    destructiveHint: false,
                    idempotentHint: false,
                    openWorldHint: false,
                },
            },
            handler: async (args) => {
                const { limit } = DOWNLOADS_INPUT.parse(args);
                const downloads = await ctx.client.database.downloads(
                    limit === undefined ? {} : { limit: limit });
                return ok({ downloads: downloads });
            },
        },
    ];
}

/**
 * The serialized structured content IS the text block, rather than a prose
 * summary beside it. The coverage note lives inside the structure, so writing
 * it once puts it in front of both a client that reads `structuredContent` and
 * one that only renders `content`.
 *
 * The text keeps the order given, and an assistant cuts a long one and shows the
 * model its start, so `coverage` goes ahead of the answer, its note first.
 */
function ok(structured: Record<string, unknown>): CallToolResult {
    return {
        content: [{ type: 'text', text: JSON.stringify(structured) }],
        structuredContent: structured,
    };
}

/**
 * An error carries no `structuredContent`, deliberately.
 *
 * A tool that declares an `outputSchema` has every structured result validated
 * against it by the client, and an error is not shaped like a success - so
 * attaching one turns a readable failure into a protocol error the model cannot
 * act on. The text block is what it reads instead.
 */
export function toolError(err: unknown): CallToolResult {
    return {
        content: [{ type: 'text', text: JSON.stringify(errorBody(err)) }],
        isError: true,
    };
}

// A capped lookup's error carries the basics the API answered, and what they leave out, so an assistant
// tells its user the organization's quota is used up rather than reading the basics as the whole answer.
function errorBody(err: unknown): Record<string, unknown> {
    const answer = asClientError(err)?.result;
    if (answer === undefined) {
        return { error: errorDetail(err) };
    }
    const body = wireBody(answer);
    return { error: errorDetail(err), coverage: coverageOf(body), result: body };
}

function errorDetail(err: unknown): Record<string, unknown> {
    const known = asClientError(err);
    if (known !== undefined) {
        const message = known.result === undefined ? known.message : CAPPED_MESSAGE;
        return { kind: known.kind, message: message, retryable: known.retryable === true };
    }
    const rejected = asZodError(err);
    if (rejected !== undefined) {
        // The MODEL's own mistake, and the one failure it can fix unaided - so
        // it must not arrive as `internal`, which reads as "the server broke"
        // and invites an identical retry. zod's formatter names the field and
        // what was expected; the raw `issues` array is JSON a model has to
        // decode before it can act on.
        return {
            kind: 'invalid_argument',
            message: rejectionMessage(rejected),
            retryable: false,
        };
    }
    return { kind: 'internal', message: err instanceof Error ? err.message : String(err) };
}

// zod reports an array argument one issue per bad element, so listing every issue turned
// a megabyte of numbers passed as `ips` into ~37 MB of error text. The first few say as much.
const ISSUES_LISTED = 10;

function rejectionMessage(rejected: z.ZodError): string {
    const listed = z.prettifyError({ issues: rejected.issues.slice(0, ISSUES_LISTED) });
    const unlisted = rejected.issues.length - ISSUES_LISTED;
    if (unlisted <= 0) {
        return listed;
    }
    return `${listed}\n... and ${unlisted} more ${unlisted === 1 ? 'issue' : 'issues'}`;
}

/**
 * Recognizes a `VPNDetectionError` by SHAPE, not by `instanceof`, its `CappedAnswerError`
 * subclass included, which names itself.
 *
 * This package and whatever mounts it can each end up with their own copy of the
 * `vpndetection` module - the hosted service depends on both - and two copies of
 * one class are two identities, so `instanceof` silently returns false and every
 * upstream failure degrades to a generic `internal`. A caller then sees "internal"
 * for what was really `unauthorized`, and loses the `retryable` flag that decides
 * whether trying again is worth anything.
 */
function asClientError(err: unknown): ClientError | undefined {
    if (err === null || typeof err !== 'object') {
        return undefined;
    }
    const e = err as Partial<ClientError> & { name?: unknown };
    if (typeof e.name !== 'string' || !CLIENT_ERROR_NAMES.has(e.name) || typeof e.kind !== 'string') {
        return undefined;
    }
    return e as ClientError;
}

const CLIENT_ERROR_NAMES = new Set(['VPNDetectionError', 'CappedAnswerError']);

interface ClientError {
    kind: string;
    message: string;
    status?: number;
    retryable?: boolean;
    /** The answer a capped lookup carries: `quota_exceeded`, the basics, `cap_reached` true. */
    result?: Result;
}

/**
 * Recognizes a `ZodError` by SHAPE, for the same reason `asClientError` does.
 *
 * zod resolves per package here, so `instanceof` would miss a copy thrown by a
 * different one and fall back to exactly the `internal` this exists to replace.
 */
function asZodError(err: unknown): z.ZodError | undefined {
    if (err === null || typeof err !== 'object') {
        return undefined;
    }
    const e = err as { name?: unknown; issues?: unknown };
    if (e.name !== 'ZodError' || !Array.isArray(e.issues)) {
        return undefined;
    }
    return err as z.ZodError;
}

// One zod declaration yields both the published schema and the runtime parse, so
// a cap advertised to a client is the same cap the handler enforces.
function jsonSchema(schema: z.ZodType): Tool['inputSchema'] {
    const out = z.toJSONSchema(schema, { io: 'input' }) as Record<string, unknown>;
    delete out['$schema'];
    return { ...out, type: 'object' } as Tool['inputSchema'];
}

function objectSchema(properties: Record<string, unknown>, required: string[]): Tool['outputSchema'] {
    return {
        type: 'object',
        properties: properties,
        required: required,
    } as Tool['outputSchema'];
}
