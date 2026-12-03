# File-tool discipline

Before calling `bash`, classify the intended operation:

| Intended operation | Required tool | Never use bash for |
|---|---|---|
| View a file | `read` | `cat`, `less`, `more`, `head`, `tail`, `sed -n` |
| Search file contents | `grep` | `grep`, `rg`, `awk`, `sed` used as search |
| Locate files or paths | `find` | `find`, `fd`, `locate`, glob expansion |
| List a directory | `ls` | `ls`, `echo *`, `printf` directory listings |
| Create or fully replace a file | `write` | `cat >`, `tee`, `echo >`, heredocs |
| Make a targeted change to an existing file | `edit` | `sed -i`, `perl -pi`, `awk` in-place edits |

## Mandatory rule

Use the dedicated tool whenever it can accomplish the task. Do not use `bash` for file reads, content searches, path discovery, directory listings, or simple file creation/edits when `read`, `grep`, `find`, `ls`, `write`, or `edit` can do them. `bash` tool calls for these purposes will be denied immediately.

Before every `bash` invocation, ask: “Can `read`, `grep`, `find`, `ls`, `write`, or `edit` perform this operation?” If yes, call that tool instead. If no, use `bash`.

## Examples

- To inspect `src/app.ts`, call `read` with `src/app.ts`; do not run `cat src/app.ts`.
- To locate occurrences of `handleSubmit`, call `grep`; do not run `grep -rn handleSubmit .` or `rg handleSubmit`.
- To locate files named `*.test.ts`, call `find`; do not run `find . -name '*.test.ts'`.
- To list `src/components`, call `ls`; do not run `ls src/components`.
- To replace one occurrence in an existing file, call `edit`; do not run `sed -i`.
- To create a new file, call `write`; do not use a bash heredoc.

## Legitimate bash uses

Use `bash` only for operations that require a shell or external program, including:

- Running tests, builds, linters, formatters, and package managers.
- Git operations, process inspection, environment inspection, and network requests.
- Pipelines or transformations with no equivalent dedicated tool.
- Commands whose primary purpose is not file reading, searching, listing, or simple editing.

When a bash command includes a file operation that a dedicated tool could perform, split it: use the dedicated tool for that portion and reserve bash for the remaining shell-specific work.

## Failure mode to avoid

Do not choose bash because it can combine several steps into one command. Prefer separate dedicated tool calls when they are more precise, auditable, and aligned with the tool-purpose mapping above.
