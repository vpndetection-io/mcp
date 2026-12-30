/**
 * What the server says of itself as an assistant connects. An assistant that loads tools on demand reads this
 * and their names alone, and some read its first 512 characters alone, so what the tools are for comes first.
 */
export const INSTRUCTIONS = 'VPNDetection says what is behind an IP address: a VPN, a residential, datacenter, ISP, '
    + 'mobile or public proxy, Tor, a privacy relay, a hosting provider, a CDN or a bot, and which one. Use it when '
    + 'someone gives you an IP address, a log, or a sign-up, login or order export and asks who is hiding their '
    + 'address, or what looks like fraud or abuse. These change by the day, so look them up rather than recalling '
    + 'them. For several addresses, call `lookup_ips` once with all of them.\n\n'
    + 'A field the plan leaves out is missing from an answer, never false: `coverage` comes first in each lookup '
    + 'and says what was not checked. Answers to lists are short, and `detail: "full"` gives the whole of a few. '
    + 'Asking again about an address can count against the quota again. '
    + 'The database tools describe the downloadable databases and what the organization licenses; no tool '
    + 'downloads one.';
