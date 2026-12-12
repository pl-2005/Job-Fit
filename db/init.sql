\set ON_ERROR_STOP on
DO $$
BEGIN
    IF current_setting('server_version_num')::int / 10000 <> 18 THEN
        RAISE EXCEPTION 'PostgreSQL 18 required';
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname IN ('jobfit_business', 'jobfit_agent'))
       OR EXISTS (SELECT FROM pg_database WHERE datname IN ('jobfit_business', 'jobfit_agent')) THEN
        RAISE EXCEPTION 'Job-Fit roles or databases already exist. No changes made.';
    END IF;
END $$;

\getenv business_password BUSINESS_PASSWORD
\getenv agent_password AGENT_PASSWORD
CREATE ROLE jobfit_business LOGIN PASSWORD :'business_password';
CREATE ROLE jobfit_agent LOGIN PASSWORD :'agent_password';
CREATE DATABASE jobfit_business OWNER jobfit_business;
CREATE DATABASE jobfit_agent OWNER jobfit_agent;
REVOKE CONNECT ON DATABASE jobfit_business, jobfit_agent FROM PUBLIC;
GRANT CONNECT ON DATABASE jobfit_business TO jobfit_business;
GRANT CONNECT ON DATABASE jobfit_agent TO jobfit_agent;
