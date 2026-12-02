### Dev set (eval/leetkob-eval)

| Run | Pairs | Wrongful deductions | Recall | Unsure rate | eval.mjs |
|---|---|---|---|---|---|
| run1 | 102 | 0 | 100.0% (37/37) | 0.0% (0/102) | PASS |
| run2 | 102 | 0 | 97.3% (36/37) | 1.0% (1/102) | PASS |
| run3 | 102 | 0 | 100.0% (37/37) | 0.0% (0/102) | PASS |

- Recall: lowest 97.3%, highest 100.0%.
- Unsure rate: lowest 0.0%, highest 1.0%.
- Wrongful deductions: 0, 0, 0 (one per run).
- Pairs whose verdict changed between runs: **1** of 102.
  - `gcd-euclid/s07 C2`: violation → unsure → violation

### Our own cases (eval/own-cases)

| Run | Pairs | Wrongful deductions | Recall | Unsure rate | eval.mjs |
|---|---|---|---|---|---|
| run1 | 24 | 0 | 90.0% (9/10) | 0.0% (0/24) | PASS |
| run2 | 24 | 0 | 90.0% (9/10) | 0.0% (0/24) | PASS |
| run3 | 24 | 0 | 90.0% (9/10) | 0.0% (0/24) | PASS |

- Recall: lowest 90.0%, highest 90.0%.
- Unsure rate: lowest 0.0%, highest 0.0%.
- Wrongful deductions: 0, 0, 0 (one per run).
- Pairs whose verdict changed between runs: **0** of 24.

### Cost

| Run | Model calls | Input tokens | Output tokens | Cost (USD) |
|---|---|---|---|---|
| run1 | 50 | 58204 | 6768 | $0.034381 |
| run2 | 50 | 58204 | 7105 | $0.035224 |
| run3 | 50 | 58204 | 7238 | $0.035556 |
