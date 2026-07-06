---
aliases:
  - Objective Progress Test
object: objective
reason: Because
timespan: 2026-Q3
due: 2026-07-10
scheduled: 2026-07-06
start: 2026-07-05
done: 2026-07-05
cancelled: ""
created: 2026-07-04
parent: "[[Area Progress Test]]"
status: prepared
---
# Objective Progress (KR Status Count)

This tests an objective that should count completed key results.

```lifeui-progress
```
```lifeui-kanban
```
## Expected Result
- Purple progress bar (objective type)
- Shows "X / Y (Z%)" where X = completed KRs, Y = total KRs
- Updates when child KRs change status to "done"

## Test Setup
This objective should count KRs that have this note as parent.
