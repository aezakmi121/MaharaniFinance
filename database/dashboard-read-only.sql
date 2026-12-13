-- Read-only finance dashboard: one sign-in-protected function that returns all figures as JSON.
-- Changes nothing in the books. Only emails listed in dashboard_viewers can read.

create table if not exists public.dashboard_viewers (
  email text primary key,
  added_at timestamptz not null default now()
);
alter table public.dashboard_viewers enable row level security;
revoke all on public.dashboard_viewers from anon, authenticated;

create or replace function public.get_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare result jsonb;
begin
  if not exists (select 1 from dashboard_viewers where lower(email) = lower(auth.jwt() ->> 'email')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  with posted as (
  select jl.*, je.entry_date, je.event_id, fe.event_type, a.code, a.name acc_name, a.category, bu.code bu, p.name party
  from journal_lines jl
  join journal_entries je on je.id = jl.journal_id and je.status = 'posted'
  join accounts a on a.id = jl.account_id
  left join financial_events fe on fe.id = je.event_id
  left join business_units bu on bu.id = jl.business_unit_id
  left join parties p on p.id = jl.party_id
),
ev as (
  select fe.id, fe.event_type, fe.event_date, fe.description, bu.code bu,
         (select sum(debit) from posted where event_id = fe.id) amount,
         exists(select 1 from journal_entries r join journal_entries o on o.id = r.reversal_of where o.event_id = fe.id) undone
  from financial_events fe left join business_units bu on bu.id = fe.business_unit_id
)
select jsonb_build_object(
  'generated_at', now(),
  'balances', (select coalesce(jsonb_agg(x order by x.code, x.bu), '[]') from (
      select code, acc_name name, category, bu, round(sum(debit - credit), 2) amount
      from posted where category in ('asset','liability') group by 1,2,3,4) x),
  'monthly', (select coalesce(jsonb_agg(x), '[]') from (
      select to_char(entry_date, 'YYYY-MM') as month, bu, category, code, acc_name name,
             round(sum(case when category = 'income' then credit - debit else debit - credit end), 2) amount
      from posted where category in ('income','expense') group by 1,2,3,4,5) x),
  'sources', (select coalesce(jsonb_agg(x), '[]') from (
      select to_char(entry_date, 'YYYY-MM') as month, bu,
             case when code = '1040' then 'BOB account'
                  when code in ('1010','1020','1030') then acc_name
                  else coalesce(party, 'Someone') || ' (own money)' end source,
             round(sum(credit), 2) amount
      from posted
      where credit > 0
        and coalesce(event_type, '') not in ('money_transfer', 'expense_accrual', 'reversal')
        and not exists (select 1 from journal_entries r join journal_entries o on o.id = r.reversal_of where o.event_id = posted.event_id)
        and (code in ('1010','1020','1030','1040') or (code in ('2100','2200') and party is not null))
      group by 1,2,3) x),
  'activity', (select coalesce(jsonb_agg(x order by x.date desc, x.sort desc), '[]') from (
      select event_date as date, event_type type, bu, description, amount, undone, 1 n, id::text sort
      from ev where event_type <> 'farmer_settlement'
      union all
      select event_date, 'farmer_settlement', 'CC-MIRAI', 'Milk bought from farmers for the fortnight', sum(amount), false, count(*), event_date::text
      from ev where event_type = 'farmer_settlement' group by event_date
      order by 1 desc limit 200) x),
  'people', (select coalesce(jsonb_agg(x order by x.owed desc), '[]') from (
      select party person, bu, round(sum(credit), 2) paid_by_them, round(sum(debit), 2) paid_back,
             round(sum(credit - debit), 2) owed, min(entry_date) first_date
      from posted where code in ('2100','2200') and party is not null group by 1,2) x),
  'between_businesses', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from inter_business_balances i),
  'feed', (select coalesce(jsonb_agg(to_jsonb(f)), '[]') from feed_stock_on_hand f),
  'farmer_advances', (select coalesce(jsonb_agg(to_jsonb(f)), '[]') from farmer_advance_balances f),
  'store_days', (select coalesce(jsonb_agg(x order by x.date), '[]') from (
      select closing_date as date, reported_total total, cash_sales cash, upi_sales upi, credit_sales credit
      from store_daily_closings where closing_date > current_date - 90) x),
  'customer_collections', (select coalesce(jsonb_agg(x), '[]') from (
      select to_char(entry_date, 'YYYY-MM') as month, round(sum(credit), 2) collected, round(sum(debit), 2) new_credit
      from posted where code = '1100' group by 1) x),
  'farmer_cycles', (select coalesce(jsonb_agg(x order by x.cycle_end desc), '[]') from (
      select c.cycle_start, c.cycle_end, c.status,
        (select count(*) from farmer_settlement_lines l where l.cycle_id = c.id) farmers,
        (select round(sum(quantity_l), 1) from farmer_settlement_lines l where l.cycle_id = c.id) litres,
        (select round(sum(debit), 2) from posted where code = '5000' and entry_date between c.cycle_start and c.cycle_end) milk_cost,
        (select round(sum(credit - debit), 2) from posted where code = '4100' and entry_date between c.cycle_start and c.cycle_end) plant_sales,
        (select round(sum(credit - debit), 2) from posted where code = '2000' and entry_date between c.cycle_start and c.cycle_end + 20) still_to_pay
      from farmer_settlement_cycles c) x),
  'to_review', (select count(*) from finance_review_queue),
  'waiting', (select count(*) from finance_intake where status not in ('posted','cancelled'))
) into result;
  return result;
end;
$fn$;

revoke all on function public.get_dashboard() from public, anon;
grant execute on function public.get_dashboard() to authenticated;

insert into public.dashboard_viewers (email) values ('your-email@example.com') on conflict do nothing;
