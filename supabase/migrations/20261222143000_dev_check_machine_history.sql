create table public.dev_check_machine_history (
    scope text not null check (scope in ('production', 'development')),
    environment text not null check (environment in ('dev', 'crm')),
    sampled_at bigint not null,
    cpu_percent double precision,
    ram_percent double precision,
    container_load jsonb check (jsonb_typeof(container_load) = 'object'),
    primary key (scope, environment, sampled_at)
);

create index dev_check_machine_history_scope_time_idx
    on public.dev_check_machine_history (scope, sampled_at desc);

alter table public.dev_check_machine_history enable row level security;
revoke all on table public.dev_check_machine_history from public, anon, authenticated, service_role;
grant select, insert, delete on table public.dev_check_machine_history to service_role;

create function public.dev_check_record_machine_history(target_scope text, observed_at bigint, readings jsonb) returns void
language sql
set search_path = ''
as $$
    insert into public.dev_check_machine_history (
        scope, environment, sampled_at, cpu_percent, ram_percent, container_load
    )
    select target_scope, reading.id, reading.time, reading."cpuPercent",
        reading."ramPercent", reading."containerLoad"
    from jsonb_to_recordset(readings) as reading(
        id text, time bigint, "cpuPercent" double precision,
        "ramPercent" double precision, "containerLoad" jsonb
    )
    where reading.time >= observed_at - 86400000
    on conflict do nothing;

    delete from public.dev_check_machine_history
    where scope = target_scope and sampled_at < observed_at - 86400000;
$$;

create function public.dev_check_read_machine_history(target_scope text, since bigint) returns jsonb
language sql stable
set search_path = ''
as $$
    select coalesce(jsonb_agg(
        jsonb_build_object('id', environment, 'time', sampled_at,
            'cpuPercent', cpu_percent, 'ramPercent', ram_percent,
            'containerLoad', container_load) order by sampled_at, environment
    ), '[]'::jsonb)
    from public.dev_check_machine_history
    where scope = target_scope and sampled_at >= since;
$$;

revoke all on function public.dev_check_record_machine_history(text, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.dev_check_read_machine_history(text, bigint) from public, anon, authenticated;
grant execute on function public.dev_check_record_machine_history(text, bigint, jsonb) to service_role;
grant execute on function public.dev_check_read_machine_history(text, bigint) to service_role;
