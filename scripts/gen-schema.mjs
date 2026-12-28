// Emits src/schema.gen.ts from the pinned OpenAPI spec.
//
// Two things come out of it, and both exist so that no copy of the tier ladder
// is ever written down here. The MEMBER list is what a coverage note is derived
// from: a result's absent members are the spec's members minus the ones served,
// so a dataset added to the API appears in the note as soon as the spec is
// refreshed. The output SCHEMAS are what MCP clients validate against.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const spec = JSON.parse(readFileSync(resolve(root, 'spec/openapi.json'), 'utf8'));

const schema = (name) => openVocabularies(toJsonSchema(spec, spec.components.schemas[name]));

// How the spec says a list in an answer is closed, in its own words.
const CLOSED_LIST = /\bare all there will be\b/;

const lookup = schema('LookupResponse');

// Members that mark an answer rather than report on a dataset. `cap_reached` said whether
// an answer to a key had every field, and the spec keeps it, deprecated, though no answer
// has it now. So it is neither something a plan covers nor something whose absence means
// anything: it stays out of every coverage list. Checked against the spec, so a rename there
// fails this script rather than quietly turning the marker into a dataset.
const markers = ['cap_reached'];
for (const m of markers) {
    if (!(m in lookup.properties)) {
        throw new Error(`${m} is no longer a LookupResponse member: update the markers list`);
    }
}

// A member named for one of the lookup's own query parameters (`user_agent`) answers
// that parameter, not the plan, and is absent when none was sent: like a marker, it is in
// no coverage list.
const echoes = queryParams('/{ip}').filter((m) => m in lookup.properties);
const members = Object.keys(lookup.properties).filter((m) => !markers.includes(m) && !echoes.includes(m));

// The spec's required members (`ip`) are served on every answer, so they can never be
// part of an absence note.
const gated = members.filter((m) => !(lookup.required ?? []).includes(m));

// Members of a shared detail schema that one of its objects never has, on any plan. How an address
// matched is said of a residential or mobile proxy alone. Declared under `dcproxy` too, it would be
// named as what the plan left out of every datacenter proxy's answer. Checked against the spec, as
// the markers are.
const neverServed = { dcproxy: ['match'] };
for (const [outer, inner] of Object.entries(neverServed)) {
    for (const m of inner) {
        if (!(m in lookup.properties[outer].properties)) {
            throw new Error(`the spec declares no ${outer}.${m}: update the neverServed list`);
        }
        delete lookup.properties[outer].properties[m];
    }
}

const details = detailMembers(lookup, members);

// The one list the spec closes. Reworded there, it would open here with every check still green.
const entitlement = schema('Entitlement');
if (!Array.isArray(entitlement.properties.plan.properties.tier.enum)) {
    throw new Error('the spec closes no plan.tier in the words CLOSED_LIST reads: update it');
}

const downloadsLimit = queryParam('/api/v1/database/downloads', 'limit');

const out = `${banner()}

export const LOOKUP_MEMBERS: readonly string[] = [
${members.map((m) => `    '${m}',`).join('\n')}
];

export const LOOKUP_GATED_MEMBERS: readonly string[] = [
${gated.map((m) => `    '${m}',`).join('\n')}
];

export const LOOKUP_DETAIL_MEMBERS: Readonly<Record<string, readonly string[]>> = ${ts(details)};

export const SPEC_VERSION = '${spec.info.version}';

/** The most history rows \`list_downloads\` may ask for. The API clamps to the same. */
export const DOWNLOADS_LIMIT = ${numeric(downloadsLimit, 'maximum')};

/** The fewest it may ask for. */
export const DOWNLOADS_LIMIT_MIN = ${numeric(downloadsLimit, 'minimum')};

/** What the API returns when \`list_downloads\` names no limit. */
export const DOWNLOADS_LIMIT_DEFAULT = ${numeric(downloadsLimit, 'default')};

// Matches the shape the MCP Tool type wants for inputSchema/outputSchema, so a
// generated schema can be handed straight to a tool definition.
export interface ObjectSchema {
    type: 'object';
    properties?: Record<string, object>;
    required?: string[];
    [k: string]: unknown;
}

export const LOOKUP_RESULT_SCHEMA: ObjectSchema = ${ts(lookup)};

export const DATABASE_SCHEMA: ObjectSchema = ${ts(schema('Database'))};

export const DATABASE_METADATA_SCHEMA: ObjectSchema = ${ts(schema('DatabaseMetadata'))};

export const DB_CHECKSUMS_SCHEMA: ObjectSchema = ${ts(schema('DbChecksums'))};

export const DOWNLOAD_SCHEMA: ObjectSchema = ${ts(schema('Download'))};

export const ENTITLEMENT_SCHEMA: ObjectSchema = ${ts(entitlement)};
`;

writeFileSync(resolve(root, 'src/schema.gen.ts'), out);
console.log(`src/schema.gen.ts  (spec ${spec.info.version}, ${members.length} lookup members)`);

