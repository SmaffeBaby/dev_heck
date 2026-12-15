create table public.dev_check_disk_metrics (
    scope text not null check (scope in ('production', 'development')),
    kind text not null check (kind in ('projects', 'storage')),
    environment text not null check (environment in ('dev', 'crm')),
    value jsonb not null check (jsonb_typeof(value) = 'object'),
    collected_at bigint not null,
    primary key (scope, kind, environment)
);

alter table public.dev_check_disk_metrics enable row level security;
revoke all on table public.dev_check_disk_metrics from public, anon, authenticated, service_role;
grant select, insert, update on table public.dev_check_disk_metrics to service_role;

create function public.dev_check_save_disk_metrics(
    target_scope text, target_kind text, target_environment text, sample jsonb, observed_at bigint
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
    saved jsonb;
begin
    insert into public.dev_check_disk_metrics as existing (scope, kind, environment, value, collected_at)
    values (target_scope, target_kind, target_environment, sample, observed_at)
    on conflict (scope, kind, environment) do update
    set value = excluded.value, collected_at = excluded.collected_at
    where existing.collected_at <= excluded.collected_at and existing.value is distinct from excluded.value;

    select value into saved from public.dev_check_disk_metrics
    where scope = target_scope and kind = target_kind and environment = target_environment;
    return saved;
end;
$$;

revoke all on function public.dev_check_save_disk_metrics(text, text, text, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.dev_check_save_disk_metrics(text, text, text, jsonb, bigint) to service_role;
