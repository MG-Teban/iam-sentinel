# Server Action Rules

## File structure
- One domain per file: `actions/joiner.ts`, `mover.ts`, `leaver.ts`, `approvals.ts`, `audit.ts`
- `'use server'` at top of every actions file
- Export named async functions only — no default exports

## Standard template
```ts
'use server'

import { z } from 'zod'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'

const InputSchema = z.object({
  // ... fields
})

export async function myAction(
  input: z.infer<typeof InputSchema>
): Promise<Result<OutputType, AppError>> {
  const parsed = InputSchema.safeParse(input)
  if (!parsed.success) {
    return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })
  }
  // ... implementation using parsed.data
}
```

## Testing
- Every Server Action file has a `tests/actions/<name>.test.ts`
- Mock Supabase client AND Graph client — never call real APIs in unit tests
- Cover: happy path, Zod validation failure, downstream Graph error, downstream Supabase error
