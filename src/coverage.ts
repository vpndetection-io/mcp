import type { Result } from 'vpndetection';

import { LOOKUP_DETAIL_MEMBERS, LOOKUP_GATED_MEMBERS, LOOKUP_MEMBERS } from './schema.gen.js';

/**
 * What a lookup result did and did not cover.
 *
 * The API's contract is that a missing member means "not in this plan", never
 * "we checked and found nothing". A model reading a served body cannot tell the
 * two apart and will report an absent `is_tor` as a negative finding, so every
 * result carries this alongside it.
 */
export interface Coverage {
    /** Members the API returned, so they were actually checked. */
    included: string[];
    /** Members this plan does not buy, `location.city` naming one inside a served object. Absent, not false. */
    not_included: string[];
    note: string;
}

// Where a caller learns which plan answers a field, never a plan's name or figures.
const PRICING_URL = 'https://vpndetection.io/pricing';

const NOTE_PARTIAL = 'The fields in not_included were not returned, because this API key\'s plan does '
    + `not include them; a higher paid plan does (${PRICING_URL}). Their absence is not a negative `
    + 'result: the address was never checked '
    + 'against those datasets. Do not state or imply that the address is not hosting, a relay, Tor, '
    + 'a CDN or a proxy, or that a detail of its location, network or VPN is unknown, on the basis of '
    + 'a field missing from this result.';

// The basics a capped lookup's error carries, unreached since the API refuses a spent quota with a 429
// (2026-12-04) but kept while the SDK raises on one whose `cap_reached` is true. It names no figure or plan.
const NOTE_CAPPED = 'This organization\'s quota is used up, so this answer has the basics '
    + 'and the fields in not_included were not returned. Their absence is not a negative result: the '
    + 'address was never checked against those datasets. Do not state or imply that the address is not '
    + 'a VPN, hosting, a CDN or a proxy on the basis of a field missing from this answer.';

const NOTE_FULL = 'This plan covers every dataset the API serves, so every field was checked. A '
    + 'false flag here is a real negative result.';

const NOTE_BOGON = 'This is a private, reserved or otherwise non-routable address. It was answered '
    + 'locally without calling the API, so every flag is false by definition rather than by lookup, '
    + 'and it did not count against the organization\'s quota.';

const NOTE_UNKNOWN = 'No served answer was available to derive coverage from, so this batch says '
    + 'nothing about which datasets the plan covers.';

const NOTE_MIXED = 'The answers in this batch do not all carry the same fields. These lists are the '
    + 'narrowest answer\'s, with whatever another answer\'s own objects lack.';

/**
 * The answer in the names the API publishes, which is what a model has read the
 * docs in and what this server's `outputSchema` declares: the client SDK's `raw`.
 * A served answer is the API's body, its `is_bogon` included, and a bogon the SDK
 * answered locally is the documented bogon shape in the same names - every flag
 * present and false but `is_bogon`, every detail object present and empty, and the
 * location, AS, company and abuse contact with every member empty, zero or false.
 */
export function wireBody(result: Result): Record<string, unknown> {
    return result.raw as unknown as Record<string, unknown>;
}

/**
 * Derives coverage from the result body alone, plus any query-parameter members
 * (`user_agent`) that the lookup actually sent.
 *
 * Deliberately no tier table: the members are read from the pinned spec and the
 * absent ones are whatever the API left out, so a dataset added to the API
 * starts appearing here as soon as `scripts/download-spec.sh` is re-run. The
 * caller's tier is never named, because the plan's identity is not the useful
 * fact - what it failed to check is.
 */
export function coverageOf(body: Record<string, unknown>, asked: readonly string[] = []): Coverage {
    const { included, gated, details } = listsOf(body);
    const bogon = body['is_bogon'] === true;
    const requested = bogon ? [] : [...new Set(asked)];
    const askedPresent = requested.filter((m) => Object.hasOwn(body, m) && !included.includes(m));
    const askedMissing = requested.filter((m) => !Object.hasOwn(body, m) && !gated.includes(m));
    const allIncluded = [...included, ...askedPresent];
    const notIncluded = [...gated, ...details, ...askedMissing];
    const note = bogon ? NOTE_BOGON : noteFor(notIncluded, body['cap_reached'] === true);
    return { note: note, included: allIncluded, not_included: notIncluded };
}

