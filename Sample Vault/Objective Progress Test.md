---
object: objective
---

# Objective Progress (KR Status Count)

This tests an objective that should count completed key results.

```lifeui-progress
```

## Expected Result
- Purple progress bar (objective type)
- Shows "X / Y (Z%)" where X = completed KRs, Y = total KRs
- Updates when child KRs change status to "done"

## Test Setup
This objective should count KRs that have this note as parent.
