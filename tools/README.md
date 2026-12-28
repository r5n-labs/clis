# Tools

What the repository needs beside its CLIs: the scripts that build, pack and test their npm packages (`blood/`), the programs of the release and the tests of the workflows, packages and documents (`scripts/`), and the composite actions of CI (`github/`). Nothing here is published.

```sh
sh tools/scripts/test.sh             # all tests
sh tools/scripts/test.sh packaging   # one of them
sh tools/scripts/file-size.sh        # no source file over 1000 lines
```

The tests need `npm ci` once, git, jq, Node.js with npm, perl and ruby, and no toolchain of Blood. [`AGENTS.md`](AGENTS.md) describes each program.
