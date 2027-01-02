-- PaisaBachao Step 2 - Isolated PostgreSQL / Supabase RLS & Security Verification Suite
--
-- WARNING:
--   * Run ONLY against an isolated LOCAL or STAGING/TEST database AFTER applying 0001-0011.
--   * NEVER run against production Supabase!
--   * Wrapped in BEGIN ... ROLLBACK so zero test records persist even on success.
--
-- Actors tested:
--   1. Company A & Company B
--   2. Company A Admin & Company B Admin
--   3. Employee A & Employee B
--   4. Independent personal user
--   5. Platform Admin
--   6. Suspended employee (in Company A)
--   7. Former employee (`left` in Company A)
--   8. Anonymous user (`anon`)

begin;

set local search_path = public, extensions;

-- Deterministic synthetic UUIDs (safe inside rolled-back test transaction)
do $$
declare
  v_plat_admin uuid := '10000000-0000-4000-8000-000000000001';
  v_admin_a    uuid := '10000000-0000-4000-8000-000000000002';
  v_admin_b    uuid := '10000000-0000-4000-8000-000000000003';
  v_emp_a      uuid := '10000000-0000-4000-8000-000000000004';
  v_emp_b      uuid := '10000000-0000-4000-8000-000000000005';
  v_personal   uuid := '10000000-0000-4000-8000-000000000006';
  v_suspended  uuid := '10000000-0000-4000-8000-000000000007';
  v_former     uuid := '10000000-0000-4000-8000-000000000008';
  v_invitee    uuid := '10000000-0000-4000-8000-000000000009';
  v_fam_spouse uuid := '10000000-0000-4000-8000-000000000010';

  v_comp_a uuid;
  v_comp_b uuid;
  v_fam_id uuid;
  v_exp_emp_a_priv uuid;
  v_exp_emp_a_fam uuid;
  v_inv_res jsonb;
  v_raw_token text;
  v_expired_inv_id uuid;
  v_expired_token text := repeat('e', 64);
  v_count integer;
  v_err_caught boolean;
  v_brand jsonb;
  v_emp_a_member_id uuid;
