# Changelog

What each release changed for you, newest first. Each line is a commit's summary, linked to its full description and diff. Releases before 5.3.4 are described by their release commits.

## 8.1.4 - 2027-01-02

### Fixes

- Skills: keep free-plan details open in review-traffic and escape logged paths ([`c0cae25`](https://github.com/vpndetection-io/mcp/commit/c0cae254cf599900a90637acc0c74cccd9a4919e))
- Skills: refuse skipped Django/Rails sign-ups and tighten paid-plan wording ([`33ce00c`](https://github.com/vpndetection-io/mcp/commit/33ce00ca2dca95bc7ef2ae13e1f65a3fcaf333b2))
- Report user_agent in coverage when a lookup sends one ([`b3156da`](https://github.com/vpndetection-io/mcp/commit/b3156da40021498237fe0c1d479b36dc928b2742))
- Re-pin spec 2027.01.01.3 ([`e52eaa8`](https://github.com/vpndetection-io/mcp/commit/e52eaa806f4472478e68be6b405cb5f4b4b9680f))

## 8.1.3 - 2027-01-01

### Fixes

- Skills: anchor Django/Rails signup patterns and scope existing Next.js proxy ([`cdb31da`](https://github.com/vpndetection-io/mcp/commit/cdb31dafaa6bded929bf9316944d6be5e1b5eba0))
- Skills: fix list relay caveats, DNS full-result note, and CC BY-SA 4.0 terms ([`0a20996`](https://github.com/vpndetection-io/mcp/commit/0a209963847c232ace82ec835bd82fa9603390e9))
- Skills: update block-vpn-signups with Route Handler, proxy and framework fixes ([`b9784c6`](https://github.com/vpndetection-io/mcp/commit/b9784c6018b1d545f0dd8e77f891e26cb9790c07))
- Re-pin spec 2027.01.01 ([`422a2e0`](https://github.com/vpndetection-io/mcp/commit/422a2e04e7cfe842da8b5999ba5be08aa1a4ef42))

## 8.1.2 - 2026-12-31

### Fixes

- Skills: decode Next.js sign-up path, refuse skipped lookups, and note proxy body limit ([`414ebca`](https://github.com/vpndetection-io/mcp/commit/414ebca74b6a9270a94367e25e041b3b61ec788b))
- Skills: harden Next.js proxy matcher, qualify partial relay counts, and clarify DNS and CC BY-SA ([`d1435f1`](https://github.com/vpndetection-io/mcp/commit/d1435f171014515273a89cdb50968a0eab36e657))
- Describe is_dns_resolver as a DNS server rather than an open resolver ([`3ce1c10`](https://github.com/vpndetection-io/mcp/commit/3ce1c1088496c3524e33e962a8047756b28778b1))
- Re-pin spec 2026.12.31 ([`855d1dc`](https://github.com/vpndetection-io/mcp/commit/855d1dc4428d4c6577fcf4a01c2cd55e63f8b54a))

## 8.1.1 - 2026-12-30

### Fixes

- Skills: a proxy matcher that covers every sign-up page, and three edges of reading an answer ([`a6b290e`](https://github.com/vpndetection-io/mcp/commit/a6b290e3122a813070a6e0e8dc20d48098f8b87c))
- Skills: count relays apart, and say that a null hard limit never stops answers ([`52168dd`](https://github.com/vpndetection-io/mcp/commit/52168dd492f13ea3625fc39176fae76006f37c61))

## 8.1.0 - 2026-12-29

### Features

- A list also counts each address under every kind it is ([`a8bd2af`](https://github.com/vpndetection-io/mcp/commit/a8bd2afdfea123b02106e27f466be03fee332800))

### Fixes

- An ISP proxy's likely operator reads as likely, and counts as one with the sure ones ([`08dbcd8`](https://github.com/vpndetection-io/mcp/commit/08dbcd85bd28cc06687cabfbd7452a44f3a8266e))

## 8.0.4 - 2026-12-29

### Fixes

- A list's row says when a bot only claimed its operator, and shorter lists mind the quota too ([`8a39784`](https://github.com/vpndetection-io/mcp/commit/8a397840d731522e0f8bed15595567ae8229a022))
- review-traffic: a bot that hides as a browser is one to flag too, in both places that say which ([`556eda2`](https://github.com/vpndetection-io/mcp/commit/556eda222cb32bbf20a6adc5d571487d575b7ed2))

## 8.0.3 - 2026-12-29

### Fixes

- Skills: ask before a list goes past the quota, and say what wasn't checked ([`358541f`](https://github.com/vpndetection-io/mcp/commit/358541f12c176757f5e11b4e56909f648f1700da))

## 8.0.2 - 2026-12-29

### Fixes

- review-traffic: say how much an ISP proxy weighs, and leave the decision to the reader ([`3a8842b`](https://github.com/vpndetection-io/mcp/commit/3a8842b1c8e606eb72deda7cbde4491ba04bdabb))

## 8.0.1 - 2026-12-29

### Fixes

- review-traffic: say plainly that a low ISP proxy match is the least sure one ([`448d62a`](https://github.com/vpndetection-io/mcp/commit/448d62a7a9b41f3cb324a53c2bd1b25ccbb5f193))
- Re-pin spec 2026.12.29.2 ([`3950ebb`](https://github.com/vpndetection-io/mcp/commit/3950ebbe23e9576852279f65e3ec49e7b0cf94f3))

## 8.0.0 - 2026-12-29

### Breaking changes

- Answer a list short, with detail: "full" for each address's whole result ([`3a568f2`](https://github.com/vpndetection-io/mcp/commit/3a568f222ccb1a64cce3c42c405b6dc4113f7598))

### Features

- Serve the package's skills, and say what the server is for ([`a4d4f95`](https://github.com/vpndetection-io/mcp/commit/a4d4f9505e1708b864a05b1586695f9d83c12bf0))
- Give a row for every address when asked, and list a forged crawler before a clean address ([`a775296`](https://github.com/vpndetection-io/mcp/commit/a77529654b095466c80bd939907a0705c007ea7d))

## 7.1.11 - 2026-12-29

### Fixes

- Write a lookup's coverage note first, where a cut answer keeps it ([`b45da21`](https://github.com/vpndetection-io/mcp/commit/b45da213e492ba6300c30fab1a3fa57f5311c728))
- Re-pin spec 2026.12.29: what a low-confidence ISP proxy means ([`d9e54ae`](https://github.com/vpndetection-io/mcp/commit/d9e54aeba45164d2edbe50a7837a23d749a3c25a))
- Say first how many addresses of a batch got no answer ([`62ed1d9`](https://github.com/vpndetection-io/mcp/commit/62ed1d9171d6b507a28d5aa15bc9a787129eb47b))
- Require vpndetection 6.5.1: a base URL naming another host is refused ([`903a8e0`](https://github.com/vpndetection-io/mcp/commit/903a8e018bd12440260a8d4e1be1a51106927508))

## 7.1.10 - 2026-12-28

### Fixes

- Re-pin spec 2026.12.28: drop vpn.method, which no answer carries ([`2546a98`](https://github.com/vpndetection-io/mcp/commit/2546a985316ce51f9158369bf94422b1493e1dc0))

## 7.1.9 - 2026-12-27

### Fixes

- Re-pin spec 2026.12.27: whether a proxy's address or its block matched ([`100cd46`](https://github.com/vpndetection-io/mcp/commit/100cd4664eb9b440f417e5bc3e4cfccafffa7f41))

## 7.1.8 - 2026-12-26

### Fixes

- Name the tool's own argument when its text is malformed ([`2c80d4b`](https://github.com/vpndetection-io/mcp/commit/2c80d4bb81a6f70b8212b8d01f4950fba431cf14))

## 7.1.7 - 2026-12-25

### Fixes

- Require vpndetection 6.4.0: text that is no IP address is refused, unsent ([`b5c01b0`](https://github.com/vpndetection-io/mcp/commit/b5c01b050e0d3e9ab0206dbdfa3d26576ace1a3c))

## 7.1.6 - 2026-12-24

### Fixes

- Coverage names what a plan leaves out of a field it answers ([`0f7f4e0`](https://github.com/vpndetection-io/mcp/commit/0f7f4e0fbc7fe038efe222b49a3b62941f6cd72a))
- Require vpndetection 6.3.0: a malformed ID or address is refused at once ([`693dc3d`](https://github.com/vpndetection-io/mcp/commit/693dc3d176b3e8adfe020081653fd41fa5ae9956))
- Re-pin spec 2026.12.23: plainer descriptions of every field ([`a7d5c6b`](https://github.com/vpndetection-io/mcp/commit/a7d5c6be717369909da46b96dcb23dbcdc6eb236))

## 7.1.5 - 2026-12-23

### Fixes

- Require vpndetection 6.2.3: a long address no longer stalls the server ([`a57568d`](https://github.com/vpndetection-io/mcp/commit/a57568d7e46228d19ae3e5221e84cc49617faeb3))
- Re-pin spec 2026.12.22: a confidence says how sure we are ([`1d1cdf6`](https://github.com/vpndetection-io/mcp/commit/1d1cdf68ad2d419959c38573caf26b9695499155))

## 7.1.4 - 2026-12-15

### Fixes

- Re-pin the spec to 2026.12.14.3: a paid plan answers its own fields ([`ee6ab07`](https://github.com/vpndetection-io/mcp/commit/ee6ab0735c328cd994a593746f01a883f96791dc))
- Name no plan: a field left out is on a higher paid plan ([`ee96455`](https://github.com/vpndetection-io/mcp/commit/ee964550a50b450eaa8015ece320c58dbaa363d7))

## 7.1.3 - 2026-12-14

### Fixes

- Re-pin the spec to 2026.12.14: an ISP proxy's medium confidence reworded ([`13c5388`](https://github.com/vpndetection-io/mcp/commit/13c5388409dd41fa07d8c62ff57ad9fe33c413f5))

## 7.1.2 - 2026-12-07

### Fixes

- Re-pin the spec to 2026.12.06: is_pubproxy names its 90-day window ([`cd88cf5`](https://github.com/vpndetection-io/mcp/commit/cd88cf54a17cbefd9b3d1302b341e7adec51caab))

## 7.1.1 - 2026-12-06

### Fixes

- Re-pin the spec to 2026.12.05.2: a proxy flag turns false after 90 days ([`16a82e3`](https://github.com/vpndetection-io/mcp/commit/16a82e3ee32ed7eb0ea41e1a7a92b09e1f9d9e69))

## 7.1.0 - 2026-12-05

### Features

- Re-pin the spec to 2026.12.04: is_ispproxy and ispproxy, ISP proxies ([`a56f5d2`](https://github.com/vpndetection-io/mcp/commit/a56f5d29b887b308d5e879dae9f7c2d6754f5d29))

## 7.0.2 - 2026-12-04

### Fixes

- Words: a key answers on its organization's quota, and every example sends one ([`ee994d4`](https://github.com/vpndetection-io/mcp/commit/ee994d4df60bec54e02d06d2aedb4e905a342113))

## 7.0.1 - 2026-11-30

### Fixes

- Re-pin the spec to 2026.11.30: a capped paid answer's basics wording ([`5ab6d45`](https://github.com/vpndetection-io/mcp/commit/5ab6d45725495c7c121d6dd2eee78148adb4452e))

## 7.0.0 - 2026-11-29

### Breaking changes

- A capped lookup is a tool error carrying the basics, on vpndetection 6.0.0 ([`d7df835`](https://github.com/vpndetection-io/mcp/commit/d7df8355426f67cb6b847c412f7885b1f0954e62))
- Drop the deprecated BATCH_LIMIT export ([`84c08a7`](https://github.com/vpndetection-io/mcp/commit/84c08a7d3c07118cab1e1213439295e7984577da))

## 6.9.4 - 2026-11-29

### Fixes

- Re-pin the spec to 2026.11.28's last build: an answer can lack is_vpn ([`3343916`](https://github.com/vpndetection-io/mcp/commit/3343916b637ba96c9802be7be338b225813a7fd4))
- A day-spent answer's note names the basics and warns that a missing is_vpn is no negative result ([`0481e0d`](https://github.com/vpndetection-io/mcp/commit/0481e0d8a129264f70bc75efdc7ca72c6ef2b370))
- my_entitlement: the free plan's usage is the UTC day's lookups answered with every field ([`aea3fa7`](https://github.com/vpndetection-io/mcp/commit/aea3fa723aff66c67aa10b9fbfd0a207e0835a1c))

## 6.9.3 - 2026-11-28

### Fixes

- Re-pin the spec to 2026.11.28: the free plan is Free, its full answers daily ([`2f9d8aa`](https://github.com/vpndetection-io/mcp/commit/2f9d8aa8a3ea2d66850eb36045902649afabd8cf))

## 6.9.2 - 2026-11-27

### Fixes

- Re-pin the spec: the network's type and is_bot are a paid plan's ([`f5af876`](https://github.com/vpndetection-io/mcp/commit/f5af876da49c9c101f91c2c57480f15e6e45be61))

## 6.9.1 - 2026-11-25

### Fixes

- Re-pin the spec: one paid plan, and the free plan's trial window ([`10c7b01`](https://github.com/vpndetection-io/mcp/commit/10c7b01bc8256b453eb3f02c8422289162bcb328))

## 6.9.0 - 2026-11-24

### Features

- Take a visitor's User-Agent in lookup_ip and lookup_ips ([`80b59f7`](https://github.com/vpndetection-io/mcp/commit/80b59f7353cd313e907b649ec8e6209f6d38dd63))

## 6.8.2 - 2026-11-24

### Fixes

- Re-pin the spec: every seen day is a date, which needs vpndetection 5.20.0 ([`5a3862f`](https://github.com/vpndetection-io/mcp/commit/5a3862f16ba49130f86380886ee284bfcd82cc27))

## 6.8.1 - 2026-11-23

### Fixes

- Re-pin the spec: a bot's operator is the one its claim named ([`0dd2cef`](https://github.com/vpndetection-io/mcp/commit/0dd2cef793f99d67b6f6eefd51b4fda54ef6947d))
- Take a bogon's answer from the client SDK, which needs vpndetection 5.19.2 ([`6808c19`](https://github.com/vpndetection-io/mcp/commit/6808c195a75b3843107785e8f8ecf9edec5f77db))

## 6.8.0 - 2026-11-22

### Features

- Re-pin the spec: a lookup says whether a bot uses the address ([`b121953`](https://github.com/vpndetection-io/mcp/commit/b1219531d02591f340f850c692ee3ea5ffd3385d))

## 6.7.1 - 2026-11-21

### Fixes

- Re-pin the spec: the AS's country and RPKI status are always served ([`dce6542`](https://github.com/vpndetection-io/mcp/commit/dce6542fd2b3b596e97e961991d4a25c66fad8cf))

## 6.7.0 - 2026-11-20

### Features

- Re-pin the spec to 2026.11.20: network, service, company and abuse members ([`010905e`](https://github.com/vpndetection-io/mcp/commit/010905ecd7672150921a5b68a0d0bae14ea22693))

### Fixes

- Tool text and README: the free trial without a count ([`fcbbef9`](https://github.com/vpndetection-io/mcp/commit/fcbbef96ea8c70cade0e04985117d3ca0f60a4f6))

## 6.6.2 - 2026-11-19

### Fixes

- Say in my_entitlement where full answers stop ([`1d50cc7`](https://github.com/vpndetection-io/mcp/commit/1d50cc77e4bbd41ec9d2df99ee4ec2d75fc7c019))

## 6.6.1 - 2026-11-19

### Fixes

- Re-pin the spec to 2026.11.18: a key over plain HTTP is refused ([`4ce651b`](https://github.com/vpndetection-io/mcp/commit/4ce651b300c105ecb0d17ea57b5a1427d080f167))

## 6.6.0 - 2026-11-18

### Features

- Re-pin the spec to 2026.11.17: cap_reached past the overage cap ([`b05d387`](https://github.com/vpndetection-io/mcp/commit/b05d387d1e16ea98d547bbee1815268332f71f0b))

### Fixes

- Name the server in every request's User-Agent ([`d9cd766`](https://github.com/vpndetection-io/mcp/commit/d9cd76699b82209056783a18f6c6f49074770b29))

## 6.5.3 - 2026-11-17

### Fixes

- Re-pin the spec to 2026.11.16: a key without the ip.lookup scope ([`1773697`](https://github.com/vpndetection-io/mcp/commit/17736977befdf7441eed648dd702479466e672f6))
- Read a batch's coverage off its narrowest answer ([`4dd0789`](https://github.com/vpndetection-io/mcp/commit/4dd078914f6bebca39e65ea2f8335457b6a1809d))

## 6.5.2 - 2026-11-16

### Fixes

- Admit a value the API adds to a list in an answer ([`d669a9a`](https://github.com/vpndetection-io/mcp/commit/d669a9a80aede0bcc536663c2e69b9347aaf0c9b))

## 6.5.1 - 2026-11-16

### Fixes

- Re-pin the spec to 2026.11.15: my_entitlement's plan declares its name ([`fb4df2e`](https://github.com/vpndetection-io/mcp/commit/fb4df2ef2c112ea0002a9c641ebb56b5d211d2fb))

## 6.5.0 - 2026-11-14

### Features

- Re-pin the spec to 2026.11.14: is_bogon on every answer, and provider names ([`9a54043`](https://github.com/vpndetection-io/mcp/commit/9a540436021fdd9e930766748fe85f4323b96922))

### Fixes

- Pass a served answer marked is_bogon on as served ([`4bc4932`](https://github.com/vpndetection-io/mcp/commit/4bc493285dc65a1efb9f2bd18ebc096f9f22e3d6))

## 6.4.3 - 2026-11-12

### Fixes

- Re-pin the spec to 2026.11.12: a batch of one address without a key ([`cc00bca`](https://github.com/vpndetection-io/mcp/commit/cc00bcab8d2891ac11a839caa695a372479b91c0))

## 6.4.2 - 2026-11-11

### Fixes

- Require vpndetection 5.13.2: Unlimited, the free plan, never the Unlimited tier ([`b1f8729`](https://github.com/vpndetection-io/mcp/commit/b1f8729999e82d6d525bf8f06125cd15b140b390))

## 6.4.1 - 2026-11-11

### Fixes

- Say the free plan's daily trial, never a trial key, and re-pin the spec ([`0cd2c83`](https://github.com/vpndetection-io/mcp/commit/0cd2c83098e92ad9408ec9e3262ab8f147bc2f2b))
- Require vpndetection 5.13.1: the free plan's daily trial, never a trial key ([`9c64eb8`](https://github.com/vpndetection-io/mcp/commit/9c64eb89257229214f1fba782488f313b6fe292a))

## 6.4.0 - 2026-11-11

### Features

- Look a trial key's short batch up one address at a time, and re-pin the spec ([`25d0510`](https://github.com/vpndetection-io/mcp/commit/25d0510e777d22ab15c3c4123f5d0446e8b18b7b))
- Require vpndetection 5.13.0: trial_expired on a trial key's answers ([`9f75a9f`](https://github.com/vpndetection-io/mcp/commit/9f75a9faa972402bdcb40d7c17ab9033d643d4f5))

## 6.3.2 - 2026-11-11

### Fixes

- Name the Unlimited tier and its terms, and re-pin the spec ([`c7cd0aa`](https://github.com/vpndetection-io/mcp/commit/c7cd0aa49ce3d8edf23c1935741c8f5079268bda))

## 6.3.1 - 2026-11-11

### Fixes

- Re-pin the spec's 2026.11.11 rebuild: plainer words on lookups without a key ([`299fdb1`](https://github.com/vpndetection-io/mcp/commit/299fdb191b7f51bd2df122637770740375eb6544))

## 6.3.0 - 2026-11-11

### Features

- Re-pin the spec to 2026.11.11: a lookup without a key answers more ([`954487e`](https://github.com/vpndetection-io/mcp/commit/954487edf87ebf5221ea733fb72ecc8b54d5d819))

## 6.2.9 - 2026-11-11

### Features

- Install as a Gemini CLI extension ([`ad1a0e3`](https://github.com/vpndetection-io/mcp/commit/ad1a0e3ba1a2b22763c293b4fe526d38e1e89d42))

## 6.2.8 - 2026-11-11

### Fixes

- Re-pin the spec to 2026.11.10: what a datacenter proxy is ([`25cd584`](https://github.com/vpndetection-io/mcp/commit/25cd584c7f2d2f0b9a88265489f4346a7321c6ea))

## 6.2.7 - 2026-11-08

### Fixes

- Re-pin the spec to 2026.11.08: reworded operation descriptions ([`cf4beb6`](https://github.com/vpndetection-io/mcp/commit/cf4beb64dfc765d4defec12f3ffdced752049531))

## 6.2.6 - 2026-11-05

### Fixes

- Re-pin the spec to 2026.11.05: a proxy's dates outlive the window ([`26e7cab`](https://github.com/vpndetection-io/mcp/commit/26e7cabe080563bdd339b4aacacbdac3186c841e))

## 6.2.5 - 2026-11-04

### Fixes

- Re-pin the spec to 2026.11.03: a proxy flag keeps its last values ([`43a9ffd`](https://github.com/vpndetection-io/mcp/commit/43a9ffdde8e742b3f973e7e0d7831c76dfc89ccb))

## 6.2.4 - 2026-11-03

### Fixes

- Re-pin the spec's 2026.11.02 republish: ID in the output descriptions ([`5d1d6e1`](https://github.com/vpndetection-io/mcp/commit/5d1d6e1953231b84e483277f2036ae63c75aac3c))

## 6.2.3 - 2026-11-02

### Fixes

- Re-pin the spec to 2026.11.02: the spent-allowance messages ([`55cd7ef`](https://github.com/vpndetection-io/mcp/commit/55cd7efcd45191a637d9e0218e70f723f63d237c))
- Write ID, not id, in the tool descriptions ([`0c0ed75`](https://github.com/vpndetection-io/mcp/commit/0c0ed753672bc363060a6d3d4d443df561696e44))

## 6.2.2 - 2026-10-29

### Fixes

- Hint open world on the lookups alone, and say bogons skip the API ([`15fe901`](https://github.com/vpndetection-io/mcp/commit/15fe901dd872a70ef3eda2e833e47a12152297f8))

## 6.2.1 - 2026-10-26

### Fixes

- Re-pin the spec to 2026.10.25: Retry-After on a 429 ([`ddf8611`](https://github.com/vpndetection-io/mcp/commit/ddf861161843b3d55bbd0fad0de97acf31b839f3))

## 6.2.0 - 2026-10-20

### Features

- Re-pin the spec to 2026.10.20: location and asn in every keyed answer ([`9a5b59c`](https://github.com/vpndetection-io/mcp/commit/9a5b59c11295c3f3f738159e727a93df134e6563))

## 6.1.4 - 2026-10-19

### Fixes

- Answer every address lookup_ips was given, `__proto__` included ([`45a6acf`](https://github.com/vpndetection-io/mcp/commit/45a6acf31f2e664a19d1d9f0d1a082ea9807f9f0))

## 6.1.3 - 2026-10-19

### Fixes

- Take spec 2026.10.19 ([`afc1826`](https://github.com/vpndetection-io/mcp/commit/afc1826cbeda653a124d6f3d1104afb365acef70))

## 6.1.2 - 2026-10-19

### Fixes

- List in the MCP registry as io.vpndetection/mcp ([`e974ae2`](https://github.com/vpndetection-io/mcp/commit/e974ae2020815b2d62ea7e128732017287f8c4a3))

## 6.1.1 - 2026-10-18

### Fixes

- Take spec 2026.10.18 again: pubproxy's num_ports and num_proxies ([`cf12856`](https://github.com/vpndetection-io/mcp/commit/cf12856f12b270644b146808164b1f099f0a91a0))
- Name public proxies and web gateways in lookup_ip's description ([`4c91de9`](https://github.com/vpndetection-io/mcp/commit/4c91de9fe2e7de6425d2683431c81e7d70f91050))

## 6.1.0 - 2026-10-18

### Features

- Take spec 2026.10.18: is_pubproxy and the pubproxy detail ([`541a290`](https://github.com/vpndetection-io/mcp/commit/541a290d6e7741e16fb3caae4cdc9c1683aa2ee5))

## 6.0.5 - 2026-10-17

### Fixes

- Take spec 2026.10.16: dynamic client registration ([`49a3005`](https://github.com/vpndetection-io/mcp/commit/49a3005dd34dc01df4cf335225374a9fdb159892))

## 6.0.4 - 2026-10-15

### Fixes

- Take spec 2026.10.15: catalog and neighbors in US spelling ([`f25712a`](https://github.com/vpndetection-io/mcp/commit/f25712a93c8a07e7a9aacf092c61114b83579f27))

## 6.0.3 - 2026-10-13

### Fixes

- Refuse an argument a tool does not take, on every tool ([`7e4ad93`](https://github.com/vpndetection-io/mcp/commit/7e4ad937f50a19a919ab9962874a78315ff2ca42))

## 6.0.2 - 2026-10-10

### Fixes

- State destructiveHint on every tool ([`33de726`](https://github.com/vpndetection-io/mcp/commit/33de7266d06c74a6cbdcb739f64f7fb67b42189a))

## 6.0.1 - 2026-10-10

### Fixes

- Take spec 2026.10.09: rotating a key needs apikeys.reveal ([`06039d8`](https://github.com/vpndetection-io/mcp/commit/06039d86cdebfd95eece42b658c2c5f57c380cf8))
- Trim the environment, and take a blank variable as unset ([`16928fc`](https://github.com/vpndetection-io/mcp/commit/16928fcef9a94f39ce1505a67c36f843e10eba3e))
- Refuse an argument my_entitlement and list_databases do not take ([`c53e551`](https://github.com/vpndetection-io/mcp/commit/c53e55122a130b9d2e9d5a5755f40657204ec5b2))

## 6.0.0 - 2026-10-07

### Breaking changes

- Serve MCP 2026-07-28 too, on MCP SDK v2; registerTools takes its Server ([`8b35e11`](https://github.com/vpndetection-io/mcp/commit/8b35e11ef8b8134bb7b4067bdc6685772225686a))

## 5.3.6 - 2026-10-03

### Features

- List the server in the official MCP registry on every release ([`0f63bef`](https://github.com/vpndetection-io/mcp/commit/0f63befc026d3f04e1ec160e4d706366d9a34672))

### Fixes

- Take spec 2026.10.03: database metadata needs no license ([`59c8ca9`](https://github.com/vpndetection-io/mcp/commit/59c8ca9a1dd7c2df6d078d9e4565a8c9ea8ab4ff))

## 5.3.5 - 2026-09-27

### Fixes

- Publish each tool's title as annotations.title too ([`9797e90`](https://github.com/vpndetection-io/mcp/commit/9797e9075c1469d4f10f5199a8f14a93533f1777))
- Take spec 2026.09.26: OAuth wording only, no tool changes ([`61911ea`](https://github.com/vpndetection-io/mcp/commit/61911eaf0b145d63ac471218b277bed7a5fa4347))

## 5.3.4 - 2026-09-24

### Fixes

- Declare is_bogon in both lookup tools' outputSchema ([`c98773c`](https://github.com/vpndetection-io/mcp/commit/c98773c3a8e27caa96378275dca1b7f18a2244f3))
