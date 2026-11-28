# Security

## Reporting a vulnerability

Email d@rubinny.net. Please do not open a public issue for security reports. You will get an acknowledgement, and a fix or an explanation once the report has been assessed.

## What FormFair does and does not do

- Runs locally. No network requests, no telemetry, no stored data.
- No runtime dependencies.
- The pattern you pass to `--regex` is executed in a worker thread and terminated after `--timeout` milliseconds (default 5000), so a catastrophically backtracking pattern cannot hang the process.
- `--module` imports and executes a local file you name. It runs in a worker thread with the same timeout, never loads code from a URL, and is the only target that executes your code.
- `--html` parses the file statically. Scripts in the HTML are never executed.
- The corpus is static JSON validated on load: structure, duplicate detection, `https` sources.

## Things to know

- A worker-thread timeout stops runaway code; it is not a sandbox. A module you test has the same access to your machine as any other Node.js script. Only test code you trust.
- Report output contains corpus values in many scripts, including right-to-left text. Terminals that render bidirectional text may display mixed-direction lines in a visually reordered way; use `--format json` when exact byte order matters.
