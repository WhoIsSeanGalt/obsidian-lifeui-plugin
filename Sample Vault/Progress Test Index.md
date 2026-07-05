# Progress Bar Test Suite

This index contains all the progress bar test scenarios. Each test is in a separate note to ensure proper YAML frontmatter rendering.

## Test Scenarios

### ✅ Working Cases
- [[2026-07-05 Manual KR Up Test]] - Manual key result with up direction
- [[2026-07-05 Manual KR Down Test]] - Manual key result with down direction  
- [[2026-07-05 Auto KR Test]] - Auto key result (task rollup placeholder)
- [[2026-07-04 Objective Progress Test]] - Objective progress (KR status count)
- [[2026-07-05 Project Progress Test]] - Project progress (task count placeholder)

### ❌ Error Cases
- [[Area Progress Test]] - Should show error (areas not supported)
- [[Unknown Object Test]] - Should show error (unknown object type)

## Test Instructions

1. Enable the LifeUI plugin
2. Open each test note individually
3. Verify progress bars render correctly
4. Try changing frontmatter values and check for live updates
5. Check console for any errors
6. Test on both desktop and mobile

## Expected Behaviors

- **Manual KR**: Blue (up) or red (down) progress bars with manual values
- **Auto KR**: Green progress bars (task parsing not implemented yet)
- **Objective**: Purple progress bars counting completed child KRs
- **Project**: Orange progress bars (task parsing not implemented yet)
- **Errors**: Clear error notices for unsupported types

## Development Status

- ✅ Manual KR progress working
- ✅ Objective progress working  
- ✅ Error handling working
- 🔄 Auto KR task parsing (placeholder)
- 🔄 Project task parsing (placeholder)
