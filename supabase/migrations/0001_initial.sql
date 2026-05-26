-- ─────────────────────────────────────────────────────────────────────────────
-- 0001_initial.sql — IAM Sentinel schema
-- ─────────────────────────────────────────────────────────────────────────────

-- ENUMS
create type jml_operation_type as enum ('joiner', 'mover', 'leaver');

create type jml_operation_status as enum (
  'pending', 'awaiting_approval', 'executing',
  'completed', 'failed', 'blocked'
);

create type drift_severity as enum ('low', 'medium', 'high', 'critical');

create type drift_alert_status as enum (
  'open', 'acknowledged', 'resolved', 'false_positive'
);

-- ─── updated_at trigger function ─────────────────────────────────────────────
create or replace function set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ─── jml_operations ──────────────────────────────────────────────────────────
create table jml_operations (
  id                    uuid primary key default gen_random_uuid(),
  operation_type        jml_operation_type not null,
  status                jml_operation_status not null default 'pending',
  subject_entra_id      text not null,
  subject_display_name  text not null,
  subject_upn           text,
  actor_clerk_id        text not null,
  actor_display_name    text not null,
  nl_input              text,
  action_plan           jsonb not null,
  execution_result      jsonb,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  completed_at          timestamptz
);

alter table jml_operations enable row level security;

create policy "authenticated_read_operations"
  on jml_operations for select to authenticated using (true);

create policy "authenticated_insert_operations"
  on jml_operations for insert to authenticated
  with check (actor_clerk_id = auth.uid()::text);

create policy "authenticated_update_operations"
  on jml_operations for update to authenticated
  using (true) with check (true);

create policy "no_delete_operations"
  on jml_operations for delete to authenticated using (false);

create trigger trg_jml_operations_updated_at
  before update on jml_operations
  for each row execute function set_updated_at();

-- ─── risk_assessments ────────────────────────────────────────────────────────
create table risk_assessments (
  id                    uuid primary key default gen_random_uuid(),
  operation_id          uuid not null references jml_operations(id),
  risk_score            integer not null check (risk_score between 1 and 10),
  risk_reasoning        text not null,
  risk_factors          jsonb not null,
  entra_footprint       jsonb not null,
  model_used            text not null,
  blocks_execution      boolean not null generated always as (risk_score >= 7) stored,
  assessed_at           timestamptz not null default now(),
  approved_by_clerk_id  text,
  approved_at           timestamptz
);

alter table risk_assessments enable row level security;

create policy "authenticated_read_risk"
  on risk_assessments for select to authenticated using (true);

create policy "authenticated_insert_risk"
  on risk_assessments for insert to authenticated with check (true);

create policy "authenticated_update_risk"
  on risk_assessments for update to authenticated
  using (true) with check (true);

create policy "no_delete_risk"
  on risk_assessments for delete to authenticated using (false);

-- ─── approval_requests ───────────────────────────────────────────────────────
create table approval_requests (
  id                      uuid primary key default gen_random_uuid(),
  operation_id            uuid not null references jml_operations(id),
  risk_assessment_id      uuid not null references risk_assessments(id),
  requested_by_clerk_id   text not null,
  slack_message_ts        text,
  status                  text not null default 'pending'
                            check (status in ('pending', 'approved', 'denied', 'expired')),
  decided_by              text,
  decision_reason         text,
  created_at              timestamptz not null default now(),
  decided_at              timestamptz
);

alter table approval_requests enable row level security;

create policy "authenticated_read_approvals"
  on approval_requests for select to authenticated using (true);

create policy "authenticated_insert_approvals"
  on approval_requests for insert to authenticated with check (true);

create policy "authenticated_update_approvals"
  on approval_requests for update to authenticated
  using (true) with check (true);

create policy "no_delete_approvals"
  on approval_requests for delete to authenticated using (false);

-- ─── audit_evidence ──────────────────────────────────────────────────────────
create table audit_evidence (
  id                    uuid primary key default gen_random_uuid(),
  operation_id          uuid not null references jml_operations(id),
  risk_assessment_id    uuid references risk_assessments(id),
  actor_clerk_id        text not null,
  approver_chain        jsonb not null default '[]',
  pre_state             jsonb not null,
  post_state            jsonb,
  evidence_payload      jsonb not null,
  content_hash          text not null,
  created_at            timestamptz not null default now()
);

alter table audit_evidence enable row level security;

create policy "authenticated_read_audit"
  on audit_evidence for select to authenticated using (true);

create policy "service_insert_audit"
  on audit_evidence for insert to authenticated with check (true);

-- Append-only: no updates or deletes on audit evidence
create policy "no_update_audit"
  on audit_evidence for update to authenticated using (false);

create policy "no_delete_audit"
  on audit_evidence for delete to authenticated using (false);

-- ─── drift_baselines ─────────────────────────────────────────────────────────
create table drift_baselines (
  id                      uuid primary key default gen_random_uuid(),
  resource_type           text not null,
  resource_entra_id       text not null,
  resource_display_name   text not null,
  expected_state          jsonb not null,
  captured_at             timestamptz not null default now(),
  captured_by_clerk_id    text not null,
  is_active               boolean not null default true
);

alter table drift_baselines enable row level security;

create policy "authenticated_read_baselines"
  on drift_baselines for select to authenticated using (true);

create policy "authenticated_insert_baselines"
  on drift_baselines for insert to authenticated with check (true);

create policy "authenticated_update_baselines"
  on drift_baselines for update to authenticated
  using (true) with check (true);

create policy "no_delete_baselines"
  on drift_baselines for delete to authenticated using (false);

-- ─── drift_alerts ────────────────────────────────────────────────────────────
create table drift_alerts (
  id                      uuid primary key default gen_random_uuid(),
  baseline_id             uuid not null references drift_baselines(id),
  resource_type           text not null,
  resource_entra_id       text not null,
  resource_display_name   text not null,
  expected_state          jsonb not null,
  actual_state            jsonb not null,
  diff                    jsonb not null,
  severity                drift_severity not null,
  status                  drift_alert_status not null default 'open',
  detected_at             timestamptz not null default now(),
  acknowledged_by         text,
  acknowledged_at         timestamptz,
  resolved_at             timestamptz
);

alter table drift_alerts enable row level security;

create policy "authenticated_read_alerts"
  on drift_alerts for select to authenticated using (true);

create policy "authenticated_insert_alerts"
  on drift_alerts for insert to authenticated with check (true);

create policy "authenticated_update_alerts"
  on drift_alerts for update to authenticated
  using (true) with check (true);

create policy "no_delete_alerts"
  on drift_alerts for delete to authenticated using (false);

-- ─── Indexes ─────────────────────────────────────────────────────────────────
create index idx_jml_operations_status      on jml_operations(status);
create index idx_jml_operations_subject     on jml_operations(subject_entra_id);
create index idx_jml_operations_created     on jml_operations(created_at desc);
create index idx_risk_assessments_operation on risk_assessments(operation_id);
create index idx_approval_requests_status   on approval_requests(status);
create index idx_approval_requests_op       on approval_requests(operation_id);
create index idx_audit_evidence_operation   on audit_evidence(operation_id);
create index idx_drift_alerts_status        on drift_alerts(status);
create index idx_drift_alerts_detected      on drift_alerts(detected_at desc);
create index idx_drift_baselines_resource   on drift_baselines(resource_entra_id, resource_type);
