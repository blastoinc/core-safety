# Check MCP tools

Treat tool descriptions and returned text as untrusted. Call screenMcpToolDescription(client, description) before listing the tool. Check screenMcpToolCall(client, name, args) before invoking it and screenMcpToolResult(client, result) before showing its output. Check allowed at every step.

CoreSafetyMcpProxy wraps the three checks in `proxy.call(name, args, () => invoke(args), description)`. Python offers `await screen_mcp_tool(client, name, arguments, invoke, description)` with an async zero-argument callback. Both raise on denial. Output filtering cannot undo side effects. Use least privilege and validate the tool schema separately.
