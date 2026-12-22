export interface CommandAnalysis {
  segments: string[];
  askReasons: string[];
}

interface MutableAnalysis {
  segments: string[];
  askReasons: string[];
}

interface ParenExtraction {
  inner: string;
  end: number;
}

function extractParen(input: string, openIndex: number): ParenExtraction | null {
  let depth = 0;

  for (let index = openIndex; index < input.length; index += 1) {
    const char = input[index];

    if (char === "\\") {
      index += 1;
      continue;
    }

    if (char === "'") {
      const close = input.indexOf("'", index + 1);
      if (close === -1) return null;
      index = close;
      continue;
    }

    if (char === '"') {
      index += 1;
      while (index < input.length) {
        if (input[index] === "\\") {
          index += 2;
          continue;
        }
        if (input[index] === '"') break;
        index += 1;
      }
      if (index >= input.length) return null;
      continue;
    }

    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth === 0) {
        return {
          inner: input.slice(openIndex + 1, index),
          end: index,
        };
      }
    }
  }

  return null;
}

function extractBacktick(input: string, openIndex: number): ParenExtraction | null {
  for (let index = openIndex + 1; index < input.length; index += 1) {
    if (input[index] === "\\") {
      index += 1;
      continue;
    }
    if (input[index] === "`") {
      return {
        inner: input.slice(openIndex + 1, index),
        end: index,
      };
    }
  }
  return null;
}

function parseChunk(chunk: string, result: MutableAnalysis): void {
  let current = "";

  const flush = () => {
    const trimmed = current.trim();
    if (trimmed.length > 0) result.segments.push(trimmed);
    current = "";
  };

  let index = 0;

  while (index < chunk.length) {
    const char = chunk[index];

    if (char === "'") {
      const close = chunk.indexOf("'", index + 1);
      if (close === -1) {
        result.askReasons.push("unparseable command: unterminated single quote");
        current += chunk.slice(index);
        break;
      }
      current += chunk.slice(index, close + 1);
      index = close + 1;
      continue;
    }

    if (char === '"') {
      current += char;
      index += 1;
      let closed = false;

      while (index < chunk.length) {
        const innerChar = chunk[index];

        if (innerChar === "\\") {
          current += chunk.slice(index, index + 2);
          index += 2;
          continue;
        }

        if (innerChar === '"') {
          current += innerChar;
          index += 1;
          closed = true;
          break;
        }

        if (innerChar === "`") {
          const extraction = extractBacktick(chunk, index);
          if (!extraction) {
            result.askReasons.push("unparseable command: unterminated backtick");
            current += chunk.slice(index);
            index = chunk.length;
            break;
          }
          current += chunk.slice(index, extraction.end + 1);
          parseChunk(extraction.inner, result);
          index = extraction.end + 1;
          continue;
        }

        if (innerChar === "$" && chunk[index + 1] === "(") {
          if (chunk[index + 2] === "(") {
            const extraction = extractParen(chunk, index + 1);
            if (!extraction) {
              result.askReasons.push("unparseable command: unterminated arithmetic expansion");
              current += chunk.slice(index);
              index = chunk.length;
              break;
            }
            current += chunk.slice(index, extraction.end + 1);
            index = extraction.end + 1;
            continue;
          }

          const extraction = extractParen(chunk, index + 1);
          if (!extraction) {
            result.askReasons.push("unparseable command: unterminated command substitution");
            current += chunk.slice(index);
            index = chunk.length;
            break;
          }
          current += chunk.slice(index, extraction.end + 1);
          parseChunk(extraction.inner, result);
          index = extraction.end + 1;
          continue;
        }

        current += innerChar;
        index += 1;
      }

      if (!closed && index >= chunk.length) {
        result.askReasons.push("unparseable command: unterminated double quote");
      }
      continue;
    }

    if (char === "\\") {
      if (chunk[index + 1] === "\n") {
        index += 2;
        continue;
      }
      current += chunk.slice(index, index + 2);
      index += 2;
      continue;
    }

    if (char === "#" && (index === 0 || /\s/.test(chunk[index - 1]))) {
      const newline = chunk.indexOf("\n", index);
      index = newline === -1 ? chunk.length : newline;
      continue;
    }

    if (char === "`") {
      const extraction = extractBacktick(chunk, index);
      if (!extraction) {
        result.askReasons.push("unparseable command: unterminated backtick");
        current += chunk.slice(index);
        break;
      }
      current += chunk.slice(index, extraction.end + 1);
      parseChunk(extraction.inner, result);
      index = extraction.end + 1;
      continue;
    }

    if (char === "$" && chunk[index + 1] === "(") {
      if (chunk[index + 2] === "(") {
        const extraction = extractParen(chunk, index + 1);
        if (!extraction) {
          result.askReasons.push("unparseable command: unterminated arithmetic expansion");
          current += chunk.slice(index);
          break;
        }
        current += chunk.slice(index, extraction.end + 1);
        index = extraction.end + 1;
        continue;
      }

      const extraction = extractParen(chunk, index + 1);
      if (!extraction) {
        result.askReasons.push("unparseable command: unterminated command substitution");
        current += chunk.slice(index);
        break;
      }
      current += chunk.slice(index, extraction.end + 1);
      parseChunk(extraction.inner, result);
      index = extraction.end + 1;
      continue;
    }

    if (char === "<" || char === ">") {
      if (chunk[index + 1] === "(") {
        const extraction = extractParen(chunk, index + 1);
        if (!extraction) {
          result.askReasons.push("unparseable command: unterminated process substitution");
          current += chunk.slice(index);
          break;
        }
        current += chunk.slice(index, extraction.end + 1);
        result.askReasons.push("process substitution");
        parseChunk(extraction.inner, result);
        index = extraction.end + 1;
        continue;
      }

      result.askReasons.push(`redirection '${char}'`);
      if (chunk[index + 1] === "&") {
        current += chunk.slice(index, index + 2);
        index += 2;
      } else {
        current += char;
        index += 1;
      }
      continue;
    }

    if (char === "(") {
      const extraction = extractParen(chunk, index);
      if (!extraction) {
        result.askReasons.push("unparseable command: unmatched '('");
        current += chunk.slice(index);
        break;
      }
      parseChunk(extraction.inner, result);
      index = extraction.end + 1;
      continue;
    }

    if (char === ")") {
      result.askReasons.push("unparseable command: unmatched ')'");
      index += 1;
      continue;
    }

    if (char === ";") {
      flush();
      index += 1;
      continue;
    }

    if (char === "&") {
      if (chunk[index + 1] === "&") {
        flush();
        index += 2;
        continue;
      }
      if (chunk[index + 1] === ">") {
        result.askReasons.push("redirection '&>'");
        current += chunk.slice(index, index + 2);
        index += 2;
        continue;
      }
      flush();
      index += 1;
      continue;
    }

    if (char === "|") {
      if (chunk[index + 1] === "|" || chunk[index + 1] === "&") {
        flush();
        index += 2;
        continue;
      }
      flush();
      index += 1;
      continue;
    }

    if (char === "\n" || char === "\r") {
      flush();
      index += 1;
      continue;
    }

    current += char;
    index += 1;
  }

  flush();
}

export function analyzeCommand(command: string): CommandAnalysis {
  const result: MutableAnalysis = {
    segments: [],
    askReasons: [],
  };
  parseChunk(command, result);
  return {
    segments: result.segments,
    askReasons: [...new Set(result.askReasons)],
  };
}
