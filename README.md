# Night Shift

An on-call engineer for small websites. It watches live sites, and when one breaks it finds the cause, writes a fix and waits for a person to approve it.

**Status:** early. It watches, finds a fault, writes a fix and waits for approval in a dashboard on your own computer. There is no hosted version or phone app yet.

## How it works
1. **Watch.** Each site is checked every minute while the program runs. Three failures in a row open an incident and two passes close it. If our own connection is down, no site is blamed.
2. **Investigate.** The AI gets a private copy of the project. It can read, search, make small edits and run the tests.
3. **Approve.** A person sees the exact change. Approving saves it on a new branch. Nothing here can change `main` or publish a site.

## Limits on the AI
- It cannot read `.env` files or keys, because they are never copied.
- It cannot change tests, or more than three files.
- Its word is not trusted: the tests run again before a fix is offered.
- Tested code cannot read outside the copy, write files, start programs or see our environment variables.
- Tested code **can** still use the network, so only use this on code you trust.
- Code the AI reads is sent to the AI provider (Groq).

## Ask Claude about your sites
`src/connector.ts` is an MCP server with three tools: `get_site_status`, `list_incidents` and `get_fix`. An AI app that supports local MCP servers can use it to answer "what's broken?".

It is read-only on purpose. A chat can be tricked by text it reads, so it cannot approve a fix; only the dashboard can. Answers, including the code change in a fix, go to the AI app you connect.

`.mcp.json` connects Claude Code to the practice shop. Change the port to 4600 for your real sites. Night Shift must be running.

## Benchmark
`npm run bench` plants 12 bugs in a sample shop, one at a time, plus 3 problems that are not in the code at all. The shop's own tests miss every one. Fixes are scored by checks the AI never sees. The bugs were written for this project and are small, so the score does not show how it would do on a large codebase.

No full result yet. The first run solved 1 of 2 problems, then stopped at the free AI plan's limit. The agent was changed after that to use fewer requests, and a full run is under way. Every run, good or bad, is kept in `bench/results`.

## Run it
Needs Node 24.

    npm install
    npm test
    npm run practice  # a small shop with a real fault: http://127.0.0.1:4602
    npm start         # watch the sites in sites.json: http://127.0.0.1:4600

AI repair is off for a site until you add its code folder as `"repo"` in `sites.json`. That sends the code to Groq.

For AI repair and the benchmark, copy `.env.example` to `.env` and add a free Groq key.

Built by Ahmad Nasir with Claude Code.
