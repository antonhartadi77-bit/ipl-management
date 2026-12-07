-- IPL Management schema for Supabase
-- Jalankan seluruh file ini di Supabase > SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'resident' check (role in ('admin','resident')),
  home_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.homes (
  id uuid primary key default gen_random_uuid(),
  house_number text not null unique,
  resident_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references public.homes(id) on delete cascade,
  period text not null check (period ~ '^[0-9]{4}-[0-9]{2}$'),
  amount integer not null default 55000 check (amount = 55000),
  status text not null default 'unpaid' check (status in ('unpaid','pending','paid')),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique(home_id, period)
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills(id) on delete cascade,
  transfer_reference text not null,
  status text not null default 'pending' check (status in ('pending','verified','rejected')),
  created_at timestamptz not null default now()
);

alter table public.profiles drop constraint if exists profiles_home_id_fkey;
alter table public.profiles add constraint profiles_home_id_fkey foreign key (home_id) references public.homes(id) on delete set null;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

alter table public.profiles enable row level security;
alter table public.homes enable row level security;
alter table public.bills enable row level security;
alter table public.payments enable row level security;

drop policy if exists "profile read own or admin" on public.profiles;
create policy "profile read own or admin" on public.profiles for select to authenticated
using (id = auth.uid() or public.is_admin());

drop policy if exists "admin update profiles" on public.profiles;
create policy "admin update profiles" on public.profiles for update to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "homes read" on public.homes;
create policy "homes read" on public.homes for select to authenticated
using (public.is_admin() or exists(select 1 from public.profiles p where p.id = auth.uid() and p.home_id = homes.id));

drop policy if exists "admin insert homes" on public.homes;
create policy "admin insert homes" on public.homes for insert to authenticated
with check (public.is_admin());

drop policy if exists "admin update homes" on public.homes;
create policy "admin update homes" on public.homes for update to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin delete homes" on public.homes;
create policy "admin delete homes" on public.homes for delete to authenticated
using (public.is_admin());

drop policy if exists "bills read own or admin" on public.bills;
create policy "bills read own or admin" on public.bills for select to authenticated
using (public.is_admin() or exists(select 1 from public.profiles p where p.id = auth.uid() and p.home_id = bills.home_id));

drop policy if exists "admin insert bills" on public.bills;
create policy "admin insert bills" on public.bills for insert to authenticated
with check (public.is_admin());

drop policy if exists "admin update bills" on public.bills;
create policy "admin update bills" on public.bills for update to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "resident submit payment" on public.payments;
create policy "resident submit payment" on public.payments for insert to authenticated
with check (
  status = 'pending' and exists(
    select 1 from public.bills b join public.profiles p on p.home_id = b.home_id
    where b.id = payments.bill_id and p.id = auth.uid() and b.status in ('unpaid','pending')
  )
);

drop policy if exists "payments read own or admin" on public.payments;
create policy "payments read own or admin" on public.payments for select to authenticated
using (public.is_admin() or exists(
  select 1 from public.bills b join public.profiles p on p.home_id = b.home_id
  where b.id = payments.bill_id and p.id = auth.uid()
));

drop policy if exists "admin update payments" on public.payments;
create policy "admin update payments" on public.payments for update to authenticated
using (public.is_admin()) with check (public.is_admin());

-- Secure resident action: submit transfer and set the related bill to pending.
create or replace function public.submit_ipl_payment(p_bill_id uuid, p_transfer_reference text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_home_id uuid;
  v_status text;
begin
  select b.home_id, b.status into v_home_id, v_status
  from public.bills b where b.id = p_bill_id;

  if v_home_id is null then
    raise exception 'Tagihan tidak ditemukan.';
  end if;
  if not exists(select 1 from public.profiles p where p.id = auth.uid() and p.home_id = v_home_id and p.role = 'resident') then
    raise exception 'Anda tidak memiliki akses ke tagihan ini.';
  end if;
  if v_status not in ('unpaid') then
    raise exception 'Tagihan ini tidak tersedia untuk konfirmasi transfer.';
  end if;
  if length(trim(coalesce(p_transfer_reference,''))) = 0 then
    raise exception 'Nomor referensi transfer wajib diisi.';
  end if;

  insert into public.payments (bill_id, transfer_reference, status)
  values (p_bill_id, trim(p_transfer_reference), 'pending');
  update public.bills set status = 'pending' where id = p_bill_id;
end;
$$;

revoke all on function public.submit_ipl_payment(uuid, text) from public;
grant execute on function public.submit_ipl_payment(uuid, text) to authenticated;

-- Optional sample homes (edit or remove before production)
insert into public.homes (house_number, resident_name) values
('A-01','Budi Santoso'),('A-02','Andi Pratama'),('A-03','Siti Rahma'),('A-04','Dewi Lestari'),
('B-01','Rizky Maulana'),('B-02','Rina Amelia'),('B-03','Agus Setiawan'),('B-04','Maya Putri')
on conflict (house_number) do nothing;

-- After creating your own account via the website, promote it to admin:
-- update public.profiles set role = 'admin', full_name = 'Nama Bendahara'
-- where id = (select id from auth.users where email = 'EMAIL_ADMIN_ANDA');
--
-- Link a resident account to a house:
-- update public.profiles set home_id = (select id from public.homes where house_number = 'A-01')
-- where id = (select id from auth.users where email = 'EMAIL_WARGA');
