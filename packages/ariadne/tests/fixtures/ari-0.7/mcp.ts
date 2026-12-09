export const MCP_PROJECT_BEFORE: Readonly<Record<string, string>> = {
  ".mcp.json": [
    "{",
    '  "mcpServers": {',
    '    "docs": { "command": "docs-server", "args": ["--stdio"] }',
    "  }",
    "}",
    "",
  ].join("\n"),
  ".gemini/settings.json": ["{", '  "theme": "Dracula"', "}", ""].join("\n"),
};

export const MCP_PROJECT_INSTALLED: Readonly<Record<string, string>> = {
  ".mcp.json": [
    "{",
    '  "mcpServers": {',
    '    "docs": { "command": "docs-server", "args": ["--stdio"] },',
    '    "ari": {',
    '      "command": "ari",',
    '      "args": [',
    '        "mcp",',
    '        "serve"',
    "      ]",
    "    }",
    "  }",
    "}",
    "",
  ].join("\n"),
  ".codex/config.toml": [
    "# ari:begin managed by 'ari mcp install'; 'ari mcp uninstall' removes it",
    "[mcp_servers.ari]",
    'command = "ari"',
    'args = ["mcp", "serve"]',
    "tool_timeout_sec = 900",
    "# ari:end",
    "",
  ].join("\n"),
  ".gemini/settings.json": [
    "{",
    '  "theme": "Dracula",',
    '  "mcpServers": {',
    '    "ari": {',
    '      "command": "ari",',
    '      "args": [',
    '        "mcp",',
    '        "serve"',
    "      ],",
    '      "timeout": 900000',
    "    }",
    "  }",
    "}",
    "",
  ].join("\n"),
  ".cursor/mcp.json": [
    "{",
    '  "mcpServers": {',
    '    "ari": {',
    '      "type": "stdio",',
    '      "command": "ari",',
    '      "args": [',
    '        "mcp",',
    '        "serve"',
    "      ]",
    "    }",
    "  }",
    "}",
    "",
  ].join("\n"),
};

export const MCP_USER_BEFORE: Readonly<Record<string, string>> = {
  ".codex/config.toml": ['model = "o3"', ""].join("\n"),
  ".cursor/mcp.json": [
    "{",
    '  "mcpServers": {',
    '    "docs": { "command": "docs-server", "args": ["--stdio"] }',
    "  }",
    "}",
    "",
  ].join("\n"),
};

export const MCP_USER_INSTALLED: Readonly<Record<string, string>> = {
  ".codex/config.toml": [
    'model = "o3"',
    "",
    "# ari:begin managed by 'ari mcp install'; 'ari mcp uninstall' removes it",
    "[mcp_servers.ari]",
    'command = "ari"',
    'args = ["mcp", "serve"]',
    "tool_timeout_sec = 900",
    "# ari:end",
    "",
  ].join("\n"),
  ".gemini/settings.json": [
    "{",
    '  "mcpServers": {',
    '    "ari": {',
    '      "command": "ari",',
    '      "args": [',
    '        "mcp",',
    '        "serve"',
    "      ],",
    '      "timeout": 900000',
    "    }",
    "  }",
    "}",
    "",
  ].join("\n"),
  ".cursor/mcp.json": [
    "{",
    '  "mcpServers": {',
    '    "docs": { "command": "docs-server", "args": ["--stdio"] },',
    '    "ari": {',
    '      "type": "stdio",',
    '      "command": "ari",',
    '      "args": [',
    '        "mcp",',
    '        "serve"',
    "      ]",
    "    }",
    "  }",
    "}",
    "",
  ].join("\n"),
};

export const MCP_PROJECT_RECEIPTS =
  '{".mcp.json":{"installed":"{\\n  \\"mcpServers\\": {\\n    \\"docs\\": { \\"command\\": \\"docs-server\\", \\"args\\": [\\"--stdio\\"] },\\n    \\"ari\\": {\\n      \\"command\\": \\"ari\\",\\n      \\"args\\": [\\n        \\"mcp\\",\\n        \\"serve\\"\\n      ]\\n    }\\n  }\\n}\\n","original":"{\\n  \\"mcpServers\\": {\\n    \\"docs\\": { \\"command\\": \\"docs-server\\", \\"args\\": [\\"--stdio\\"] }\\n  }\\n}\\n"},".codex/config.toml":{"installed":"# ari:begin managed by \'ari mcp install\'; \'ari mcp uninstall\' removes it\\n[mcp_servers.ari]\\ncommand = \\"ari\\"\\nargs = [\\"mcp\\", \\"serve\\"]\\ntool_timeout_sec = 900\\n# ari:end\\n","original":null},".gemini/settings.json":{"installed":"{\\n  \\"theme\\": \\"Dracula\\",\\n  \\"mcpServers\\": {\\n    \\"ari\\": {\\n      \\"command\\": \\"ari\\",\\n      \\"args\\": [\\n        \\"mcp\\",\\n        \\"serve\\"\\n      ],\\n      \\"timeout\\": 900000\\n    }\\n  }\\n}\\n","original":"{\\n  \\"theme\\": \\"Dracula\\"\\n}\\n"},".cursor/mcp.json":{"installed":"{\\n  \\"mcpServers\\": {\\n    \\"ari\\": {\\n      \\"type\\": \\"stdio\\",\\n      \\"command\\": \\"ari\\",\\n      \\"args\\": [\\n        \\"mcp\\",\\n        \\"serve\\"\\n      ]\\n    }\\n  }\\n}\\n","original":null}}\n';

export const MCP_USER_RECEIPTS =
  '{".codex/config.toml":{"installed":"model = \\"o3\\"\\n\\n# ari:begin managed by \'ari mcp install\'; \'ari mcp uninstall\' removes it\\n[mcp_servers.ari]\\ncommand = \\"ari\\"\\nargs = [\\"mcp\\", \\"serve\\"]\\ntool_timeout_sec = 900\\n# ari:end\\n","original":"model = \\"o3\\"\\n"},".gemini/settings.json":{"installed":"{\\n  \\"mcpServers\\": {\\n    \\"ari\\": {\\n      \\"command\\": \\"ari\\",\\n      \\"args\\": [\\n        \\"mcp\\",\\n        \\"serve\\"\\n      ],\\n      \\"timeout\\": 900000\\n    }\\n  }\\n}\\n","original":null},".cursor/mcp.json":{"installed":"{\\n  \\"mcpServers\\": {\\n    \\"docs\\": { \\"command\\": \\"docs-server\\", \\"args\\": [\\"--stdio\\"] },\\n    \\"ari\\": {\\n      \\"type\\": \\"stdio\\",\\n      \\"command\\": \\"ari\\",\\n      \\"args\\": [\\n        \\"mcp\\",\\n        \\"serve\\"\\n      ]\\n    }\\n  }\\n}\\n","original":"{\\n  \\"mcpServers\\": {\\n    \\"docs\\": { \\"command\\": \\"docs-server\\", \\"args\\": [\\"--stdio\\"] }\\n  }\\n}\\n"}}\n';
