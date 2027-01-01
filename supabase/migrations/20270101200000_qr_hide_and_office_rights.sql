-- KØRT LIVE 2027-01-01.
-- QR: slettede koder skjules, kontoret retter og sletter, og tælleren kan følge med til store events.
-- *** KØRES PÅ MAIN (ilbjytyukicbssqftmma) FØR siden udgives: den nye side spørger på deleted_at. ***
-- Den gamle side virker stadig bagefter, men kan ikke slette koder, før den nye er ude.
--
-- Rollback: drop de nye policies, og kør LOCK-blokken i 20261117190000_qr_rpcs.sql igen. Kolonnen må blive stående.

begin;

-- 1) «Slet» skjuler koden, så den kan hentes tilbage.
alter table public.qr_codes add column if not exists deleted_at timestamptz;
comment on column public.qr_codes.deleted_at is 'Slettet i QR-værktøjet. Koden virker ikke, men kan hentes tilbage.';

create or replace function public.qr_resolve_activity(p_id text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
           'id', c.id,
           'name', c.name,
           'description', c.description,
           'target', c.target,
           'scan_count', c.scan_count)
    from public.qr_codes c
   where c.id = p_id
     and c.type = 'activity'
     and c.deleted_at is null
     and length(coalesce(p_id, '')) between 1 and 64
   limit 1;
$$;

-- 2) Loftet pr. kode pr. time hæves fra 300 til 5000. Resten er som før, og slettede koder tælles ikke.
create or replace function public.qr_log_scan(p_qr_id text, p_source text default 'url', p_device_id text default null)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  c_dedupe_window constant interval := interval '10 seconds';
  c_hourly_cap    constant int := 5000;
  v_count  int;
  v_source text := case when p_source in ('url', 'scanner') then p_source else 'url' end;
  v_device text := nullif(left(btrim(coalesce(p_device_id, '')), 64), '');
begin
  select scan_count into v_count
    from public.qr_codes
   where id = p_qr_id and type = 'activity' and deleted_at is null
   for update;
  if not found then
    return 0;
  end if;

  if v_device is not null and exists (
       select 1 from public.qr_scans
        where qr_id = p_qr_id and device_id = v_device
          and scanned_at > now() - c_dedupe_window) then
    return coalesce(v_count, 0);
  end if;

  if (select count(*) from public.qr_scans
       where qr_id = p_qr_id and scanned_at > now() - interval '1 hour') >= c_hourly_cap then
    return coalesce(v_count, 0);
  end if;

  insert into public.qr_scans (qr_id, source, device_id) values (p_qr_id, v_source, v_device);
  update public.qr_codes
     set scan_count = coalesce(scan_count, 0) + 1,
         last_scan  = now()
   where id = p_qr_id
  returning scan_count into v_count;
  return coalesce(v_count, 0);
end;
$$;

-- 3) Alle medarbejdere kan se og lave koder. Kontoret retter, skjuler, nulstiller og rydder op i mapper.
--    Ingen kan slette en kode helt fra en app (derfor ingen delete-regel på qr_codes).
--    Scanninger skrives kun af qr_log_scan.
drop policy if exists qr_codes_staff_all on public.qr_codes;
drop policy if exists qr_codes_staff_read on public.qr_codes;
drop policy if exists qr_codes_staff_insert on public.qr_codes;
drop policy if exists qr_codes_office_update on public.qr_codes;
create policy qr_codes_staff_read on public.qr_codes for select using ((select public.is_staff()));
create policy qr_codes_staff_insert on public.qr_codes for insert with check ((select public.is_staff()));
create policy qr_codes_office_update on public.qr_codes for update using ((select public.is_office_staff())) with check ((select public.is_office_staff()));

drop policy if exists qr_sections_staff_all on public.qr_sections;
drop policy if exists qr_sections_staff_read on public.qr_sections;
drop policy if exists qr_sections_staff_insert on public.qr_sections;
drop policy if exists qr_sections_office_delete on public.qr_sections;
create policy qr_sections_staff_read on public.qr_sections for select using ((select public.is_staff()));
create policy qr_sections_staff_insert on public.qr_sections for insert with check ((select public.is_staff()));
create policy qr_sections_office_delete on public.qr_sections for delete using ((select public.is_office_staff()));

drop policy if exists qr_scans_staff_all on public.qr_scans;
drop policy if exists qr_scans_staff_read on public.qr_scans;
drop policy if exists qr_scans_office_delete on public.qr_scans;
create policy qr_scans_staff_read on public.qr_scans for select using ((select public.is_staff()));
create policy qr_scans_office_delete on public.qr_scans for delete using ((select public.is_office_staff()));

commit;