begin
  -- ---------------------------------------------------------------------------
  -- SETUP (as postgres / migration owner)
  -- ---------------------------------------------------------------------------
  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values
    (v_plat_admin, 'platform-admin@test.invalid', '{"name":"Plat Admin"}'::jsonb, 'authenticated', 'authenticated'),
    (v_admin_a,    'admin-a@test.invalid',        '{"name":"Admin A"}'::jsonb,    'authenticated', 'authenticated'),
    (v_admin_b,    'admin-b@test.invalid',        '{"name":"Admin B"}'::jsonb,    'authenticated', 'authenticated'),
    (v_emp_a,      'emp-a@test.invalid',          '{"name":"Employee A"}'::jsonb, 'authenticated', 'authenticated'),
    (v_emp_b,      'emp-b@test.invalid',          '{"name":"Employee B"}'::jsonb, 'authenticated', 'authenticated'),
    (v_personal,   'personal@test.invalid',       '{"name":"Personal"}'::jsonb,   'authenticated', 'authenticated'),
    (v_suspended,  'suspended@test.invalid',      '{"name":"Suspended"}'::jsonb,  'authenticated', 'authenticated'),
    (v_former,     'former@test.invalid',         '{"name":"Former"}'::jsonb,     'authenticated', 'authenticated'),
    (v_invitee,    'invitee@test.invalid',        '{"name":"Invitee"}'::jsonb,    'authenticated', 'authenticated'),
    (v_fam_spouse, 'spouse@test.invalid',         '{"name":"Spouse"}'::jsonb,     'authenticated', 'authenticated');

  -- Provision platform admin via privileged DB role
  insert into public.platform_admins (user_id, role, is_active, notes)
  values (v_plat_admin, 'super_admin', true, 'Isolated test fixture');

  -- Personal + family financial fixtures for Employee A (must remain strictly private from Company A & Platform Admin!)
  insert into public.family_groups (name, owner_id, shared_monthly_budget)
  values ('Emp A Family', v_emp_a, 30000)
  returning id into v_fam_id;

  insert into public.family_members (family_id, user_id, display_name, role)
  values (v_fam_id, v_fam_spouse, 'Spouse', 'member')
  on conflict (family_id, user_id) do nothing;

  insert into public.expenses (user_id, visibility, description, amount, category)
  values (v_emp_a, 'private', 'Private Medical Bill', 1200, 'Health')
  returning id into v_exp_emp_a_priv;

  insert into public.expenses (user_id, family_id, visibility, description, amount, category)
  values (v_emp_a, v_fam_id, 'family', 'Shared Kirana', 850, 'Grocery')
  returning id into v_exp_emp_a_fam;

  -- Create Company A & Company B
  insert into public.companies (company_code, company_name, display_name, status, created_by)
  values ('TEST_A', 'Test Company A Ltd', 'Company A', 'active', v_plat_admin)
  returning id into v_comp_a;

  insert into public.companies (company_code, company_name, display_name, status, created_by)
  values ('TEST_B', 'Test Company B Ltd', 'Company B', 'active', v_plat_admin)
  returning id into v_comp_b;

  -- Subscriptions: Company A employee_limit = 3 (admin_a + emp_a + 1 free seat for invite test)
  insert into public.company_subscriptions (company_id, plan, billing_cycle, employee_limit, subscription_status, expiry_date)
  values
    (v_comp_a, 'basic', 'monthly', 3, 'active', now() + interval '30 days'),
    (v_comp_b, 'professional', 'yearly', 10, 'active', now() + interval '365 days');

  -- Enable custom_branding for Company A & B
  update public.company_features set is_enabled = true
  where company_id in (v_comp_a, v_comp_b) and feature_key = 'custom_branding';

  update public.company_branding
  set app_name = 'Company A Desk', display_name = 'Company A', theme_id = 'corporate_blue',
      primary_color = '#1D4ED8', secondary_color = '#1E3A8A', accent_color = '#2563EB'
  where company_id = v_comp_a;

  update public.company_branding
  set app_name = 'Company B Desk', display_name = 'Company B', theme_id = 'sunrise_orange',
      primary_color = '#C2410C', secondary_color = '#9A3412', accent_color = '#EA580C'
  where company_id = v_comp_b;

  -- Seed memberships
  insert into public.company_members (company_id, user_id, employee_code, role, status)
  values
    (v_comp_a, v_admin_a,   'A-001', 'company_admin', 'active'),
    (v_comp_a, v_emp_a,     'A-002', 'employee',      'active'),
    (v_comp_a, v_suspended, 'A-003', 'employee',      'suspended'),
    (v_comp_a, v_former,    'A-004', 'employee',      'left'),
    (v_comp_b, v_admin_b,   'B-001', 'company_admin', 'active'),
    (v_comp_b, v_emp_b,     'B-002', 'employee',      'active');

  select id into v_emp_a_member_id
  from public.company_members where company_id = v_comp_a and user_id = v_emp_a;

  -- Verify duplicate employee_code within same company (case-insensitive) is rejected
  v_err_caught := false;
  begin
    insert into public.company_members (company_id, user_id, employee_code, role, status)
    values (v_comp_a, v_personal, 'a-002', 'employee', 'active');
  exception when unique_violation then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Duplicate case-insensitive employee_code was allowed'; end if;

  -- Verify raw token / invalid hex / bad URL constraints
  v_err_caught := false;
  begin
    update public.company_branding set primary_color = 'not-hex' where company_id = v_comp_a;
  exception when check_violation then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Invalid hex color was allowed'; end if;

  v_err_caught := false;
  begin
    update public.company_branding set logo_url = 'javascript:alert(1)' where company_id = v_comp_a;
  exception when check_violation then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: javascript: logo_url was allowed'; end if;

  -- Verify audit log immutability (UPDATE & DELETE blocked even for postgres)
  v_err_caught := false;
  begin
    update public.company_audit_logs set action = 'tampered' where company_id = v_comp_a;
  exception when others then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Audit log UPDATE was allowed'; end if;

  v_err_caught := false;
  begin
    delete from public.company_audit_logs where company_id = v_comp_a;
  exception when others then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Audit log DELETE was allowed'; end if;

  -- ---------------------------------------------------------------------------
  -- TEST 1: ANON DENY-BY-DEFAULT
  -- ---------------------------------------------------------------------------
  perform set_config('request.jwt.claims', '{}', true);
  set local role anon;
  v_err_caught := false;
  begin
    perform count(*) from public.companies;
  exception when insufficient_privilege then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: anon could query public.companies'; end if;
  reset role;

  -- ---------------------------------------------------------------------------
  -- TEST 2: COMPANY A ADMIN (own company only; NO Company B; NO subscription edit; NO role escalation; NO personal data)
  -- ---------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_a, 'role', 'authenticated', 'email', 'admin-a@test.invalid')::text, true);
  set local role authenticated;

  select count(*) into v_count from public.companies;
  if v_count <> 1 then raise exception 'FAIL: Company A Admin saw % companies instead of 1', v_count; end if;

  select count(*) into v_count from public.companies where id = v_comp_b;
  if v_count <> 0 then raise exception 'FAIL: Company A Admin saw Company B'; end if;

  -- Denied: reading Employee A's personal private expense
  select count(*) into v_count from public.expenses where id = v_exp_emp_a_priv;
  if v_count <> 0 then raise exception 'FAIL: Company A Admin read Employee A private expense'; end if;

  -- Denied: updating subscription
  update public.company_subscriptions set employee_limit = 999 where company_id = v_comp_a;
  get diagnostics v_count = row_count;
  if v_count <> 0 then raise exception 'FAIL: Company A Admin modified company_subscriptions'; end if;

  -- Denied: escalating Employee A to company_admin
  v_err_caught := false;
  begin
    update public.company_members set role = 'company_admin' where id = v_emp_a_member_id;
  exception when others then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Company A Admin escalated employee role'; end if;

  -- Denied: inviting company_admin
  v_err_caught := false;
  begin
    perform public.create_company_invitation(v_comp_a, 'rogue@test.invalid', 'company_admin');
  exception when others then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Company A Admin invited a company_admin'; end if;

  -- Denied: self-promotion to platform_admins
  v_err_caught := false;
  begin
    insert into public.platform_admins (user_id, role, is_active) values (v_admin_a, 'super_admin', true);
  exception when insufficient_privilege then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Company A Admin self-promoted to platform_admins'; end if;

  -- Denied: reading invitation_token_hash column
  v_err_caught := false;
  begin
    perform invitation_token_hash from public.company_invitations where company_id = v_comp_a;
  exception when insufficient_privilege then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Company A Admin read invitation_token_hash'; end if;

  -- Permitted: issuing valid employee invitation (uses seat 3 of 3 upon accept)
  v_inv_res := public.create_company_invitation(v_comp_a, 'invitee@test.invalid', 'employee', 'A-005', 24);
  v_raw_token := v_inv_res ->> 'token';
  if length(coalesce(v_raw_token, '')) < 32 then
    raise exception 'FAIL: create_company_invitation did not return raw token once';
  end if;

  reset role;

  -- Confirm raw token is NOT stored in DB (only SHA-256 hash)
  select count(*) into v_count from public.company_invitations where invitation_token_hash = v_raw_token;
  if v_count <> 0 then raise exception 'FAIL: Raw invitation token was stored in DB'; end if;

  -- Seed an expired invitation directly for rejection test
  insert into public.company_invitations (
    company_id, invited_email, invited_role, invitation_token_hash, created_at, expires_at, status, invited_by
  ) values (
    v_comp_a, 'personal@test.invalid', 'employee', encode(digest(v_expired_token, 'sha256'), 'hex'),
    now() - interval '2 days', now() - interval '1 hour', 'pending', v_admin_a
  ) returning id into v_expired_inv_id;

  -- ---------------------------------------------------------------------------
  -- TEST 3: INVITATION SECURITY (wrong email, expired, valid single-use, replay, employee limit)
  -- ---------------------------------------------------------------------------
  -- Wrong email user tries accepting invitee's token
  perform set_config('request.jwt.claims', json_build_object('sub', v_personal, 'role', 'authenticated', 'email', 'personal@test.invalid')::text, true);
  set local role authenticated;

  v_err_caught := false;
  begin
    perform public.accept_company_invitation(v_raw_token);
  exception when others then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Wrong email accepted invitation'; end if;

  -- Expired token rejected
  v_err_caught := false;
  begin
    perform public.accept_company_invitation(v_expired_token);
  exception when others then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Expired invitation token was accepted'; end if;

  -- Independent personal user sees zero companies & null branding
  select count(*) into v_count from public.companies;
  if v_count <> 0 then raise exception 'FAIL: Independent personal user saw company rows'; end if;
  v_brand := public.get_my_active_company_branding(null);
  if v_brand is not null then raise exception 'FAIL: Independent personal user got company branding'; end if;
  reset role;

  -- Legitimate invitee accepts valid token (fills 3rd of 3 seats)
  perform set_config('request.jwt.claims', json_build_object('sub', v_invitee, 'role', 'authenticated', 'email', 'invitee@test.invalid')::text, true);
  set local role authenticated;
  perform public.accept_company_invitation(v_raw_token);

  -- Replay same token must fail (single-use)
  v_err_caught := false;
  begin
    perform public.accept_company_invitation(v_raw_token);
  exception when others then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Single-use invitation token replayed'; end if;
  reset role;

  -- Employee limit (3) is now FULL — adding a 4th active employee must fail!
  v_err_caught := false;
  begin
    insert into public.company_members (company_id, user_id, employee_code, role, status)
    values (v_comp_a, v_personal, 'A-999', 'employee', 'active');
  exception when others then
    v_err_caught := true;
  end;
  if not v_err_caught then raise exception 'FAIL: Employee limit of 3 was exceeded'; end if;

  -- ---------------------------------------------------------------------------
  -- TEST 4: EMPLOYEE A vs EMPLOYEE B vs SUSPENDED vs FORMER vs FAMILY SHARING
  -- ---------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', v_emp_a, 'role', 'authenticated', 'email', 'emp-a@test.invalid')::text, true);
  set local role authenticated;

  -- Sees Company A only, gets Company A branding, cannot read subscriptions/audit logs
  select count(*) into v_count from public.companies;
  if v_count <> 1 then raise exception 'FAIL: Employee A saw % companies', v_count; end if;
  v_brand := public.get_my_active_company_branding(v_comp_a);
  if (v_brand ->> 'appName') <> 'Company A Desk' then raise exception 'FAIL: Employee A did not get Company A branding'; end if;
  if public.get_my_active_company_branding(v_comp_b) is not null then raise exception 'FAIL: Cross-company branding leaked to Employee A'; end if;
  select count(*) into v_count from public.company_subscriptions;
  if v_count <> 0 then raise exception 'FAIL: Employee A read company_subscriptions'; end if;
  select count(*) into v_count from public.company_audit_logs;
  if v_count <> 0 then raise exception 'FAIL: Employee A read company_audit_logs'; end if;
  reset role;

  -- Family spouse still sees shared family expense and NOT private expense
  perform set_config('request.jwt.claims', json_build_object('sub', v_fam_spouse, 'role', 'authenticated', 'email', 'spouse@test.invalid')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.expenses where id = v_exp_emp_a_fam;
  if v_count <> 1 then raise exception 'FAIL: Family spouse lost access to shared family expense'; end if;
  select count(*) into v_count from public.expenses where id = v_exp_emp_a_priv;
  if v_count <> 0 then raise exception 'FAIL: Family spouse saw private expense'; end if;
  reset role;

  -- Suspended employee loses corporate access & branding
  perform set_config('request.jwt.claims', json_build_object('sub', v_suspended, 'role', 'authenticated', 'email', 'suspended@test.invalid')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.companies;
  if v_count <> 0 then raise exception 'FAIL: Suspended employee saw company row'; end if;
  if public.get_my_active_company_branding(null) is not null then raise exception 'FAIL: Suspended employee received company branding'; end if;
  reset role;

  -- Former employee loses corporate access & branding
  perform set_config('request.jwt.claims', json_build_object('sub', v_former, 'role', 'authenticated', 'email', 'former@test.invalid')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.companies;
  if v_count <> 0 then raise exception 'FAIL: Former employee saw company row'; end if;
  if public.get_my_active_company_branding(null) is not null then raise exception 'FAIL: Former employee received company branding'; end if;
  reset role;

  -- ---------------------------------------------------------------------------
  -- TEST 5: PLATFORM ADMIN (manages companies/subscriptions, NO personal expenses!)
  -- ---------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', v_plat_admin, 'role', 'authenticated', 'email', 'platform-admin@test.invalid')::text, true);
  set local role authenticated;
  select count(*) into v_count from public.companies where id in (v_comp_a, v_comp_b);
  if v_count <> 2 then raise exception 'FAIL: Platform Admin did not see both companies'; end if;
  select count(*) into v_count from public.expenses where id in (v_exp_emp_a_priv, v_exp_emp_a_fam);
  if v_count <> 0 then raise exception 'FAIL: Platform Admin read Employee A personal/family expenses'; end if;
  reset role;

  -- ---------------------------------------------------------------------------
  -- TEST 6: SUBSCRIPTION EXPIRY & VOLUNTARY LEAVE (personal data preserved!)
  -- ---------------------------------------------------------------------------
  update public.company_subscriptions set subscription_status = 'expired', start_date = now() - interval '31 days', expiry_date = now() - interval '1 day' where company_id = v_comp_a;

  perform set_config('request.jwt.claims', json_build_object('sub', v_emp_a, 'role', 'authenticated', 'email', 'emp-a@test.invalid')::text, true);
  set local role authenticated;
  if public.get_my_active_company_branding(v_comp_a) is not null then
    raise exception 'FAIL: Expired subscription still returned corporate branding';
  end if;
  select count(*) into v_count from public.expenses where id in (v_exp_emp_a_priv, v_exp_emp_a_fam);
  if v_count <> 2 then raise exception 'FAIL: Subscription expiry blocked Employee A personal expenses'; end if;

  -- Voluntary leave preserves login & personal/family data
  perform public.leave_company(v_comp_a);
  select count(*) into v_count from public.companies where id = v_comp_a;
  if v_count <> 0 then raise exception 'FAIL: Employee A retained company access after leaving'; end if;
  select count(*) into v_count from public.expenses where id in (v_exp_emp_a_priv, v_exp_emp_a_fam);
  if v_count <> 2 then raise exception 'FAIL: Leaving company removed Employee A personal expenses'; end if;
  reset role;

  -- ---------------------------------------------------------------------------
  -- TEST 7: MULTI-COMPANY MEMBERSHIP (Employee B joins Company A too after seat freed!)
  -- ---------------------------------------------------------------------------
  insert into public.company_members (company_id, user_id, employee_code, role, status)
  values (v_comp_a, v_emp_b, 'A-010', 'employee', 'active');

  select count(*) into v_count from public.company_members where user_id = v_emp_b and status = 'active';
  if v_count <> 2 then raise exception 'FAIL: Multi-company membership failed for Employee B'; end if;

  raise notice 'ALL STEP 2 RLS & SECURITY CHECKS PASSED (transaction rolling back now)';
end $$;

rollback;