/**
 * One coverage for a whole batch, taken from its narrowest served answer.
 *
 * A bogon is answered locally in the full shape, so reading coverage off one
 * would report every dataset as covered whatever the plan actually buys. Errors
 * carry no shape at all. With neither available there is nothing honest to say,
 * which is what `NOTE_UNKNOWN` says. A capped answer is its address's error, never
 * one of these. Should served answers still differ, reading the widest one would call
 * every field checked, so the narrowest one speaks for the batch and `NOTE_MIXED` says
 * the answers differ. What an object lacks is joined across the batch instead: only a
 * VPN's answer can lack `vpn.confidence`, so there two answers of one plan differ.
 *
 * `failed` counts the addresses answered with an error. The note opens with it, or
 * "every field was checked" would stand for addresses that never were. `asked` aligns
 * with `bodies`, naming query-parameter members (`user_agent`) sent for each entry.
 */
export function batchCoverage(
    bodies: Record<string, unknown>[],
    failed = 0,
    asked: readonly (readonly string[])[] = [],
): Coverage {
    const coverage = servedCoverage(bodies, asked);
    if (failed === 0) {
        return coverage;
    }
    const unanswered = `No answer for ${failed} of the ${bodies.length + failed} addresses in this batch. Nothing was `
        + 'checked for them, and what follows is about the others.';
    return { ...coverage, note: `${unanswered} ${coverage.note}` };
}

function servedCoverage(bodies: Record<string, unknown>[], asked: readonly (readonly string[])[]): Coverage {
    const answered = bodies.flatMap((b, i) => (
        b['is_bogon'] === true ? [] : [{ body: b, lists: listsOf(b), asked: asked[i] ?? [] }]
    ));
    if (answered.length === 0) {
        return { note: NOTE_UNKNOWN, included: [], not_included: [] };
    }
    const { included: baseIncluded, gated } = answered.map((a) => a.lists)
        .reduce((a, b) => (b.gated.length > a.gated.length ? b : a));
    // An object the narrowest answer lacks whole is named whole already.
    const details = [...new Set(answered.flatMap((a) => a.lists.details))]
        .filter((path) => !gated.includes(outerOf(path)));
    // A query-parameter member (`user_agent`) is expected only on the entries that sent one.
    const askedMembers = [...new Set(answered.flatMap((a) => a.asked))];
    const askedMissing = askedMembers.filter((m) => !gated.includes(m)
        && answered.some((a) => a.asked.includes(m) && !Object.hasOwn(a.body, m)));
    const askedPresent = askedMembers.filter((m) => !askedMissing.includes(m) && !baseIncluded.includes(m));
    const included = [...baseIncluded, ...askedPresent];
    const notIncluded = [...gated, ...details, ...askedMissing];
    const note = noteFor(notIncluded, false);
    const alike = answered.every((a) => a.lists.gated.length === gated.length
        && !details.some((path) => serves(a.body, path))
        && !askedMissing.some((m) => a.asked.includes(m) && Object.hasOwn(a.body, m)));
    return { note: alike ? note : `${NOTE_MIXED} ${note}`, included: included, not_included: notIncluded };
}

interface Lists {
    included: string[];
    /** The gated members the answer lacks whole. */
    gated: string[];
    /** What its populated objects lack, by path. */
    details: string[];
}

function listsOf(body: Record<string, unknown>): Lists {
    return {
        included: LOOKUP_MEMBERS.filter((m) => m in body),
        gated: LOOKUP_GATED_MEMBERS.filter((m) => !(m in body)),
        details: Object.entries(LOOKUP_DETAIL_MEMBERS).flatMap(([outer, inner]) => {
            // `{}` is a detail object's answer under a false flag, on every plan.
            if (Object.keys(membersOf(body, outer)).length === 0) {
                return [];
            }
            return inner.map((m) => `${outer}.${m}`).filter((path) => !serves(body, path));
        }),
    };
}

/** Whether an answer carries a member named by path, `location.city` being `city` inside `location`. */
function serves(body: Record<string, unknown>, path: string): boolean {
    const outer = outerOf(path);
    return Object.hasOwn(membersOf(body, outer), path.slice(outer.length + 1));
}

function membersOf(body: Record<string, unknown>, outer: string): object {
    const value = body[outer];
    return value !== null && typeof value === 'object' ? value : {};
}

function outerOf(path: string): string {
    return path.slice(0, path.indexOf('.'));
}

function noteFor(notIncluded: string[], capped: boolean): string {
    if (notIncluded.length === 0) {
        return NOTE_FULL;
    }
    return capped ? NOTE_CAPPED : NOTE_PARTIAL;
}

export const COVERAGE_SCHEMA = {
    type: 'object',
    description: 'Which datasets this result covered. Read `note` before interpreting any absent field.',
    properties: {
        included: { type: 'array', items: { type: 'string' } },
        not_included: { type: 'array', items: { type: 'string' } },
        note: { type: 'string' },
    },
    required: ['included', 'not_included', 'note'],
} as const;
