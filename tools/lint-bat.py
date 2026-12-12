#!/usr/bin/env python3
"""Lint for Windows .bat files, for use without Windows (wine crashes in the cloud container).

Checks:
  - every line ends with CRLF, the file is plain ASCII
  - cmd.exe paren blocks: simulates how cmd closes a  ( ... )  block at the first
    unquoted, unescaped ')' and reports the "X was unexpected at this time." error
    cmd.exe would print, e.g. for  echo text (comment) more  inside an if-block
  - unbalanced blocks at end of file, goto/call targets that do not exist

Usage: python3 tools/lint-bat.py FILE.bat [...]   exit code 1 when something is wrong.
"""
import re
import sys

OPS = ('==', 'EQU', 'NEQ', 'LSS', 'LEQ', 'GTR', 'GEQ')


def tokens(s, i):
    """Yield (start, end, text) of whitespace separated words; quotes/^ keep words together."""
    n = len(s)
    while i < n:
        while i < n and s[i] in ' \t,;=' and not s.startswith('==', i):
            i += 1
        if i >= n:
            return
        j, q = i, False
        if s.startswith('==', i):
            yield i, i + 2, '=='
            i += 2
            continue
        while j < n:
            c = s[j]
            if c == '"':
                q = not q
            elif c == '^' and not q:
                j += 1
            elif not q and (c in ' \t' or s.startswith('==', j) or c in '()&|<>'):
                break
            j += 1
        if j == i:  # operator char
            j = i + 1
        yield i, j, s[i:j]
        i = j


def skip_if_condition(s, i):
    """i points after 'if'. Returns index where the if's command starts."""
    it = tokens(s, i)
    words = []
    for st, en, w in it:
        words.append((st, en, w))
        wl = w.lower()
        if wl in ('/i', 'not') and len(words) <= 2 + (words[0][2].lower() == '/i'):
            continue
        if wl in ('exist', 'defined', 'errorlevel', 'cmdextversion'):
            st2, en2, _ = next(it)
            return en2
        # comparison: A op B
        st2, en2, op = next(it)
        if op.upper() not in OPS:
            raise SyntaxError(f'{op} was unexpected at this time.')
        st3, en3, _ = next(it)
        return en3
    raise SyntaxError('The syntax of the command is incorrect.')


def lint(path):
    raw = open(path, 'rb').read()
    errs = []
    if re.search(rb'(?<!\r)\n', raw):
        errs.append('line endings: LF without CR (file must be CRLF)')
    try:
        raw.decode('ascii')
    except UnicodeDecodeError:
        errs.append('non-ASCII characters (use plain ASCII, no Polish letters)')
    text = raw.decode('latin-1').replace('\r\n', '\n').replace('\r', '\n')
    lines = text.split('\n')
    labels = {l.strip()[1:].split()[0].lower() for l in lines if l.strip().startswith(':') and not l.strip().startswith('::') and len(l.strip()) > 1}
    labels.add('eof')
    depth, block_start = 0, None
    for ln, line in enumerate(lines, 1):
        s = re.sub(r'%%|%[^%\s]*%|%~?[0-9a-zA-Z*]', 'X', line)  # crude percent expansion
        for m in re.finditer(r'\b(?:goto|call)\s+:?([^\s&|]+)', s, re.I):
            lab = m.group(1).lstrip(':').lower()
            if m.group(0).lower().startswith('call') and not m.group(0)[4:].strip().startswith(':'):
                continue
            if lab not in labels and '%' not in line:
                errs.append(f'{path}:{ln}: goto/call to missing label :{lab}')
        st = s.lstrip()
        if not st or st.lower().startswith(('rem ', 'rem\t', '::')) or st.lower() == 'rem' or (st.startswith(':') and depth == 0):
            continue
        try:
            i, cmdpos = 0, True
            n = len(s)
            while i < n:
                while i < n and s[i] in ' \t@':
                    i += 1
                if i >= n:
                    break
                if cmdpos and s[i] == '(':
                    if depth == 0:
                        block_start = ln
                    depth += 1
                    i += 1
                    continue
                if s[i] == ')' and depth > 0:
                    depth -= 1
                    i += 1
                    rest = s[i:].strip()
                    if rest and not re.match(r'(?i)(else\b|&|\||[0-9]?>|<|\))', rest):
                        word = rest.split()[0]
                        raise SyntaxError(f'{word} was unexpected at this time.')
                    m = re.match(r'(?i)\s*else\b', s[i:])
                    if m:
                        i += m.end()
                        cmdpos = True
                    continue
                if s[i] in '&|':
                    i += 1
                    if i < n and s[i] == s[i - 1]:
                        i += 1
                    cmdpos = True
                    continue
                # a command word
                m = re.match(r'(?i)(if|for|else)\b', s[i:])
                if cmdpos and m:
                    kw = m.group(1).lower()
                    if kw == 'if':
                        i = skip_if_condition(s, i + 2)
                        cmdpos = True
                        continue
                    if kw == 'else':
                        i += 4
                        cmdpos = True
                        continue
                    # for ... in (set) do
                    k = s.lower().find(' in ', i)
                    p = s.find('(', k)
                    q, j = False, p + 1
                    while j < n and not (s[j] == ')' and not q):
                        if s[j] == '"':
                            q = not q
                        j += 1
                    m2 = re.match(r'(?i)\s*do\b', s[j + 1:])
                    if k < 0 or p < 0 or not m2:
                        raise SyntaxError('The syntax of the command is incorrect. (for)')
                    i = j + 1 + m2.end()
                    cmdpos = True
                    continue
                # ordinary command: scan its arguments until & | or a block-closing )
                cmdpos = False
                q = False
                while i < n:
                    c = s[i]
                    if c == '"':
                        q = not q
                    elif c == '^' and not q:
                        i += 2
                        continue
                    elif not q and c in '&|':
                        break
                    elif not q and c == ')' and depth > 0:
                        break
                    i += 1
        except (SyntaxError, StopIteration) as e:
            msg = str(e) if isinstance(e, SyntaxError) else 'The syntax of the command is incorrect.'
            errs.append(f'{path}:{ln}: cmd.exe would stop here: "{msg}"\n    {line.strip()}')
            depth = 0
    if depth:
        errs.append(f'{path}: block opened on line {block_start} is never closed')
    return errs


def main(argv):
    bad = False
    for p in argv:
        errs = lint(p)
        print(f'{p}: ' + ('OK' if not errs else f'{len(errs)} problem(s)'))
        for e in errs:
            print('  ' + e)
        bad |= bool(errs)
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
