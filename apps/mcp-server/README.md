# Newton Browser

A browser that AI agents drive on your own computer, over MCP or from a shell: a separate browser for each session, or tabs of their
own in your Chrome when you ask for it.

With this package installed, `nb` is its `dist/index.js`. Run it with Node.js 24 or newer:

```bash
node "$nb" doctor --live          # opens one page in a throwaway browser
node "$nb" install claude-code    # or: install codex, install generic
node "$nb" adapter setup          # to work in your own Chrome
node "$nb" --help
```

- [Setup, update, and when it stops](https://github.com/Koala-Studios/newton-browser/blob/main/docs/SETUP.md)
- [Guide for agents](https://github.com/Koala-Studios/newton-browser/blob/main/skills/newton-browser/SKILL.md)
- [How it works and what it protects](https://github.com/Koala-Studios/newton-browser/blob/main/docs/ARCHITECTURE.md)
- [Changelog](https://github.com/Koala-Studios/newton-browser/blob/main/CHANGELOG.md)
