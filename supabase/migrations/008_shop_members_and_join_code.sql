-- ============================================================================
-- Migration 008: Multi-User Shop Access (Shop Members & Join Code)
-- Run this script in Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Helper to generate readable 8-char join codes (e.g. ALT-7K3M)
create or replace function public.generate_shop_join_code()
returns text
language plpgsql
as $$
declare
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  i integer;
begin
  loop
    v_code := 'ALT-';
    for i in 1..4 loop
      v_code := v_code || substr(v_chars, floor(random() * length(v_chars) + 1)::integer, 1);
    end loop;
    exit when not exists (select 1 from public.shops where join_code = v_code);
  end loop;
  return v_code;
end;
$$;

-- 2. Add join_code column to shops and backfill existing shops
alter table public.shops
  add column if not exists join_code text;

update public.shops
set join_code = public.generate_shop_join_code()
where join_code is null or trim(join_code) = '';

alter table public.shops
  alter column join_code set default public.generate_shop_join_code();

create unique index if not exists idx_shops_join_code
  on public.shops (upper(join_code));

-- 3. Allow 'member' role in profiles and create shop_members table
alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check check (role in ('owner', 'member'));

create table if not exists public.shop_members (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  user_email text,
  created_at timestamptz not null default now(),
  unique (shop_id, user_id)
);

create index if not exists idx_shop_members_user_id on public.shop_members(user_id);
create index if not exists idx_shop_members_shop_id on public.shop_members(shop_id);

-- Backfill existing shop owners into shop_members
insert into public.shop_members (shop_id, user_id, role, user_email)
select s.id, s.owner_id, 'owner', u.email
from public.shops s
left join auth.users u on u.id = s.owner_id
on conflict (shop_id, user_id) do update
  set role = 'owner',
      user_email = coalesce(excluded.user_email, public.shop_members.user_email);

-- 4. Update is_shop_owner() so both owners AND shop_members pass RLS & RPC checks
create or replace function public.is_shop_owner(target_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.shops s
    where s.id = target_shop_id
      and s.owner_id = auth.uid()
  )
  or exists (
    select 1
    from public.shop_members m
    where m.shop_id = target_shop_id
      and m.user_id = auth.uid()
  );
$$;

-- Update shops RLS so members can read & update their joined shop
drop policy if exists "shops_owner_all" on public.shops;
create policy "shops_owner_all" on public.shops
  for all
  using (public.is_shop_owner(id))
  with check (public.is_shop_owner(id));

-- Enable RLS on shop_members
alter table public.shop_members enable row level security;

drop policy if exists "shop_members_select_same_shop" on public.shop_members;
create policy "shop_members_select_same_shop" on public.shop_members
  for select
  using (public.is_shop_owner(shop_id) or user_id = auth.uid());

drop policy if exists "shop_members_owner_manage" on public.shop_members;
create policy "shop_members_owner_manage" on public.shop_members
  for all
  using (
    exists (
      select 1 from public.shops s
      where s.id = shop_id and s.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.shops s
      where s.id = shop_id and s.owner_id = auth.uid()
    )
  );

-- 5. Update bootstrap_owner_shop() to respect profiles.shop_id / membership first
create or replace function public.bootstrap_owner_shop()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_shop_id uuid;
  v_unit_g uuid;
  v_unit_kg uuid;
  v_unit_ml uuid;
  v_unit_l uuid;
  v_unit_piece uuid;
  v_unit_pack uuid;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  -- Check active shop in profiles first (if user joined a shop)
  select p.shop_id into v_shop_id
  from public.profiles p
  where p.id = v_user_id
    and p.shop_id is not null
    and public.is_shop_owner(p.shop_id)
  limit 1;

  if v_shop_id is not null then
    return v_shop_id;
  end if;

  -- Check membership or owned shop
  select s.id into v_shop_id
  from public.shops s
  where s.owner_id = v_user_id
     or exists (
       select 1 from public.shop_members m
       where m.shop_id = s.id and m.user_id = v_user_id
     )
  order by (s.owner_id = v_user_id) desc, s.created_at asc
  limit 1;

  if v_shop_id is not null then
    update public.profiles set shop_id = v_shop_id where id = v_user_id;
    return v_shop_id;
  end if;

  -- Otherwise create a new shop for first-time user
  select email into v_email from auth.users where id = v_user_id;

  insert into public.shops (owner_id, name, default_bottle_ml, join_code)
  values (v_user_id, 'Alt Cha', 380, public.generate_shop_join_code())
  returning id into v_shop_id;

  insert into public.shop_members (shop_id, user_id, role, user_email)
  values (v_shop_id, v_user_id, 'owner', v_email)
  on conflict (shop_id, user_id) do nothing;

  insert into public.profiles (id, shop_id, full_name, role)
  values (v_user_id, v_shop_id, coalesce(split_part(v_email, '@', 1), 'Owner'), 'owner')
  on conflict (id) do update set shop_id = excluded.shop_id;

  insert into public.app_settings (shop_id)
  values (v_shop_id)
  on conflict (shop_id) do nothing;

  insert into public.units (shop_id, code, name, unit_type, is_base) values
    (v_shop_id, 'g', 'กรัม', 'weight', true) returning id into v_unit_g;
  insert into public.units (shop_id, code, name, unit_type, is_base) values
    (v_shop_id, 'kg', 'กิโลกรัม', 'weight', false) returning id into v_unit_kg;
  insert into public.units (shop_id, code, name, unit_type, is_base) values
    (v_shop_id, 'ml', 'มิลลิลิตร', 'volume', true) returning id into v_unit_ml;
  insert into public.units (shop_id, code, name, unit_type, is_base) values
    (v_shop_id, 'L', 'ลิตร', 'volume', false) returning id into v_unit_l;
  insert into public.units (shop_id, code, name, unit_type, is_base) values
    (v_shop_id, 'piece', 'ชิ้น / ขวด', 'count', true) returning id into v_unit_piece;
  insert into public.units (shop_id, code, name, unit_type, is_base) values
    (v_shop_id, 'pack', 'แพ็ก', 'count', false) returning id into v_unit_pack;

  insert into public.unit_conversions (shop_id, from_unit_id, to_unit_id, multiplier) values
    (v_shop_id, v_unit_kg, v_unit_g, 1000),
    (v_shop_id, v_unit_l, v_unit_ml, 1000)
  on conflict do nothing;

  insert into public.ingredient_categories (shop_id, name, sort_order) values
    (v_shop_id, 'ผลไม้สด', 1),
    (v_shop_id, 'ใบชา / ผงชา', 2),
    (v_shop_id, 'ไซรัป / น้ำเชื่อม / น้ำผึ้ง', 3),
    (v_shop_id, 'น้ำแข็ง / น้ำกรอง', 4),
    (v_shop_id, 'ท็อปปิ้ง / อื่นๆ', 5)
  on conflict do nothing;

  insert into public.packaging_categories (shop_id, name, sort_order) values
    (v_shop_id, 'ขวด 380ml', 1),
    (v_shop_id, 'ฝาขวด / ซีล', 2),
    (v_shop_id, 'สติกเกอร์ / ฉลาก', 3),
    (v_shop_id, 'ถุงหิ้ว / หลอด', 4),
    (v_shop_id, 'บรรจุภัณฑ์ Delivery', 5)
  on conflict do nothing;

  return v_shop_id;