// Rewrites a spec schema into the JSON Schema an MCP client validates tool
// output with, which is not the dialect the spec is written in.
//
// Every $ref is inlined: that validator has no document to resolve a local $ref
// against, so a schema carrying one would fail validation rather than skip it.
//
// OpenAPI 3.0's `nullable: true` becomes a `null` member of `type`. JSON Schema
// has no `nullable` keyword, so a validator that follows it ignores the keyword
// and rejects every null the API serves - the Python MCP SDK's does. Ajv, which
// the TS SDK and this repo's tests use, honors `nullable` as an OpenAPI
// extension, so no TS client can see the difference.
function toJsonSchema(doc, node, seen = new Set()) {
    if (node === null || typeof node !== 'object') {
        return node;
    }
    if (Array.isArray(node)) {
        return node.map((n) => toJsonSchema(doc, n, seen));
    }
    if (typeof node.$ref === 'string') {
        if (seen.has(node.$ref)) {
            throw new Error(`circular $ref: ${node.$ref}`);
        }
        const path = node.$ref.replace(/^#\//, '').split('/');
        let target = doc;
        for (const p of path) {
            target = target[p];
        }
        if (target === undefined) {
            throw new Error(`unresolvable $ref: ${node.$ref}`);
        }
        return toJsonSchema(doc, target, new Set([...seen, node.$ref]));
    }
    const out = {};
    for (const [k, v] of Object.entries(node)) {
        if (k === 'example' || k === 'examples') {
            continue;
        }
        if (k === 'nullable' && typeof v === 'boolean') {
            continue;
        }
        out[k] = toJsonSchema(doc, v, seen);
    }
    if (node.nullable === true) {
        // Only `type` widens. OpenAPI 3.0.3 leaves every other constraint as
        // written, so an enum admits null only where it lists null itself.
        if (typeof node.type !== 'string') {
            throw new Error(`nullable with no single type to widen: ${JSON.stringify(node)}`);
        }
        out.type = [node.type, 'null'];
    }
    return flattenSingleAllOf(out);
}

// The spec wraps each detail member as `allOf: [$ref]` purely to hang a
// per-member description off a shared schema. Once the $ref is inlined the
// wrapper is noise, and it hides the member's `type` one level down - which is
// how a reader ends up thinking the member has no type at all. The member's own
// description wins, since it is the more specific one.
function flattenSingleAllOf(node) {
    if (!Array.isArray(node.allOf) || node.allOf.length !== 1) {
        return node;
    }
    const { allOf, ...rest } = node;
    return { ...allOf[0], ...rest };
}

// A list in an answer is the API's to extend, and an `enum` makes every validating
// client refuse the whole answer once it does. So a list stays an `enum` only where the
// spec says its values are all there will be (a plan's tier); every other one names today's values
// in its description. Runs after the translation, to read a flattened member's own.
function openVocabularies(node) {
    if (node === null || typeof node !== 'object') {
        return node;
    }
    if (Array.isArray(node)) {
        return node.map(openVocabularies);
    }
    const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, openVocabularies(v)]));
    if (!Array.isArray(node.enum) || CLOSED_LIST.test(node.description ?? '')) {
        return out;
    }
    if (node.type === undefined) {
        throw new Error(`an enum with no type to keep once it opens: ${JSON.stringify(node)}`);
    }
    const { enum: values, ...open } = out;
    const known = values.filter((v) => v !== null).map((v) => `\`${v}\``).join(', ');
    const said = `Known values: ${known}; the API may add more.`;
    return {
        ...open,
        description: open.description === undefined ? said : `${open.description.trimEnd()} ${said}`,
    };
}

// The members of each object of an answer, so that one a plan leaves out of a populated object
// (a location's city, a VPN's confidence) is told from the object it was served in. An object's
// own `required` cannot say which: a detail object requires nothing, since `{}` answers a false
// flag. It holds only while every other member of a populated object is always there, which the
// API promises of an address. A deprecated member's absence says nothing a caller should act on.
function detailMembers(answer, named) {
    const objects = Object.entries(answer.properties).filter(([m, node]) => named.includes(m)
        && node.deprecated !== true && node.type === 'object' && node.properties !== undefined);
    return Object.fromEntries(objects.map(([m, node]) => [m,
        Object.keys(node.properties).filter((p) => node.properties[p].deprecated !== true)]));
}

// The bounds the API enforces on one query parameter, read off the spec rather
// than restated in the manifest. Each reaches a tool description and its runtime
// check by re-pinning the spec, the same contract the output schemas have. The
// DEFAULT is the copy that misleads soonest: it is stated in prose a model
// reads, and nothing rejects it once the API moves off it.
function queryParam(path, name) {
    const params = spec.paths[path]?.get?.parameters ?? [];
    const param = params.find((q) => q.name === name && q.in === 'query');
    if (param?.schema === undefined) {
        throw new Error(`spec has no query parameter ?${name} on GET ${path}`);
    }
    return { path: path, name: name, schema: param.schema };
}

// The names of every query parameter GET `path` takes. Throws on a missing
// operation, so a moved lookup fails this script rather than emptying the list.
function queryParams(path) {
    const operation = spec.paths[path]?.get;
    if (operation === undefined) {
        throw new Error(`spec has no GET ${path}`);
    }
    return (operation.parameters ?? []).filter((q) => q.in === 'query').map((q) => q.name);
}

function numeric(param, field) {
    const value = param.schema[field];
    if (typeof value !== 'number') {
        throw new Error(`spec has no numeric ${field} for GET ${param.path} ?${param.name}`);
    }
    return value;
}

function ts(node) {
    return JSON.stringify(node, null, 4);
}

function banner() {
    return '// Code generated by scripts/gen-schema.mjs from spec/openapi.json. DO NOT EDIT.';
}
