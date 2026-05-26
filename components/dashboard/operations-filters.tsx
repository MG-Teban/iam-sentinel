'use client'

import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const TYPES = ['all', 'joiner', 'mover', 'leaver'] as const
const STATUSES = ['all', 'completed', 'blocked', 'failed', 'in_progress'] as const

export function OperationsFilters() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const currentType = searchParams.get('type') ?? 'all'
  const currentStatus = searchParams.get('status') ?? 'all'

  function setFilter(key: 'type' | 'status', value: string) {
    const params = new URLSearchParams(searchParams.toString())
    if (value === 'all') {
      params.delete(key)
    } else {
      params.set(key, value)
    }
    router.push(`${pathname}?${params.toString()}`)
  }

  return (
    <div className="flex flex-wrap gap-4">
      {/* Type filter */}
      <div className="flex items-center gap-1.5">
        <span className="text-xs text-muted-foreground font-medium mr-1">Type:</span>
        {TYPES.map((t) => (
          <Button
            key={t}
            size="xs"
            variant={currentType === t ? 'default' : 'outline'}
            onClick={() => setFilter('type', t)}
            className={cn('capitalize', currentType === t && '')}
          >
            {t}
          </Button>
        ))}
      </div>

      {/* Status filter */}
      <div className="flex items-center gap-1.5">
        <span className="text-xs text-muted-foreground font-medium mr-1">Status:</span>
        {STATUSES.map((s) => (
          <Button
            key={s}
            size="xs"
            variant={currentStatus === s ? 'default' : 'outline'}
            onClick={() => setFilter('status', s)}
            className="capitalize"
          >
            {s === 'in_progress' ? 'In progress' : s}
          </Button>
        ))}
      </div>
    </div>
  )
}
