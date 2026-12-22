create or replace function public.dev_check_read_project_history(
    target_scope text, target_environment text, target_project text, since bigint
) returns jsonb
language sql stable
set search_path = ''
as $$
    select coalesce(jsonb_agg(
        jsonb_build_object('time', sampled_at, 'cpuPercent', projects -> target_project -> 'cpuPercent',
                           'ramBytes', projects -> target_project -> 'ramBytes',
                           'containers', projects -> target_project -> 'containers') order by sampled_at
    ), '[]'::jsonb)
    from public.dev_check_project_history
    where scope = target_scope and environment = target_environment and sampled_at >= since
        and projects ? target_project;
$$;
