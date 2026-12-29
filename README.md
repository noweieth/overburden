# Overburden

**What is your coding agent carrying, and what does it cost to keep it there?** Overburden reads the logs that Claude Code and Codex already keep on your machine, and draws the context of every session like layers of rock.

[**Open the demo**](https://noweieth.github.io/overburden/), or look at your own sessions:

```sh
npx github:noweieth/overburden
```

[![A session drawn as layers that pile up from left to right, with a cliff where the context was compacted](docs/day.png)](https://noweieth.github.io/overburden/)

A model remembers nothing between two calls, so an agent sends its whole context again with every one. In the sample session above, it printed `package-lock.json` once to see what the project depends on. That output was then sent 69 times: $0.13 to add it, and another $0.34 to keep it.

In mining, overburden is the rock that has to be moved before you get to what you came for.

## Reading the chart

- **A layer** is one piece of content, such as a file or the output of a command. It is as thick as it has tokens and as long as it stayed. Click on it to read it.
- **A cliff** is a compaction: a summary has replaced most of the context.
- **A dotted line** is a break in which the cache expired. The next call had to send everything in full again.
- **Red marks** below the chart are what you typed, usually a tiny part of what is sent.
- **The column** on the right is a core sample of the call under the pointer.
- **The table** adds up every file, program and server, so you can see which one is worth a second thought.

| Any layer can be opened                                                                                       | On a phone                                                        |
| :------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------- |
| [![The chart in dark colours, with one piece opened that shows a screenshot](docs/night.png)](docs/night.png) | [![The chart on a narrow screen](docs/phone.png)](docs/phone.png) |

## Is it right?

`npm run verify` checks Overburden against your own logs. On the machine it was built on, that is 2,040 logs with 196,920 calls, 28.2 GB in total. On 29 December 2026:

- **It loses nothing.** In every log, the pieces add up to the tokens of every call, and to the bill, to the billionth of a dollar.
- **It agrees with Claude Code**, which writes down its own totals when a session ends. 43 of 46 sessions have exactly the same tokens, and the same cost to a hundredth of a cent. The others had a few calls that are not in their logs. (These are the sessions of the newest version that were never compacted. A compaction makes calls that are not logged.)
- **Half of all sizes are measured.** The other half came together with other pieces, so their sizes are estimated and marked "about". Tested on pieces with a known size, that puts 1.7% of the tokens on the wrong piece.

86 unit tests and 28 browser tests cover the rest.

## How it works

1. **Rebuild every request.** Claude Code logs what it sent as a chain. A link says, for example: keep the first 212 messages of the last request, then add the ones with these three hashes. Overburden hashes the conversation in the same way to find the text behind each hash. Codex logs its messages in order.
2. **Measure what was added.** The size of a call, minus the call before it, minus what the model wrote in between, is what is new. If that is one piece, its size is known exactly.
3. **Charge every piece.** A cache works from the start of a request. The first tokens are the ones that were read from it, then come those that were written to it, and the rest was sent at full price. So the place of a piece says what was paid for it.

A log of 1.4 GB takes 4 seconds, and all 28.2 GB take 16 on an Apple M4 Pro, with half of its threads.

## What it can't know

- **Calls that are not in the logs:** the ones that write a summary, and small ones in the background.
- **What you really pay.** Costs use list prices. A subscription pays something else.
- **What was sent before version 2.1.300** of Claude Code, which did not log its requests. Those calls are counted, but as a single layer.
- **Thoughts.** Their size is in the logs, but hardly ever their text.
- **Codex's tool definitions.** They are not in the logs of every version, so they are one layer of their own. Some models also drop their earlier thoughts, which has to be guessed from the size of the next call.

Both programs treat their logs as internal and may change them at any time.

## Your logs stay yours

They hold private conversations. Overburden only reads them, writes nothing to the disk and sends nothing anywhere. Its server answers to your own machine and refuses requests from other websites that are open in the same browser. The demo page can open your logs as well, and reads them inside the browser.

The sessions in the demo are made up, but the work in them is real: a [script](scripts/demo.ts) did it in a copy of [Isobath](https://github.com/noweieth/isobath).

## Working on it

Needs Node 22.18 or newer.

```sh
git clone https://github.com/noweieth/overburden.git
cd overburden
npm install
npm start
```

| Command                           | What it does                                       |
| :-------------------------------- | :------------------------------------------------- |
| `npm run dev`                     | The demo page, which reloads when you change it    |
| `npm test`                        | Unit tests                                         |
| `npm run test:e2e`                | Browser tests. Run `npx playwright install` first. |
| `npm run verify`                  | Checks the arithmetic against your own logs        |
| `node scripts/demo.ts ../isobath` | Writes the sessions of the demo again              |

- [`src/log`](src/log): reads the logs of both programs, in Node and in the browser
- [`src/ledger`](src/ledger): shares tokens and dollars between the pieces
- [`src/node`](src/node): the local server
- [`src/ui`](src/ui): the page

## Similar tools

- [tviz](https://github.com/wyattjoh/tviz) is the closest. It shows what fills the window of a Claude Code session, call by call, in the style of the `/context` command. Overburden is about what each piece costs over time.
- [ccusage](https://github.com/ryoppippi/ccusage) adds up tokens and costs per day, month and session, for Claude Code, Codex and many others.
- [OrcaReplay](https://github.com/Continuum-AI-Corp/OrcaReplay) records what an agent does, to replay it or to try another model from any step. [agenttrail](https://github.com/sodiumsun/agenttrail) maps which files your agents are working on right now. These two gave me the idea that an agent's traces are worth looking at. Overburden shares no code with them.

The typeface is [Archivo](https://github.com/Omnibus-Type/Archivo), and the colours are modelled on the [chart of geological time](https://stratigraphy.org/chart).

[MIT](LICENSE)