end;
$$;

-- 6. RPC: Join a shop using its join_code and set it as active shop
create or replace function public.join_shop_by_code(p_join_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_shop_id uuid;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  select id into v_shop_id
  from public.shops
  where upper(join_code) = upper(trim(coalesce(p_join_code, '')))
  limit 1;

  if v_shop_id is null then
    raise exception 'ไม่พบรหัสร้านนี้ กรุณาตรวจสอบรหัสอีกครั้ง';
  end if;

  select email into v_email from auth.users where id = v_user_id;

  insert into public.shop_members (shop_id, user_id, role, user_email)
  values (v_shop_id, v_user_id, 'member', v_email)
  on conflict (shop_id, user_id) do update
    set user_email = coalesce(excluded.user_email, public.shop_members.user_email);

  insert into public.profiles (id, shop_id, full_name, role)
  values (v_user_id, v_shop_id, coalesce(split_part(v_email, '@', 1), 'Member'), 'member')
  on conflict (id) do update set shop_id = excluded.shop_id;

  return v_shop_id;
end;
$$;

-- 7. RPC: Switch active shop for users who belong to multiple shops
create or replace function public.switch_active_shop(p_shop_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
begin
  if v_user_id is null or not public.is_shop_owner(p_shop_id) then
    raise exception 'ไม่มีสิทธิ์เข้าถึงร้านนี้';
  end if;

  select email into v_email from auth.users where id = v_user_id;

  insert into public.profiles (id, shop_id, full_name, role)
  values (v_user_id, p_shop_id, coalesce(split_part(v_email, '@', 1), 'Member'), 'member')
  on conflict (id) do update set shop_id = excluded.shop_id;

  return true;
end;
$$;

-- 8. RPC: Regenerate join code
create or replace function public.regenerate_shop_join_code(p_shop_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_code text;
begin
  if auth.uid() is null or not public.is_shop_owner(p_shop_id) then
    raise exception 'Unauthorized';
  end if;

  v_new_code := public.generate_shop_join_code();
  update public.shops
  set join_code = v_new_code
  where id = p_shop_id;

  return v_new_code;
end;
$$;

-- 9. RPC: Remove a member (only shop owner)
create or replace function public.remove_shop_member(
  p_shop_id uuid,
  p_member_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_id uuid;
begin
  select owner_id into v_owner_id from public.shops where id = p_shop_id;
  if v_owner_id is null or v_owner_id <> auth.uid() then
    raise exception 'เฉพาะเจ้าของร้านเท่านั้นที่ลบสมาชิกได้';
  end if;
  if p_member_user_id = v_owner_id then
    raise exception 'ไม่สามารถลบเจ้าของร้านออกได้';
  end if;

  delete from public.shop_members
  where shop_id = p_shop_id and user_id = p_member_user_id;

  -- Switch removed member's profile back to another shop they belong to, or remove profile row
  if exists (
    select 1 from public.shops s
    where s.owner_id = p_member_user_id and s.id <> p_shop_id
  ) then
    update public.profiles
    set shop_id = (
      select s.id from public.shops s
      where s.owner_id = p_member_user_id and s.id <> p_shop_id
      order by s.created_at asc
      limit 1
    )
    where id = p_member_user_id and shop_id = p_shop_id;
  else
    delete from public.profiles
    where id = p_member_user_id and shop_id = p_shop_id;
  end if;

  return true;
end;
$$;

grant execute on function public.generate_shop_join_code() to authenticated;
grant execute on function public.join_shop_by_code(text) to authenticated;
grant execute on function public.switch_active_shop(uuid) to authenticated;
grant execute on function public.regenerate_shop_join_code(uuid) to authenticated;
grant execute on function public.remove_shop_member(uuid, uuid) to authenticated;
