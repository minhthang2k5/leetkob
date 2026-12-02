# Three runs of the same commit (PA#4 rubric criterion 1)

Commit `27b360a` (merge of PR #29), job `eval` run three times with `workflow_dispatch`:

| Folder | CI run |
|---|---|
| `run1/` | https://github.com/minhthang2k5/leetkob/actions/runs/46837010878 |
| `run2/` | https://github.com/minhthang2k5/leetkob/actions/runs/46838189515 |
| `run3/` | https://github.com/minhthang2k5/leetkob/actions/runs/46839264270 |

Each folder is the job's artifact as uploaded: predictions, `eval.mjs` summaries, the call log
(every call has a Gemini request id) and `cost.txt`. `comparison.md` is
`node scripts/compare-runs.mjs run1 run2 run3`. The gate never reads these files: it makes its
own predictions in the job.
