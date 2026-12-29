# [<img src="https://s3.vpndetection.io/vpndetection-public/brand/mark.svg" alt="VPNDetection" height="28"/>](https://vpndetection.io/?utm_source=readme&utm_medium=referral&utm_campaign=mcp) VPNDetection MCP Server

[![npm](https://img.shields.io/npm/v/vpndetection-mcp.svg)](https://www.npmjs.com/package/vpndetection-mcp)
[![license](https://img.shields.io/npm/l/vpndetection-mcp.svg)](LICENSE)

Let an assistant answer whether an IP address is a VPN: a hosted or local MCP server with read-only tools for addresses, whole files of them, and databases. It's the official [Model Context Protocol](https://modelcontextprotocol.io) server of [VPNDetection](https://vpndetection.io/?utm_source=readme&utm_medium=referral&utm_campaign=mcp).

## Getting Started

```text
https://mcp.vpndetection.io/mcp
```

Give your MCP client that address and sign in when it opens the browser. If you have no VPNDetection account, make one on the way, with no card. Pick the API key it may use (a free one will do), then ask it something you'd ask about a visitor:

> 162.120.218.42 wants to open an account with us. What is it, and would you let them in?

It should tell you that this is VPN by Google, a privacy relay whose users don't choose where they appear, and that you can let them in. If it saw the word VPN and turned them away, [give it a rule](#tell-an-agent-what-to-do-with-the-answer).

Some assistants have a shorter way in, and a docs page of their own with what can go wrong.

### Claude and Claude Code

Add VPNDetection from [Claude's directory](https://claude.ai/directory/vpndetection). To add the address above by hand, make it a custom connector and leave **Sign-in method** on **OAuth** with **Claude's OAuth client (CIMD)**. Claude Code has a plugin, which brings four skills along with the server:

```console
/plugin marketplace add vpndetection-io/claude-plugin
/plugin install vpndetection@vpndetection
```

[More on Claude](https://docs.vpndetection.io/integrations/claude?utm_source=readme&utm_medium=referral&utm_campaign=mcp).

### ChatGPT and Codex

Both take it from [one listing in OpenAI's plugin directory](https://chatgpt.com/plugins/plugin_asdk_app_6accd4f290588191a74086b26d749253). In a terminal, Codex installs it like this:

```console
codex plugin marketplace add vpndetection-io/openai-plugin
codex plugin add vpndetection@vpndetection
codex mcp login vpndetection
```

[More on ChatGPT](https://docs.vpndetection.io/integrations/chatgpt?utm_source=readme&utm_medium=referral&utm_campaign=mcp) and [on Codex](https://docs.vpndetection.io/integrations/codex?utm_source=readme&utm_medium=referral&utm_campaign=mcp).

### Gemini CLI

```console
gemini extensions install https://github.com/vpndetection-io/mcp
```

It asks for a key and [ignores the one your shell exports](https://docs.vpndetection.io/integrations/gemini-cli?utm_source=readme&utm_medium=referral&utm_campaign=mcp).

### A client with a configuration file

Most take this shape, though some call the parts by other names:

```json
{
  "mcpServers": {
    "vpndetection": {
      "type": "http",
      "url": "https://mcp.vpndetection.io/mcp"
    }
  }
}
```

A client that can't sign in sends a key with each request instead, as the header `Authorization: Bearer YOUR_API_KEY`. That goes for an API that calls the server for you as well, such as OpenAI's Responses API, where the key is the `mcp` tool's `authorization`.

### On your own machine

Seven of the tools run from npm, with Node.js 22 or newer:

```json
{
  "mcpServers": {
    "vpndetection": {
      "command": "npx",
      "args": ["-y", "vpndetection-mcp"],
      "env": { "VPNDETECTION_API_KEY": "YOUR_API_KEY" }
    }
  }
}
```

The key comes from [the console](https://app.vpndetection.io/api/keys?utm_source=readme&utm_medium=referral&utm_campaign=mcp) and stands in that file as you typed it, so keep the file out of git. Use this one when your client can't connect to a server on the web, or when you'd rather have the calls go straight from your machine to our API. `VPNDETECTION_BASE_URL` points it at another host, for a network that only reaches us through a proxy of its own.

## What your assistant is told

You can see it for yourself, and find out whether your key gets through, without any client:

```bash
curl -s https://mcp.vpndetection.io/mcp \
    -H "Authorization: Bearer $VPNDETECTION_API_KEY" \
    -H "Content-Type: application/json" \
    -H "Accept: application/json, text/event-stream" \
    -d '{"jsonrpc": "2.0", "id": 1, "method": "tools/call",
         "params": {"name": "lookup_ip", "arguments": {"ip": "162.120.218.42"}}}' |
    jq '.result.structuredContent'
```

On a free key, and shortened where you see dots:

```json
{
  "coverage": {
    "note": "The fields in not_included were not returned, because this API key's plan does not include them; ...",
    "included": ["ip", "is_bogon", "is_vpn", "is_relay", "is_tor", "..."],
    "not_included": ["is_hosting", "is_cdn", "is_bot", "is_resproxy", "location.city", "..."]
  },
  "result": {
    "ip": "162.120.218.42",
    "is_bogon": false,
    "is_vpn": false,
    "is_relay": true,
    "is_tor": false,
    "is_anycast": false,
    "relay": {
      "provider": "google_vpn",
      "provider_name": "VPN by Google",
      "confidence": "high",
      "last_seen": "2026-12-22"
    },
    "...": "..."
  }
}
```

`coverage` is why you'd use this server rather than let an agent fetch our API by itself. The API leaves out a field that your plan doesn't answer, and to a model reading bare JSON, a missing `is_hosting` looks a lot like a no. Here the answer lists what wasn't checked, and the note forbids taking it for one. It comes ahead of the answer, because an assistant may only see the start of a long one. When a field came back without one of its details, that's listed too: `location.city` means you got the country but not the city.

## Nine tools, all of which only read

| Tool | Ask it | Worth knowing |
| --- | --- | --- |
| `lookup_ip` | what is behind one address | pass the visitor's `user_agent`, and a plan that includes the verdict says whether that crawler is real |
| `lookup_ips` | which of a list are flagged, and as what | counts first and [a row each](#long-lists-and-lost-answers); takes a paid plan, though a free key gets up to ten addresses, one at a time |
| `check_file` | the same for a file: a sign-up export, an access log | only on the server we host. The file comes back as a CSV with our columns after yours. Up to 10 MB and 10,000 addresses |
| `lookup_provider` | how many addresses Mullvad has, and where | only on the server we host, for VPN and relay services |
| `my_entitlement` | which plan this key is on, and what is left of the quota | `hard_limit` is where lookups stop. When it's null they don't, since overage is on with no cap |
| `list_databases` | what we publish as files, and which of them you're licensed for | the other database tools take the `id` under `versions` (`tor_ip_v1`), not the `base` |
| `database_metadata` | a file's columns, sample rows, size and build date | answers for every database, licensed or not |
| `database_checksum` | the digests of a file, to check a copy you have | needs a license for that database |
| `list_downloads` | why last night's download failed | newest first, 200 at most, refusals too |

Claude and ChatGPT draw a checked list in the chat, to open, filter by kind and save. We delete a file once it's read, and the result within two days.

It gives an AI agent every flag that its key's plan answers. Some say what a visitor hides behind: a VPN, a Tor node, a residential, datacenter, mobile or public proxy, an ISP proxy, a privacy relay or web gateway. The rest say what else the address is or runs: a hosting provider, a CDN, a crawler or other bot, anycast, a mobile carrier's or satellite operator's network, an SSH, mail or web server, an open DNS resolver or a BitTorrent client. A free key answers VPN, Tor, relay and anycast, and [a paid plan](https://vpndetection.io/pricing?utm_source=readme&utm_medium=referral&utm_campaign=mcp) more of them.

The database tools ask for a key with the **Download databases** permission, which your organization's first key has. None of them downloads: the files run to gigabytes, and a conversation is no place for one. Take [the command line](https://docs.vpndetection.io/integrations/cli?utm_source=readme&utm_medium=referral&utm_campaign=mcp) for that.

Nor is there a tool for "my own address", though all our libraries have the call. On the hosted server the question often comes from Claude's or OpenAI's machines, so the assistant would describe one of those and tell you it was you.

## Tell an agent what to do with the answer

An assistant that chats can leave the decision to you. One that sorts sign-ups or answers tickets by itself needs yours in its instructions, in this order:

```text
Before you act on an account, look its address up with VPNDetection.
1. If you get an error instead of an answer, nobody was checked. Let the person through and say so in your note.
2. is_relay is true: allow, whatever else the answer says. These are iPhone users and people at work.
3. is_tor is true: refuse, and tell them how to reach support.
4. is_vpn is true: ask for an email code. Never refuse for a VPN alone.
5. Anything else: allow. Name the fields in coverage.not_included that matter here as "not checked", never as "no".
```

Change 3 and 4 to suit [what is at stake](https://docs.vpndetection.io/guides?utm_source=readme&utm_medium=referral&utm_campaign=mcp). The tools can't refuse anybody, but your agent may be able to. Start with **record** for everybody: let it write down what it would have done, and let it act alone once you've read a week of those notes.

## Skills

Six come with the server, for an assistant that takes skills over MCP: checking addresses, reviewing an export or a log, blocking VPN sign-ups in your app, adding VPNDetection to one, the database files, and analyzing a database. They're the ones in [`skills/`](skills).

## Long lists and lost answers

Each address counts against your organization's quota, the same one your sign-up form uses. An answer on the largest plan runs to about 3 KB of JSON, and an assistant gives up on a long page of those, so `lookup_ips` sends totals and a row for each address:

```json
{
  "coverage": { "...": "..." },
  "checked": 60,
  "flagged": 9,
  "unanswered": 0,
  "counts": { "hosting": 5, "vpn": 3, "tor": 1 },
  "counts_overlapping": { "hosting": 8, "vpn": 3, "tor": 1 },
  "shared": { "ranges": [["146.70.116.0/24", 3]], "...": "..." },
  "columns": ["ip", "country", "asn", "network", "kinds", "provider", "also"],
  "rows": [["146.70.116.130", "AT", 9009, "M247 Europe SRL", "vpn+hosting", "Mullvad", ""], "..."]
}
```

`counts` has each address once, under its most telling kind. A VPN is usually on a hosting network too, and `counts_overlapping` has it under both. The rows stop at 250, though the counts don't, and `detail: "rows"` lists every one. For everything we know about a few of them, ask again with `detail: "full"`.

A failed lookup comes back as an error, with `retryable` to say whether another try makes sense:

```json
{
  "error": {
    "kind": "quota_exceeded",
    "message": "this organization's quota is used until it resets; ...",
    "retryable": false
  }
}
```

In `lookup_ips`, addresses that failed count as `unanswered`, `errors` groups them by reason, and the others are answered as usual. `unauthorized` means the key is wrong or revoked or, from a database tool, that it lacks the permission.

To end an assistant's access, [disconnect it in the console](https://docs.vpndetection.io/integrations/ai-assistants?utm_source=readme&utm_medium=referral&utm_campaign=mcp#end-its-access). A key you pasted yourself has to be revoked.

If you're building a client: the hosted server speaks Streamable HTTP, protocol versions 2025-11-25 and 2026-07-28, and keeps no session. Without a key it answers `401`, and the `WWW-Authenticate` header says where the sign-in is described. Your client can bring a client ID metadata document or register itself, with PKCE either way.

## Other Libraries

There are official VPNDetection client libraries available for many languages including PHP, Python, Go, Java, Ruby, and many popular frameworks such as Django, Rails, and Laravel. See our GitHub at https://github.com/vpndetection-io for more.

## About VPNDetection

VPN Detection API: Accurate anonymity detection identifying VPNs, residential proxies, hosting servers, Tor nodes, CDNs, relays and more.

[<picture><source media="(prefers-color-scheme: dark)" srcset="https://s3.vpndetection.io/vpndetection-public/brand/logo-dark.svg"><img src="https://s3.vpndetection.io/vpndetection-public/brand/logo.svg" alt="VPNDetection" height="40"/></picture>](https://vpndetection.io/?utm_source=readme&utm_medium=referral&utm_campaign=mcp)

## License

This project is licensed under the [MIT License](LICENSE).
