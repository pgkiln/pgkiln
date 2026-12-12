-- =====================================================================
-- HR example, part 130 (sprint 273): a native client, so a phone app
-- can sign HR's users in (docs/guide/13-rest-api.md → Native clients).
-- The app opens /a/hr/oauth/authorize with PKCE in the system browser,
-- gets a code at one of the redirect URIs below, exchanges it at
-- /oauth/token and calls the REST module v1 as the user
-- (GET /a/hr/rest/v1/my/leave). Installation data: not exported.
-- =====================================================================
select meta.oauth_create_native_client('hr', 'hr-mobile', '{com.example.hr:/callback,http://127.0.0.1/callback}',
                                       'The HR phone app (example)')
 where not exists (select 1 from meta.oauth_native_client where name = 'hr-mobile');
