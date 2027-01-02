import { describe, expect, it } from 'vitest';
import type { CheckConstraint } from '@leetkob/shared';
import { checkHardRule } from '../src/hard-rules';

const ban = (text: string): CheckConstraint => ({ id: 'c1', code: 'C1', text });

describe('PA#6 C1 — AST hard rules: local shadowing traps, headers, keywords, nested aliases', () => {
  describe('false-positive traps (must PASS)', () => {
    it('does not flag a local lambda named sort even with using namespace std', async () => {
      const code = [
        '#include <iostream>',
        '#include <vector>',
        'using namespace std;',
        'int main() {',
        '  vector<int> a = {3, 1, 2};',
        '  auto sort = [&](int l, int r) {',
        '    for (int i = l; i < r; ++i)',
        '      for (int j = i + 1; j <= r; ++j)',
        '        if (a[i] > a[j]) swap(a[i], a[j]);',
        '  };',
        '  sort(0, 2);',
        '  return 0;',
        '}'
      ].join('\n');

      const res = await checkHardRule(ban('Do not use `std::sort`.'), code);
      expect(res.verdict).toBe('PASS');
      expect(res.evidence).toEqual([]);
    });

    it('does not flag a function parameter named sort even with using namespace std', async () => {
      const code = [
        '#include <vector>',
        'using namespace std;',
        'template <typename Fn>',
        'void run(vector<int>& a, Fn sort) {',
        '  sort(a);',
        '}'
      ].join('\n');

      const res = await checkHardRule(ban('Do not use `std::sort`.'), code);
      expect(res.verdict).toBe('PASS');
    });

    it('does not flag banned header name inside comments or string literals', async () => {
      const code = [
        '#include <iostream>',
        '// Do not #include <algorithm>',
        'int main() {',
        '  const char* msg = "#include <algorithm>";',
        '  std::cout << msg;',
        '  return 0;',
        '}'
      ].join('\n');

      const res = await checkHardRule(ban('Do not use `<algorithm>`.'), code);
      expect(res.verdict).toBe('PASS');
    });

    it('does not flag new/delete/switch words inside comments, strings or identifiers', async () => {
      const code = [
        '#include <iostream>',
        '// avoid new, delete, switch',
        'int main() {',
        '  int newValue = 1;',
        '  int switchCount = 2;',
        '  const char* s = "new delete switch";',
        '  std::cout << newValue + switchCount << s;',
        '  return 0;',
        '}'
      ].join('\n');

      const res = await checkHardRule(
        ban('Do not use `new`, `delete`, or `switch`.'),
        code
      );
      expect(res.verdict).toBe('PASS');
    });
  });

  describe('disguised violations (must VIOLATION with accurate evidence)', () => {
    it('flags std::ranges::sort when std::sort is banned', async () => {
      const code = [
        '#include <algorithm>',
        '#include <vector>',
        'int main() {',
        '  std::vector<int> a = {3, 1, 2};',
        '  std::ranges::sort(a);',
        '  return 0;',
        '}'
      ].join('\n');

      const res = await checkHardRule(ban('Do not use `std::sort`.'), code);
      expect(res.verdict).toBe('VIOLATION');
      expect(res.source).toBe('HARD_RULE');
      expect(res.evidence.map((e) => e.line)).toContain(5);
    });

    it('flags nested namespace alias rg = std::ranges followed by rg::sort', async () => {
      const code = [
        '#include <algorithm>',
        '#include <vector>',
        'namespace s = std;',
        'namespace rg = s::ranges;',
        'int main() {',
        '  s::vector<int> a = {3, 1, 2};',
        '  rg::sort(a);',
        '  return 0;',
        '}'
      ].join('\n');

      const res = await checkHardRule(ban('Do not use `std::ranges::sort`.'), code);
      expect(res.verdict).toBe('VIOLATION');
      expect(res.evidence.map((e) => e.line)).toContain(7);
    });

    it('flags #include <algorithm> when `<algorithm>` header is banned', async () => {
      const code = [
        '#include <iostream>',
        '#include <algorithm>',
        'int main() {',
        '  return 0;',
        '}'
      ].join('\n');

      const res = await checkHardRule(ban('Do not use `<algorithm>`.'), code);
      expect(res.verdict).toBe('VIOLATION');
      expect(res.evidence).toEqual([{ line: 2, text: '#include <algorithm>' }]);
    });

    it('flags new, delete, and switch statements with exact line numbers', async () => {
      const code = [
        'int main() {',
        '  int* p = new int(5);',
        '  switch (*p) {',
        '    default: break;',
        '  }',
        '  delete p;',
        '  return 0;',
        '}'
      ].join('\n');

      const res = await checkHardRule(
        ban('Do not use `new`, `delete`, or `switch`.'),
        code
      );
      expect(res.verdict).toBe('VIOLATION');
      expect(res.evidence.map((e) => e.line)).toEqual([2, 3, 6]);
    });

    it('still flags std::sort when assigned to a local variable before call', async () => {
      const code = [
        '#include <algorithm>',
        '#include <vector>',
        'int main() {',
        '  std::vector<int> a = {3, 1, 2};',
        '  void (*sort)(int*, int*) = std::sort<int*>;',
        '  sort(a.data(), a.data() + a.size());',
        '  return 0;',
        '}'
      ].join('\n');

      const res = await checkHardRule(ban('Do not use `std::sort`.'), code);
      expect(res.verdict).toBe('VIOLATION');
      expect(res.evidence.map((e) => e.line)).toContain(5);
    });
  });
});
