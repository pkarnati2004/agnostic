# @agnostic/mcp

agn's MCP server without a transport: the JSON-RPC 2.0 framing, the nine tools, and
`handleRequest`, which answers one request with one response frame. A host supplies an
`McpBackend`: the daemon operations the tools call, and how to resolve a repo and a default task.

The CLI's `agn mcp` hosts it over stdin and stdout, and resolves defaults from its working
directory.

Not here: reading stdin or serving HTTP (the host does that), authentication, starting or
reaching the daemon (the host's `McpClient` does that), and the per-caller limits on which tools
a caller may use (the host's `refuse`).
