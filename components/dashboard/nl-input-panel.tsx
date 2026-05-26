'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from '@/components/ui/dialog'
import { parseNaturalLanguageInput } from '@/actions/nl-parse'
import { searchEntraUsers, getTenantDomain } from '@/actions/execute'
import { runJoiner } from '@/actions/joiner'
import { runLeaver } from '@/actions/leaver'
import { runMover } from '@/actions/mover'
import type { NlActionPlanOutput } from '@/lib/ai/schemas'
import type { EntraUserSummary } from '@/actions/execute'
import { Sparkles, Loader2, ChevronRight, ArrowLeft, CheckCircle2, XCircle, Search, User } from 'lucide-react'
import { cn } from '@/lib/utils'

// ── Types ────────────────────────────────────────────────────────────────────

type Step = 'plan' | 'form' | 'result'

interface ExecuteResult {
  success: boolean
  message: string
  operationId?: string
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const CONFIDENCE_VARIANT: Record<string, 'default' | 'warning' | 'destructive' | 'success'> = {
  high: 'success',
  medium: 'warning',
  low: 'destructive',
}

function parseName(displayName: string) {
  const parts = displayName.trim().split(/\s+/)
  const firstName = parts[0] ?? ''
  const lastName = parts.slice(1).join(' ') || firstName
  return { firstName, lastName }
}

function toUpnPrefix(given: string, family: string) {
  return `${given}.${family}`.toLowerCase().replace(/[^a-z0-9.]/g, '')
}

// ── Joiner form ──────────────────────────────────────────────────────────────

function JoinerForm({
  plan,
  onExecute,
  executing,
}: {
  plan: NlActionPlanOutput
  onExecute: (data: Parameters<typeof runJoiner>[0]) => void
  executing: boolean
}) {
  const { firstName: defaultFirst, lastName: defaultLast } = parseName(plan.subjectDisplayName)
  const extracted = plan.extractedData ?? {}

  const [firstName, setFirstName] = React.useState(defaultFirst)
  const [lastName, setLastName] = React.useState(defaultLast)
  const [jobTitle, setJobTitle] = React.useState(String(extracted.jobTitle ?? extracted.job_title ?? ''))
  const [department, setDepartment] = React.useState(String(extracted.department ?? ''))
  const [domain, setDomain] = React.useState<string | null>(null)
  const [loadingDomain, setLoadingDomain] = React.useState(true)

  React.useEffect(() => {
    getTenantDomain().then((r) => {
      if (r.success) setDomain(r.data)
      setLoadingDomain(false)
    })
  }, [])

  const upn = domain
    ? `${toUpnPrefix(firstName, lastName)}@${domain}`
    : '…'

  function handleSubmit() {
    if (!domain || !firstName || !lastName) return
    const displayName = `${firstName} ${lastName}`.trim()
    onExecute({
      displayName,
      userPrincipalName: upn,
      firstName,
      lastName,
      jobTitle: jobTitle || undefined,
      department: department || undefined,
      groupIds: [],
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name">
          <input
            className="input"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            disabled={executing}
          />
        </Field>
        <Field label="Last name">
          <input
            className="input"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            disabled={executing}
          />
        </Field>
      </div>

      <Field label="User Principal Name (UPN)">
        <input
          className="input font-mono text-sm bg-muted/50"
          value={upn}
          readOnly
        />
        {loadingDomain && <p className="text-xs text-muted-foreground mt-1">Fetching tenant domain…</p>}
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Job title">
          <input
            className="input"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            placeholder="e.g. Software Engineer"
            disabled={executing}
          />
        </Field>
        <Field label="Department">
          <input
            className="input"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            placeholder="e.g. Engineering"
            disabled={executing}
          />
        </Field>
      </div>

      <Button
        onClick={handleSubmit}
        disabled={executing || loadingDomain || !firstName || !lastName}
        className="w-full gap-2"
      >
        {executing ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
        {executing ? 'Creating user in Entra ID…' : 'Execute Joiner'}
      </Button>
    </div>
  )
}

// ── User search (shared by Leaver + Mover) ───────────────────────────────────

function UserSearch({
  onSelect,
  disabled,
}: {
  onSelect: (user: EntraUserSummary) => void
  disabled?: boolean
}) {
  const [query, setQuery] = React.useState('')
  const [results, setResults] = React.useState<EntraUserSummary[]>([])
  const [searching, setSearching] = React.useState(false)
  const [selected, setSelected] = React.useState<EntraUserSummary | null>(null)

  async function handleSearch() {
    if (query.trim().length < 2) return
    setSearching(true)
    const r = await searchEntraUsers({ query: query.trim() })
    setSearching(false)
    if (r.success) setResults(r.data)
  }

  function handleSelect(user: EntraUserSummary) {
    setSelected(user)
    setResults([])
    onSelect(user)
  }

  return (
    <div className="flex flex-col gap-2">
      <Field label="Search user in Entra ID">
        <div className="flex gap-2">
          <input
            className="input flex-1"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a name… (min 2 chars)"
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            disabled={disabled}
          />
          <Button variant="outline" size="sm" onClick={handleSearch} disabled={searching || query.trim().length < 2 || disabled} className="gap-1 shrink-0">
            {searching ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
            Search
          </Button>
        </div>
      </Field>

      {results.length > 0 && (
        <div className="rounded-md border divide-y text-sm max-h-48 overflow-y-auto">
          {results.map((u) => (
            <button
              key={u.id}
              className="w-full flex items-start gap-3 px-3 py-2 hover:bg-muted/50 text-left transition-colors"
              onClick={() => handleSelect(u)}
            >
              <User className="size-4 mt-0.5 shrink-0 text-muted-foreground" />
              <div>
                <p className="font-medium leading-tight">{u.displayName}</p>
                <p className="text-xs text-muted-foreground">{u.userPrincipalName}</p>
                {u.jobTitle && <p className="text-xs text-muted-foreground">{u.jobTitle}{u.department ? ` · ${u.department}` : ''}</p>}
              </div>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="rounded-md border bg-muted/30 px-3 py-2 flex items-center gap-2 text-sm">
          <CheckCircle2 className="size-4 text-green-600 shrink-0" />
          <div>
            <span className="font-medium">{selected.displayName}</span>
            <span className="text-muted-foreground ml-2 text-xs">{selected.userPrincipalName}</span>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Leaver form ──────────────────────────────────────────────────────────────

function LeaverForm({
  plan,
  onExecute,
  executing,
}: {
  plan: NlActionPlanOutput
  onExecute: (data: Parameters<typeof runLeaver>[0]) => void
  executing: boolean
}) {
  const [selectedUser, setSelectedUser] = React.useState<EntraUserSummary | null>(null)
  const [reason, setReason] = React.useState('')

  // Pre-fill search with subject name from plan
  const [prefilled] = React.useState(plan.subjectDisplayName)

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-md bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
        ⚠️ An AI risk assessment will run before execution. Score ≥ 7 will block and send a Slack approval request.
      </div>

      <UserSearch onSelect={setSelectedUser} disabled={executing} />

      <Field label="Reason (optional)">
        <input
          className="input"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Resignation, contract end…"
          disabled={executing}
        />
      </Field>

      <Button
        onClick={() => {
          if (!selectedUser) return
          onExecute({
            subjectEntraId: selectedUser.id,
            subjectDisplayName: selectedUser.displayName,
            subjectUpn: selectedUser.userPrincipalName,
            reason: reason || undefined,
          })
        }}
        disabled={executing || !selectedUser}
        className="w-full gap-2"
        variant="destructive"
      >
        {executing ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
        {executing ? 'Running risk assessment…' : 'Execute Leaver'}
      </Button>

      {!selectedUser && (
        <p className="text-xs text-center text-muted-foreground">
          Search for <strong>{prefilled}</strong> above to proceed
        </p>
      )}
    </div>
  )
}

// ── Mover form ───────────────────────────────────────────────────────────────

function MoverForm({
  plan,
  onExecute,
  executing,
}: {
  plan: NlActionPlanOutput
  onExecute: (data: Parameters<typeof runMover>[0]) => void
  executing: boolean
}) {
  const [selectedUser, setSelectedUser] = React.useState<EntraUserSummary | null>(null)
  const extracted = plan.extractedData ?? {}
  const [jobTitle, setJobTitle] = React.useState(String(extracted.newJobTitle ?? extracted.jobTitle ?? extracted.job_title ?? ''))
  const [department, setDepartment] = React.useState(String(extracted.newDepartment ?? extracted.department ?? ''))

  return (
    <div className="flex flex-col gap-4">
      <UserSearch onSelect={setSelectedUser} disabled={executing} />

      <div className="grid grid-cols-2 gap-3">
        <Field label="New job title (optional)">
          <input
            className="input"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            placeholder="Leave blank to keep current"
            disabled={executing}
          />
        </Field>
        <Field label="New department (optional)">
          <input
            className="input"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            placeholder="Leave blank to keep current"
            disabled={executing}
          />
        </Field>
      </div>

      <Button
        onClick={() => {
          if (!selectedUser) return
          onExecute({
            subjectEntraId: selectedUser.id,
            updates: {
              jobTitle: jobTitle || undefined,
              department: department || undefined,
            },
            addGroupIds: [],
            removeGroupIds: [],
          })
        }}
        disabled={executing || !selectedUser}
        className="w-full gap-2"
      >
        {executing ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
        {executing ? 'Applying changes in Entra ID…' : 'Execute Mover'}
      </Button>
    </div>
  )
}

// ── Field wrapper ─────────────────────────────────────────────────────────────

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</label>
      {children}
    </div>
  )
}

// ── Main panel ────────────────────────────────────────────────────────────────

export function NlInputPanel() {
  const router = useRouter()
  const [text, setText] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [plan, setPlan] = React.useState<NlActionPlanOutput | null>(null)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [step, setStep] = React.useState<Step>('plan')
  const [executing, setExecuting] = React.useState(false)
  const [result, setResult] = React.useState<ExecuteResult | null>(null)

  const charCount = text.length
  const overLimit = charCount > 1000

  async function handleParse() {
    if (text.trim().length < 10 || overLimit) return
    setLoading(true)
    setError(null)
    const r = await parseNaturalLanguageInput({ text })
    setLoading(false)
    if (!r.success) { setError(r.error.message); return }
    setPlan(r.data.plan)
    setStep('plan')
    setResult(null)
    setDialogOpen(true)
  }

  function handleClose() {
    setDialogOpen(false)
    if (result?.success) {
      setText('')
      router.refresh()
    }
  }

  async function handleExecute(actionData: unknown) {
    if (!plan) return
    setExecuting(true)
    setStep('result')

    try {
      let r
      if (plan.operationType === 'joiner') {
        r = await runJoiner(actionData as Parameters<typeof runJoiner>[0])
        if (r.success) {
          setResult({ success: true, message: `User created in Entra ID. Temp password sent.`, operationId: r.data.operationId })
        } else {
          setResult({ success: false, message: r.error.message })
        }
      } else if (plan.operationType === 'leaver') {
        r = await runLeaver(actionData as Parameters<typeof runLeaver>[0])
        if (r.success) {
          const blocked = r.data.blocked
          setResult({
            success: true,
            message: blocked
              ? `Risk score ${r.data.riskScore}/10 — operation blocked. Approval request sent to Slack.`
              : `Offboarding complete. Account disabled, sessions revoked, licences removed.`,
            operationId: r.data.operationId,
          })
        } else {
          setResult({ success: false, message: r.error.message })
        }
      } else if (plan.operationType === 'mover') {
        r = await runMover(actionData as Parameters<typeof runMover>[0])
        if (r.success) {
          setResult({ success: true, message: `User attributes updated in Entra ID.`, operationId: r.data.operationId })
        } else {
          setResult({ success: false, message: r.error.message })
        }
      }
    } catch (e) {
      setResult({ success: false, message: e instanceof Error ? e.message : 'Unexpected error' })
    } finally {
      setExecuting(false)
    }
  }

  const operationLabel = plan
    ? { joiner: 'Joiner', mover: 'Mover', leaver: 'Leaver' }[plan.operationType] ?? plan.operationType
    : ''

  return (
    <>
      {/* ── Input area ───────────────────────────────────────────── */}
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Textarea
            placeholder={`Describe the identity event in plain language…\n\ne.g. "Sarah Johnson from Marketing is leaving the company next Friday. Please off-board her."`}
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={cn('resize-none pr-16', overLimit && 'border-destructive')}
            disabled={loading}
          />
          <span className={cn('absolute bottom-2 right-3 text-xs tabular-nums', overLimit ? 'text-destructive' : 'text-muted-foreground')}>
            {charCount}/1000
          </span>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end">
          <Button onClick={handleParse} disabled={loading || text.trim().length < 10 || overLimit} className="gap-2">
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            {loading ? 'Parsing…' : 'Parse with AI'}
          </Button>
        </div>
      </div>

      {/* ── Multi-step dialog ─────────────────────────────────────── */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        {plan && (
          <DialogContent className="max-w-2xl">

            {/* ── Step 1: Plan preview ─────────────────────────── */}
            {step === 'plan' && (
              <>
                <DialogHeader>
                  <div className="flex items-center gap-2 mb-1">
                    <Badge variant="secondary" className="uppercase tracking-wide text-[10px]">{operationLabel}</Badge>
                    <Badge variant={CONFIDENCE_VARIANT[plan.confidence] ?? 'default'}>{plan.confidence} confidence</Badge>
                  </div>
                  <DialogTitle>{plan.summary}</DialogTitle>
                  {plan.subjectDisplayName && <DialogDescription>Subject: {plan.subjectDisplayName}</DialogDescription>}
                </DialogHeader>
                <DialogBody>
                  {plan.clarificationNeeded && (
                    <div className="mb-4 rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
                      <strong>Clarification needed:</strong> {plan.clarificationNeeded}
                    </div>
                  )}
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-2">Planned steps</p>
                  <ol className="flex flex-col gap-1.5">
                    {plan.steps.map((s, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <ChevronRight className="size-3.5 mt-0.5 shrink-0 text-muted-foreground" />
                        {s}
                      </li>
                    ))}
                  </ol>
                </DialogBody>
                <DialogFooter>
                  <Button variant="outline" onClick={handleClose}>Close</Button>
                  <Button onClick={() => setStep('form')} className="gap-2">
                    Proceed to execute <ChevronRight className="size-4" />
                  </Button>
                </DialogFooter>
              </>
            )}

            {/* ── Step 2: Execution form ───────────────────────── */}
            {step === 'form' && (
              <>
                <DialogHeader>
                  <div className="flex items-center gap-2 mb-1">
                    <Badge variant="secondary" className="uppercase tracking-wide text-[10px]">{operationLabel}</Badge>
                    <span className="text-xs text-muted-foreground">Step 2 of 2 — confirm details</span>
                  </div>
                  <DialogTitle>Execute {operationLabel}</DialogTitle>
                  <DialogDescription>Review the details below then execute. This will make real changes in Entra ID.</DialogDescription>
                </DialogHeader>
                <DialogBody>
                  {plan.operationType === 'joiner' && (
                    <JoinerForm plan={plan} onExecute={handleExecute} executing={executing} />
                  )}
                  {plan.operationType === 'leaver' && (
                    <LeaverForm plan={plan} onExecute={handleExecute} executing={executing} />
                  )}
                  {plan.operationType === 'mover' && (
                    <MoverForm plan={plan} onExecute={handleExecute} executing={executing} />
                  )}
                </DialogBody>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setStep('plan')} disabled={executing} className="gap-1">
                    <ArrowLeft className="size-4" /> Back
                  </Button>
                </DialogFooter>
              </>
            )}

            {/* ── Step 3: Result ───────────────────────────────── */}
            {step === 'result' && (
              <>
                <DialogHeader>
                  <DialogTitle>{executing ? 'Executing…' : result?.success ? 'Operation complete' : 'Operation failed'}</DialogTitle>
                </DialogHeader>
                <DialogBody>
                  {executing ? (
                    <div className="flex items-center gap-3 py-4">
                      <Loader2 className="size-6 animate-spin text-muted-foreground" />
                      <p className="text-sm text-muted-foreground">Communicating with Microsoft Graph API…</p>
                    </div>
                  ) : result ? (
                    <div className={cn('flex items-start gap-3 rounded-lg p-4 text-sm', result.success ? 'bg-green-50 border border-green-200 text-green-800' : 'bg-red-50 border border-red-200 text-red-800')}>
                      {result.success
                        ? <CheckCircle2 className="size-5 shrink-0 mt-0.5 text-green-600" />
                        : <XCircle className="size-5 shrink-0 mt-0.5 text-red-600" />}
                      <div>
                        <p className="font-medium">{result.message}</p>
                        {result.operationId && (
                          <p className="text-xs mt-1 opacity-75">Operation ID: {result.operationId}</p>
                        )}
                      </div>
                    </div>
                  ) : null}
                </DialogBody>
                <DialogFooter>
                  {!executing && (
                    <>
                      {!result?.success && (
                        <Button variant="outline" onClick={() => setStep('form')}>
                          <ArrowLeft className="size-4 mr-1" /> Try again
                        </Button>
                      )}
                      <Button onClick={handleClose}>
                        {result?.success ? 'Done — view operations' : 'Close'}
                      </Button>
                    </>
                  )}
                </DialogFooter>
              </>
            )}

          </DialogContent>
        )}
      </Dialog>

      {/* ── Input style ───────────────────────────────────────────── */}
      <style>{`
        .input {
          width: 100%;
          border-radius: 0.375rem;
          border: 1px solid hsl(var(--border));
          background: hsl(var(--background));
          padding: 0.375rem 0.625rem;
          font-size: 0.875rem;
          outline: none;
          transition: box-shadow 0.15s;
        }
        .input:focus {
          box-shadow: 0 0 0 2px hsl(var(--ring));
        }
        .input:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
      `}</style>
    </>
  )
}
