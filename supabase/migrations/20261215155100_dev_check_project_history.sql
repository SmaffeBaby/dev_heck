create table public.dev_check_project_history (
    scope text not null check (scope in ('production', 'development')),
    environment text not null check (environment in ('dev', 'crm')),
    sampled_at bigint not null,
    projects jsonb not null check (jsonb_typeof(projects) = 'object'),
    primary key (scope, environment, sampled_at)
);

alter table public.dev_check_project_history enable row level security;
revoke all on table public.dev_check_project_history from public, anon, authenticated, service_role;
grant select, insert, delete on table public.dev_check_project_history to service_role;

create function public.dev_check_record_project_history(target_scope text, observed_at bigint, readings jsonb) returns void
language sql
set search_path = ''
as $$
    insert into public.dev_check_project_history (scope, environment, sampled_at, projects)
    select target_scope, reading.environment, observed_at, reading.projects
    from jsonb_to_recordset(readings) as reading(environment text, projects jsonb)
    on conflict do nothing;

    delete from public.dev_check_project_history
    where scope = target_scope and environment in ('dev', 'crm')
        and sampled_at < observed_at - 86400000;
$$;

create function public.dev_check_read_project_history(
    target_scope text, target_environment text, target_project text, since bigint
) returns jsonb
language sql stable
set search_path = ''
as $$
    select coalesce(jsonb_agg(
        jsonb_build_object('time', sampled_at, 'cpuPercent', projects -> target_project -> 'cpuPercent',
                           'ramBytes', projects -> target_project -> 'ramBytes') order by sampled_at
    ), '[]'::jsonb)
    from public.dev_check_project_history
    where scope = target_scope and environment = target_environment and sampled_at >= since
        and projects ? target_project;
$$;

revoke all on function public.dev_check_record_project_history(text, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.dev_check_read_project_history(text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.dev_check_record_project_history(text, bigint, jsonb) to service_role;
grant execute on function public.dev_check_read_project_history(text, text, text, bigint) to service_role;
